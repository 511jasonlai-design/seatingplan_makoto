import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { emptyWeekDuty } from "./staff-duty";
import {
  applyStaffSchedule,
  dutyDayFromSlots,
  scheduleFromStaff,
  slotsForDutyDay,
} from "./staff-schedule";
import type { PersonRow } from "./types";

const slots = defaultSettings().slots;

function staff(id: string, duty = emptyWeekDuty()): PersonRow {
  return { id, kind: "staff", number: null, name: "青木 直樹", active: true, sample: true, sortOrder: 1, duty };
}

test("staff duty maps onto overlapping weekday slots", () => {
  assert.deepEqual(slotsForDutyDay({ status: "出勤（正）", start: "09:00", end: "17:00" }, slots), [
    "t0900",
    "t1000",
    "t1100",
    "t1300",
    "t1400",
    "t1530",
  ]);
  assert.deepEqual(slotsForDutyDay({ status: "出勤（パ）", start: "10:00", end: "15:00" }, slots), [
    "t1000",
    "t1100",
    "t1300",
    "t1400",
  ]);
  assert.deepEqual(slotsForDutyDay({ status: "出勤（正）", start: "", end: "" }, slots), slots.map((slot) => slot.id));
  assert.deepEqual(slotsForDutyDay({ status: "休み（パ）", start: "", end: "" }, slots), []);
  assert.deepEqual(slotsForDutyDay({ status: "", start: "", end: "" }, slots), []);
});

test("staff weekday grid is seeded from stored duty records", () => {
  const duty = emptyWeekDuty();
  duty["1"] = { status: "出勤（正）", start: "09:00", end: "12:00" };
  duty["2"] = { status: "出勤（外）", start: "", end: "" };
  duty["3"] = { status: "休み（パ）", start: "", end: "" };
  const schedule = scheduleFromStaff([staff("s1", duty)], slots);
  assert.deepEqual(schedule.days["1"].t0900, ["s1"]);
  assert.deepEqual(schedule.days["1"].t1100, ["s1"]);
  assert.deepEqual(schedule.days["1"].t1300, []);
  assert.deepEqual(schedule.days["2"].t1530, ["s1"]);
  assert.deepEqual(schedule.days["3"].t0900, []);
  assert.deepEqual(schedule.days["4"].t0900, []);
});

test("unchanged slot selection keeps status and exact clock times", () => {
  const previous = { status: "出勤（パ）", start: "09:15", end: "16:45" };
  const selected = slotsForDutyDay(previous, slots);
  const kept = dutyDayFromSlots(previous, selected, slots);
  assert.deepEqual(kept, previous);
});

test("changed slot selection updates times and can keep a split day", () => {
  const previous = { status: "出勤（正）", start: "09:00", end: "17:00" };
  const morning = dutyDayFromSlots(previous, ["t0900", "t1000", "t1100"], slots);
  assert.equal(morning.status, "出勤（正）");
  assert.equal(morning.start, "09:00");
  assert.equal(morning.end, "12:00");
  assert.equal(morning.slots, undefined);

  const split = dutyDayFromSlots(previous, ["t0900", "t1400"], slots);
  assert.deepEqual(split.slots, ["t0900", "t1400"]);
  assert.deepEqual(slotsForDutyDay(split, slots), ["t0900", "t1400"]);

  const cleared = dutyDayFromSlots(previous, [], slots);
  assert.equal(cleared.status, "休み（パ）");
  assert.deepEqual(slotsForDutyDay(cleared, slots), []);
});

test("saving a staff grid changes only staff whose slots changed", () => {
  const duty = emptyWeekDuty();
  duty["1"] = { status: "出勤（正）", start: "09:15", end: "16:45" };
  duty["2"] = { status: "出勤（外）", start: "", end: "" };
  const people = [staff("s1", duty), staff("s2")];
  const schedule = scheduleFromStaff(people, slots);
  schedule.days["1"].t1530 = [];
  const changed = applyStaffSchedule(people, schedule, slots);
  assert.equal(changed.has("s2"), false);
  const next = changed.get("s1");
  assert.ok(next);
  assert.equal(next["2"].status, "出勤（外）");
  assert.equal(next["2"].start, "");
  assert.equal(next["2"].end, "");
  assert.equal(next["1"].status, "出勤（正）");
  assert.notEqual(`${next["1"].start}-${next["1"].end}`, "09:15-16:45");
  assert.equal(slotsForDutyDay(next["1"], slots).includes("t1530"), false);
});
