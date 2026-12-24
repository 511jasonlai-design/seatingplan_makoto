import test from "node:test";
import assert from "node:assert/strict";
import { defaultSettings } from "./defaults";
import { boundaries, isFullSpan } from "./quarter";
import { validateSlots } from "./validate";
import {
  alignSlot,
  applySpanEdit,
  assignPerson,
  emptySlot,
  locationLabel,
  materializeSlots,
  movePerson,
  partialAttendance,
  setAttendance,
  unplacedAttendance,
} from "./slot-ops";
import type { PersonRef } from "./types";

const settings = defaultSettings();
const people: PersonRef[] = ["a", "b", "c", "d"].map((id) => ({ id, name: id, number: null, kind: "user" }));
const base = setAttendance(emptySlot(settings), people);
const key = "A:1";

test("同じ席を4人で使い、保存・再表示・出勤変更で維持する", () => {
  let slot = movePerson(base, people[0], { type: "seat", key });
  const shrunk = applySpanEdit(
    slot,
    {
      person: people[0],
      origin: { place: { type: "seat", key }, start: 0 },
      start: 0,
      end: 1,
      target: null,
      split: 0,
    },
    settings.tables,
  );
  assert.equal(shrunk.error, "");
  slot = shrunk.slot;
  const second = assignPerson(slot, people[1], { type: "seat", key }, settings.tables);
  assert.equal(second.error, "");
  slot = second.slot;
  assert.deepEqual(
    slot.seats[key].map((row) => [row.id, row.start, row.end]),
    [
      ["a", 0, 1],
      ["b", 1, 4],
    ],
  );
  for (const [person, start, end] of [
    [people[1], 1, 2],
    [people[2], 2, 3],
    [people[3], 3, 4],
  ] as const) {
    if (person.id !== "b") {
      const placed = assignPerson(slot, person, { type: "seat", key }, settings.tables);
      assert.equal(placed.error, "");
      slot = placed.slot;
    }
    const edited = applySpanEdit(
      slot,
      {
        person,
        origin: { place: { type: "seat", key }, start },
        start,
        end,
        target: null,
        split: start,
      },
      settings.tables,
    );
    assert.equal(edited.error, "");
    slot = edited.slot;
  }
  assert.deepEqual(
    slot.seats[key].map((row) => [row.id, row.start, row.end]),
    [
      ["a", 0, 1],
      ["b", 1, 2],
      ["c", 2, 3],
      ["d", 3, 4],
    ],
  );
  const stored = validateSlots(JSON.parse(JSON.stringify({ t0900: slot })), settings);
  const restored = materializeSlots(stored, settings).t0900;
  assert.equal(restored.seats[key].length, 4);
  assert.equal(unplacedAttendance(restored).length, 0);
  assert.equal(partialAttendance(restored).length, 4);
  assert.equal(setAttendance(restored, people.slice(1)).seats[key].length, 3);
});

test("全時間から途中移動への変更と一部の解除、再配置", () => {
  const full = movePerson(base, people[0], { type: "seat", key });
  const split = applySpanEdit(
    full,
    {
      person: people[0],
      origin: { place: { type: "seat", key }, start: 0 },
      start: 0,
      end: 4,
      target: { type: "seat", key: "B:7" },
      split: 1,
    },
    settings.tables,
  );
  assert.equal(split.error, "");
  assert.equal(split.slot.seats[key][0]?.end, 1);
  assert.equal(split.slot.seats["B:7"][0]?.start, 1);
  assert.equal(
    locationLabel(split.slot, "a", settings.tables, boundaries("09:00-10:00")),
    "A卓 1 09:00〜09:15、B卓 7 09:15〜10:00",
  );
  const cleared = movePerson(split.slot, people[0], { type: "pool" });
  assert.equal(cleared.seats[key].length, 0);
  assert.equal(cleared.seats["B:7"].length, 0);
});

test("旧形式の座席と timed を新しい配列形式へ読み替える", () => {
  const raw = {
    attendance: people,
    seats: { "A:1": people[0], "B:7": null },
    areas: emptySlot(settings).areas.map((area) => ({ ...area, people: [], staff: [] })),
    consultation: [],
    absent: [],
    staffOnDuty: [],
    notes: emptySlot(settings).notes,
    memo: "",
    timed: [
      { key: "B:7", id: "b", start: 0, end: 2 },
      { key: "B:7", id: "c", start: 2, end: 4 },
    ],
  };
  const slot = alignSlot(raw as never, settings, 4);
  assert.equal(slot.seats["A:1"][0]?.id, "a");
  assert.equal(isFullSpan(slot.seats["A:1"][0].start, slot.seats["A:1"][0].end, 4), true);
  assert.deepEqual(
    slot.seats["B:7"].map((row) => [row.id, row.start, row.end]),
    [
      ["b", 0, 2],
      ["c", 2, 4],
    ],
  );
});

test("座席と人の重複、枠外を保存しない", () => {
  const occupied = movePerson(base, people[0], { type: "seat", key });
  occupied.seats[key].push({ ...people[1], start: 0, end: 4 });
  assert.throws(() => validateSlots({ t0900: occupied }, settings));
  const overlap = movePerson(base, people[0], { type: "seat", key });
  overlap.seats["B:7"] = [{ ...people[0], start: 0, end: 2 }];
  assert.throws(() => validateSlots({ t0900: overlap }, settings), /同じ時間/);
});
