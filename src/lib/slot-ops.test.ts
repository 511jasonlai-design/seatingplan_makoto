import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { buildSampleSlots, readDaySlots } from "./sample";
import { parseRosterText } from "./parse-roster";
import {
  emptySlot,
  dailyWorkers,
  workAssignments,
  attendanceWork,
  workConflict,
  printError,
  areaLabel,
  locate,
  materializeSlots,
  movePerson,
  setAttendance,
  unplacedAttendance,
  timedPerson,
} from "./slot-ops";
import type { PersonRef } from "./types";
import { validateSettings, validateSlots } from "./validate";

const settings = defaultSettings();

function oldSample() {
  const day = buildSampleSlots(settings).today;
  for (const [company, number] of [["momo", 10], ["sunray", 13]] as const) {
    const user = day.t1000.attendance.find(p => p.number === number)!;
    day.t1000 = movePerson(day.t1000, user, { type: "area-people", areaId: `area-${company}-support` });
  }
  return day;
}

test("新しい見本と未編集の旧見本は就労と支援が重ならず、編集済みの記録は維持する", () => {
  const { today, yesterday } = buildSampleSlots(settings);
  for (const day of [today, yesterday]) assert.doesNotThrow(() => validateSlots(day, settings));
  const slots = oldSample();
  assert.ok(workConflict(slots));
  assert.deepEqual(readDaySlots({ sample: true, slots }, 1), today);
  assert.equal(readDaySlots({ sample: true, slots }, 2), slots);
  assert.equal(readDaySlots({ sample: false, slots }, 1), slots);
  assert.ok(workConflict(slots));
});

test("旧データの混在が別人の座席・未配置からの就労登録と保存を妨げない", () => {
  const before = oldSample();
  for (const number of [4, 7]) {
    const user = before.t0900.attendance.find(p => p.number === number)!;
    const t0900 = movePerson(before.t0900, user, { type: "area-people", areaId: "area-tsurusaki" });
    const next = { ...before, t0900 };
    assert.equal(workConflict(next, "t0900", before), "");
    assert.equal(dailyWorkers(validateSlots(next, settings, before)), 6);
    assert.throws(() => validateSlots(next, settings), /配置済み/);
  }
});

test("既存の混在があっても新たな混在は本人の名前で拒否し、解除後の復元も防ぐ", () => {
  const before = oldSample();
  for (const [id, number, areaId] of [["t0900", 8, "area-tsurusaki"], ["t1000", 14, "area-sunray-support"]] as const) {
    const user = before[id].attendance.find(p => p.number === number)!;
    const next = { ...before, [id]: movePerson(before[id], user, { type: "area-people", areaId }) };
    assert.ok(workConflict(next, id, before).startsWith(user.name));
    assert.throws(() => validateSlots(next, settings, before), new RegExp(user.name));
  }
  const user = before.t1000.attendance.find(p => p.number === 13)!;
  const fixed = { ...before, t1000: movePerson(before.t1000, user, { type: "pool" }) };
  assert.doesNotThrow(() => validateSlots(fixed, settings, before));
  assert.throws(() => validateSlots(before, settings, fixed), new RegExp(user.name));
});

test("施設内から移動すると当該時間の種別で色分けし、解除後は別時間の種別を使う", () => {
  const user = person("a", "例A");
  const morning = emptySlot(settings);
  morning.attendance = [user];
  morning.seats["A:1"] = [span(morning, user)];
  const later = emptySlot(settings);
  const status = () => attendanceWork(workAssignments({ morning }), workAssignments({ later }), user.id);
  assert.deepEqual(status(), { workType: "", otherType: "", mixed: false });
  for (const type of ["就労", "支援"] as const) {
    const area = morning.areas[0];
    area.workType = type;
    const moved = movePerson(morning, user, { type: "area-people", areaId: area.id });
    const other = workAssignments({ later });
    assert.deepEqual(attendanceWork(workAssignments({ moved }), other, user.id),
      { workType: type, otherType: "", mixed: false });
    const cleared = movePerson(moved, user, { type: "pool" });
    assert.equal(attendanceWork(workAssignments({ cleared }), other, user.id).workType, "");
  }
  later.areas[0].people = [span(later, user)];
  later.areas[0].workType = "就労";
  assert.deepEqual(status(), { workType: "就労", otherType: "就労", mixed: false });
});

test("別時間の種別を取得し、就労と支援の混在を両方向で拒否する", () => {
  const morning = emptySlot(settings);
  const later = emptySlot(settings);
  const a = person("a", "例A");
  const b = person("b", "例B");
  morning.attendance = later.attendance = [a, b];
  morning.areas[0].workType = "就労";
  morning.areas[0].people = [span(morning, a)];
  morning.areas[1].workType = "支援";
  morning.areas[1].people = [span(morning, b)];
  const day = { t0900: morning, t1000: later };
  assert.deepEqual([...workAssignments(day, "t1000").就労], ["a"]);
  assert.deepEqual([...workAssignments(day, "t1000").支援], ["b"]);
  assert.equal(workAssignments(day, "t0900").就労.size, 0);
  for (const [type, who] of [["就労", b], ["支援", a]] as const) {
    later.areas[0].people = [span(later, who)];
    later.areas[0].workType = type;
    assert.ok(workConflict(day, "t1000"));
    assert.throws(() => validateSlots(day, settings), /配置済み/);
    later.areas[0].workType = "";
    assert.equal(workConflict(day), "");
  }
});

