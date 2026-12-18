import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { emptySchedule } from "./schedule";
import { emptySlot, slotsForDay } from "./slot-ops";
import type { PersonRef } from "./types";

function person(id: string, name: string, number: number): PersonRef {
  return { id, name, number, kind: "user" };
}

test("unsaved slots take the weekday schedule and leave saved slots", () => {
  const settings = defaultSettings();
  const stored = { t0900: emptySlot(settings, null) };
  stored.t0900.attendance = [person("a", "山田 太郎", 1)];
  const schedule = emptySchedule();
  schedule.days["1"].t1000 = ["b"];
  const people = [person("a", "山田 太郎", 1), person("b", "佐藤 花子", 2)];
  const slots = slotsForDay(stored, settings, schedule, people, 1);
  assert.equal(slots.t0900.attendance[0]?.id, "a");
  assert.equal(slots.t1000.attendance.length, 1);
  assert.equal(slots.t1000.attendance[0]?.id, "b");
  assert.equal(slots.t1100.attendance.length, 0);
  const weekend = slotsForDay(stored, settings, schedule, people, null);
  assert.equal(weekend.t1000.attendance.length, 0);
});
