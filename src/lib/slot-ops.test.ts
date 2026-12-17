import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { parseRosterText } from "./parse-roster";
import {
  emptySlot,
  locate,
  materializeSlots,
  movePerson,
  setAttendance,
  unplacedAttendance,
} from "./slot-ops";
import type { PersonRef } from "./types";
import { validateSettings, validateSlots } from "./validate";

const settings = defaultSettings();

function person(id: string, name: string, kind: PersonRef["kind"] = "user", number: number | null = 1): PersonRef {
  return { id, name, number, kind };
}

test("empty slot copies attendance and area names, not placements", () => {
  const first = emptySlot(settings, null);
  first.attendance = [person("a", "山田 太郎", "user", 1)];
  first.staffOnDuty = [person("s", "青木 直樹", "staff", null)];
  first.areas[0].name = "ウィルビー";
  first.areas[0].people = [person("a", "山田 太郎", "user", 1)];
  first.seats["A:1"] = person("b", "佐藤 花子", "user", 2);
  const next = emptySlot(settings, first);
  assert.equal(next.attendance.length, 1);
  assert.equal(next.staffOnDuty.length, 1);
  assert.equal(next.areas[0].name, "ウィルビー");
  assert.equal(next.areas[0].people.length, 0);
  assert.equal(next.seats["A:1"], null);
  assert.equal(next.memo, "");
});

test("drag onto an empty seat and back to the list", () => {
  const slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  slot.attendance = [a];
  const seated = movePerson(slot, a, { type: "seat", key: "A:1" });
  assert.equal(seated.seats["A:1"]?.id, "a");
  assert.equal(unplacedAttendance(seated).length, 0);
  const back = movePerson(seated, a, { type: "pool" });
  assert.equal(back.seats["A:1"], null);
  assert.equal(unplacedAttendance(back).map((item) => item.id).join(), "a");
});

test("dragging between seats swaps people", () => {
  let slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  const b = person("b", "佐藤 花子", "user", 2);
  slot.attendance = [a, b];
  slot = movePerson(slot, a, { type: "seat", key: "A:1" });
  slot = movePerson(slot, b, { type: "seat", key: "A:6" });
  slot = movePerson(slot, a, { type: "seat", key: "A:6" });
  assert.equal(slot.seats["A:6"]?.id, "a");
  assert.equal(slot.seats["A:1"]?.id, "b");
});

test("dropping on an occupied seat from the list returns the occupant", () => {
  let slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  const b = person("b", "佐藤 花子", "user", 2);
  slot.attendance = [a, b];
  slot = movePerson(slot, a, { type: "seat", key: "B:7" });
  slot = movePerson(slot, b, { type: "seat", key: "B:7" });
  assert.equal(slot.seats["B:7"]?.id, "b");
  assert.deepEqual(unplacedAttendance(slot).map((item) => item.id), ["a"]);
});

test("work area, consultation, and absence are exclusive", () => {
  let slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  slot.attendance = [a];
  slot = movePerson(slot, a, { type: "area-people", areaId: "area-momo-work" });
  assert.equal(locate(slot, "a")?.type, "area-people");
  slot = movePerson(slot, a, { type: "consult" });
  assert.equal(slot.areas.find((area) => area.id === "area-momo-work")?.people.length, 0);
  assert.equal(slot.consultation.length, 1);
  slot = movePerson(slot, a, { type: "absent" });
  assert.equal(slot.consultation.length, 0);
  assert.equal(slot.attendance.length, 0);
  assert.equal(slot.absent[0]?.id, "a");
  slot = movePerson(slot, a, { type: "pool" });
  assert.equal(slot.absent.length, 0);
  assert.equal(slot.attendance[0]?.id, "a");
});

test("a user dropped on a staff row joins the people in that area", () => {
  const slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  slot.attendance = [a];
  const next = movePerson(slot, a, { type: "area-staff", areaId: "area-office" });
  const office = next.areas.find((area) => area.id === "area-office");
  assert.equal(office?.people[0]?.id, "a");
  assert.equal(office?.staff.length, 0);
});

test("staff move into a staff slot and stay on duty when unassigned", () => {
  let slot = emptySlot(settings, null);
  const s = person("s", "青木 直樹", "staff", null);
  slot.staffOnDuty = [s];
  slot = movePerson(slot, s, { type: "area-staff", areaId: "area-momo-work" });
  assert.equal(slot.staffOnDuty.length, 1);
  assert.equal(slot.areas.find((area) => area.id === "area-momo-work")?.staff[0]?.id, "s");
  slot = movePerson(slot, s, { type: "duty" });
  assert.equal(slot.areas.find((area) => area.id === "area-momo-work")?.staff.length, 0);
  assert.equal(slot.staffOnDuty[0]?.id, "s");
});

test("tanto drop appends a name without moving the person", () => {
  let slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  slot.attendance = [a];
  slot = movePerson(slot, a, { type: "seat", key: "A:1" });
  slot = movePerson(slot, a, { type: "tanto", areaId: "area-momo-work" });
  assert.equal(slot.seats["A:1"]?.id, "a");
  assert.equal(slot.areas.find((area) => area.id === "area-momo-work")?.tanto, "山田 太郎");
});

test("removing someone from attendance clears their seat", () => {
  let slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  const b = person("b", "佐藤 花子", "user", 2);
  slot.attendance = [a, b];
  slot = movePerson(slot, a, { type: "seat", key: "C:9" });
  slot = setAttendance(slot, [b]);
  assert.equal(slot.seats["C:9"], null);
  assert.deepEqual(slot.attendance.map((item) => item.id), ["b"]);
});

test("later slots default from the previous slot until they are saved", () => {
  const stored = {
    t0900: emptySlot(settings, null),
  };
  stored.t0900.attendance = [person("a", "山田 太郎", "user", 1)];
  const slots = materializeSlots(stored, settings);
  assert.equal(slots.t1000.attendance[0]?.id, "a");
  assert.equal(slots.t1000.seats["A:1"], null);
  assert.equal(slots.t1530.attendance[0]?.id, "a");
});

test("roster paste accepts numbers, fullwidth digits, and bare names", () => {
  const parsed = parseRosterText("1 山田 太郎\n２、佐藤 花子\n鈴木 一郎\n# メモ\n番号 氏名\n");
  assert.deepEqual(parsed.people, [
    { number: 1, name: "山田 太郎" },
    { number: 2, name: "佐藤 花子" },
    { number: null, name: "鈴木 一郎" },
  ]);
});

test("settings reject duplicated seat numbers", () => {
  const draft = defaultSettings();
  draft.tables[1].seats = [1, 2];
  assert.throws(() => validateSettings(draft), /座席番号 1 が重複/);
});

test("slot payload is trimmed to the current tables", () => {
  const raw = emptySlot(settings, null);
  raw.attendance = [person("a", "山田 太郎", "user", 1)];
  raw.seats["A:1"] = person("a", "山田 太郎", "user", 1);
  raw.seats["Z:99"] = person("a", "山田 太郎", "user", 1);
  const cleaned = validateSlots({ t0900: raw }, settings);
  assert.equal(cleaned.t0900.seats["A:1"]?.name, "山田 太郎");
  assert.equal("Z:99" in cleaned.t0900.seats, false);
});