test("重複を除いた20人は印刷可、21人は保存可で印刷NG", () => {
  const first = emptySlot(settings);
  const next = emptySlot(settings);
  const users = Array.from({length: 21}, (_, i) => person("p" + i, "例" + i, "user", i + 1));
  first.attendance = next.attendance = users;
  first.areas[0].workType = next.areas[0].workType = "就労";
  first.areas[0].people = users.slice(0, 20).map((item) => span(first, item));
  next.areas[0].people = [span(next, users[0])];
  const day = { t0900: first, t1000: next };
  assert.equal(printError(dailyWorkers(day)), "");
  next.areas[0].people.push(span(next, users[20]));
  assert.match(printError(dailyWorkers(validateSlots(day, settings))), /NG.*21人/);
});

test("旧形式の企業を分離し、空欄への変更と企業名を保存する", () => {
  const slot = emptySlot(settings);
  const area = slot.areas[0];
  delete area.workType;
  area.name = "例社（支援）";
  const saved = validateSlots({ t0900: slot }, settings).t0900;
  assert.equal(saved.areas[0].name, "例社");
  assert.equal(saved.areas[0].workType, "支援");
  assert.equal(areaLabel(saved.areas[0]), "例社（支援）");
  saved.areas[0].workType = "";
  const restored = materializeSlots(validateSlots({ t0900: saved }, settings), settings);
  assert.equal(restored.t0900.areas[0].workType, "");
  assert.equal(areaLabel(restored.t0900.areas[0]), "例社");
  assert.throws(() => validateSlots({ t0900: { ...slot, areas: [{ ...area, workType: "その他" }] } }, settings), /就労種別/);
});

test("当日就労は時間帯をまたいで重複を除き、支援・空欄・職員を含めない", () => {
  const first = emptySlot(settings);
  const [work, support, other] = first.areas;
  work.workType = "就労";
  work.people = [span(first, person("a", "例A"))];
  work.staff = [span(first, person("s", "職員", "staff"))];
  support.workType = "支援";
  support.people = [span(first, person("b", "例B"))];
  other.workType = "";
  other.people = [span(first, person("c", "例C"))];
  const second = emptySlot(settings, first);
  second.areas[0].people = [span(second, person("a", "例A")), span(second, person("d", "例D"))];
  assert.equal(dailyWorkers({ first, second }), 2);
});

function person(id: string, name: string, kind: PersonRef["kind"] = "user", number: number | null = 1): PersonRef {
  return { id, name, number, kind };
}

function span(slot: { quarterCount: number }, item: PersonRef) {
  return timedPerson(item, slot.quarterCount);
}

test("empty slot copies attendance and area names, not placements", () => {
  const first = emptySlot(settings, null);
  first.attendance = [person("a", "山田 太郎", "user", 1)];
  first.staffOnDuty = [person("s", "青木 直樹", "staff", null)];
  first.areas[0].name = "ウィルビー";
  first.areas[0].people = [span(first, person("a", "山田 太郎", "user", 1))];
  first.seats["A:1"] = [span(first, person("b", "佐藤 花子", "user", 2))];
  const next = emptySlot(settings, first);
  assert.equal(next.attendance.length, 1);
  assert.equal(next.staffOnDuty.length, 1);
  assert.equal(next.areas[0].name, "ウィルビー");
  assert.equal(next.areas[0].people.length, 0);
  assert.equal(next.seats["A:1"].length, 0);
  assert.equal(next.memo, "");
});

test("drag onto an empty seat and back to the list", () => {
  const slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  slot.attendance = [a];
  const seated = movePerson(slot, a, { type: "seat", key: "A:1" });
  assert.equal(seated.seats["A:1"][0]?.id, "a");
  assert.equal(unplacedAttendance(seated).length, 0);
  const back = movePerson(seated, a, { type: "pool" });
  assert.equal(back.seats["A:1"].length, 0);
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
  assert.equal(slot.seats["A:6"][0]?.id, "a");
  assert.equal(slot.seats["A:1"][0]?.id, "b");
});

test("dropping on an occupied seat from the list returns the occupant", () => {
  let slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  const b = person("b", "佐藤 花子", "user", 2);
  slot.attendance = [a, b];
  slot = movePerson(slot, a, { type: "seat", key: "B:7" });
  slot = movePerson(slot, b, { type: "seat", key: "B:7" });
  assert.equal(slot.seats["B:7"][0]?.id, "b");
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
  assert.equal(slot.seats["A:1"][0]?.id, "a");
  assert.equal(slot.areas.find((area) => area.id === "area-momo-work")?.tanto, "山田 太郎");
});

test("removing someone from attendance clears their seat", () => {
  let slot = emptySlot(settings, null);
  const a = person("a", "山田 太郎", "user", 1);
  const b = person("b", "佐藤 花子", "user", 2);
  slot.attendance = [a, b];
  slot = movePerson(slot, a, { type: "seat", key: "C:9" });
  slot = setAttendance(slot, [b]);
  assert.equal(slot.seats["C:9"].length, 0);
  assert.deepEqual(slot.attendance.map((item) => item.id), ["b"]);
});

test("later slots default from the previous slot until they are saved", () => {
  const stored = {
    t0900: emptySlot(settings, null),
  };
  stored.t0900.attendance = [person("a", "山田 太郎", "user", 1)];
  const slots = materializeSlots(stored, settings);
  assert.equal(slots.t1000.attendance[0]?.id, "a");
  assert.equal(slots.t1000.seats["A:1"].length, 0);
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
  raw.seats["A:1"] = [span(raw, person("a", "山田 太郎", "user", 1))];
  (raw.seats as Record<string, unknown>)["Z:99"] = person("a", "山田 太郎", "user", 1);
  const cleaned = validateSlots({ t0900: raw }, settings);
  assert.equal(cleaned.t0900.seats["A:1"][0]?.name, "山田 太郎");
  assert.equal("Z:99" in cleaned.t0900.seats, false);
});
