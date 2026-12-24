import assert from "node:assert/strict";
import test from "node:test";
import { UNASSIGNED_KEY, dutyOptions, resolveDailyDuties, retiredFields } from "./daily-duties";
import { defaultSettings } from "./defaults";
import { emptySlot, materializeSlots, parseDropId, unplacedAttendance } from "./slot-ops";
import type { PersonRow } from "./types";
import { validateDailyDuties, validateSettings } from "./validate";

const staff: PersonRow = { id: "a", name: "職員 甲", number: null, kind: "staff", active: true, sample: false, sortOrder: 1 };
const roster: PersonRow[] = [
  staff, { ...staff, id: "b", name: "職員 乙" },
  { ...staff, id: "c", active: false }, { ...staff, id: "u", kind: "user" },
];
const settings = { ...defaultSettings(), managerStaffId: "b" };
const daily = resolveDailyDuties({ slots: {} }, settings, roster);

test("only support defaults to the manager and the key duty starts blank", () => {
  assert.deepEqual(daily.key, UNASSIGNED_KEY);
  assert.equal(daily.support.id, "b");
  assert.deepEqual(dutyOptions(roster, "b").map((p) => p.id), ["b", "a"]);
  const unnamed = resolveDailyDuties({ slots: {} }, defaultSettings(), roster);
  assert.equal(unnamed.support.name, "管理者");
  assert.equal(unnamed.key.name, "");
  assert.notEqual(unnamed.support.id, unnamed.key.id);
  assert.equal(resolveDailyDuties({ slots: {} }, settings, []).support.name, "管理者");
});

test("assignments are independent and saved days retain their original names and assignments", () => {
  const saved = validateDailyDuties({ support: "a", key: "b" }, daily, settings, roster);
  assert.deepEqual(saved, { support: { id: "a", name: "職員 甲" }, key: { id: "b", name: "職員 乙" } });
  assert.deepEqual(resolveDailyDuties({ slots: {}, dailyDuties: saved }, defaultSettings(), []), saved);
  assert.deepEqual(validateDailyDuties({ support: "a", key: "b" }, saved, settings, []), saved);
  assert.deepEqual(validateDailyDuties(undefined, saved, settings, []), saved);
});

test("key duty can be cleared independently, persisted and assigned again", () => {
  const assigned = validateDailyDuties({ support: "a", key: "b" }, daily, settings, roster);
  const cleared = validateDailyDuties({ support: "a", key: UNASSIGNED_KEY.id }, assigned, settings, roster);
  assert.deepEqual(cleared, { support: assigned.support, key: UNASSIGNED_KEY });
  assert.deepEqual(resolveDailyDuties({ slots: {}, dailyDuties: cleared }, settings, roster), cleared);
  assert.deepEqual(validateDailyDuties({ support: "a", key: "b" }, cleared, settings, roster), assigned);
  assert.throws(() => validateDailyDuties({ support: UNASSIGNED_KEY.id, key: "a" }, daily, settings, roster), /職員/);
});

test("an explicit manager in a legacy key memo is preserved, an empty one stays blank", () => {
  const oldDay = (value: string) => ({ slots: { t0900: { notes: [{ label: "鍵当番", value }] } } });
  assert.equal(resolveDailyDuties(oldDay("管理者"), settings, roster).key.id, "b");
  assert.equal(resolveDailyDuties(oldDay(""), settings, roster).key.name, "");
});

test("a new assignee must be exactly one active staff member of this location", () => {
  for (const key of ["u", "c", "another-location", "", ["a", "b"], undefined, { id: "a" }]) {
    assert.throws(() => validateDailyDuties({ support: "b", key }, daily, settings, roster), /職員/);
  }
});

test("old memo values are migrated only when unambiguous, and old placements no longer block seats", () => {
  const notes = [
    { id: "s", label: "支援担当", value: " 職員甲 " },
    { id: "k", label: "鍵当番", value: "職員 乙" },
    { id: "note-support", label: "独自欄", value: "維持" },
  ];
  const legacy = { ...emptySlot(settings), notes, attendance: [roster[3]], consultation: [roster[3]], absent: [{ id: "old" }] };
  const slots = { t0900: legacy, t1000: { ...legacy, notes: [notes[0], { ...notes[1], value: "職員 甲" }] } };
  const result = resolveDailyDuties({ slots }, settings, roster);
  assert.equal(result.support.id, "a");
  assert.equal(result.key.name, "要確認");
  assert.deepEqual(validateSettings({ ...settings, notes }).notes, [{ id: "note-support", label: "独自欄" }]);
  const slot = materializeSlots(slots, settings).t0900;
  assert.deepEqual(slot.notes, [notes[2]]);
  assert.deepEqual(unplacedAttendance(slot), [roster[3]]);
  assert.equal("consultation" in slot || "absent" in slot, false);
  assert.equal(parseDropId("consult"), null);
  assert.equal(parseDropId("absent"), null);
  assert.deepEqual(retiredFields(slots)?.t0900.notes, notes.slice(0, 2));
  assert.equal(retiredFields({ t0900: slot }), undefined);
});

test("staff dropdown selections migrate by ID, preserving ordinary multi-staff memos", () => {
  const a = { ...staff, kind: "staff" as const };
  const b = { ...a, id: "b", name: "職員 乙" };
  const notes = [
    { id: "s", label: "支援担当", staff: [a], value: "" },
    { id: "k", label: "鍵当番", staff: [b], value: "" },
    { id: "office", label: "事務", staff: [a, b], value: "補足" },
  ];
  const slot = { ...emptySlot(settings), notes };
  const slots = { t0900: slot, t1000: slot };
  const result = resolveDailyDuties({ slots }, settings, roster);
  assert.equal(result.support.id, "a");
  assert.equal(result.key.id, "b");
  assert.deepEqual(retiredFields(slots)?.t0900.notes, notes.slice(0, 2));
  assert.deepEqual(materializeSlots(slots, settings).t0900.notes, [notes[2]]);
  const other = { notes: [{ ...notes[1], staff: [a] }] };
  const conflict = resolveDailyDuties({ slots: { ...slots, t1100: other } }, settings, roster);
  assert.equal(conflict.key.name, "要確認");
  assert.equal(conflict.support.id, "a");
});
