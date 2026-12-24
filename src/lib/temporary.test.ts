import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { emptySchedule } from "./schedule";
import { emptySlot, slotsForDay } from "./slot-ops";
import {
  addTemporaryToSlots,
  applyTemporaryToSlots,
  removeTemporaryFromSlots,
  scheduledUserIds,
  temporaryCandidates,
  temporaryPeople,
} from "./temporary";
import type { PersonRef } from "./types";

const settings = defaultSettings();
const scheduled: PersonRef = { id: "a", name: "山田 太郎", number: 1, kind: "user" };
const extra: PersonRef = { id: "b", name: "佐藤 花子", number: 2, kind: "user" };

test("曜日予定にいない名簿の人だけを臨時候補にする", () => {
  const schedule = emptySchedule();
  schedule.days["1"].t0900 = ["a"];
  const ids = scheduledUserIds(schedule, 1);
  assert.deepEqual([...ids], ["a"]);
  assert.deepEqual(
    temporaryCandidates([scheduled, extra], ["a"], ids).map((person) => person.id),
    ["b"],
  );
  assert.equal(temporaryCandidates([scheduled, extra], ["a", "b"], ids).length, 0);
  assert.deepEqual(temporaryPeople(["a", "b"], [scheduled, extra], ids).map((person) => person.id), ["b"]);
});

test("臨時出席はその日の各時間に入り、解除すると配置も外れる", () => {
  const morning = emptySlot(settings, null, 4);
  morning.attendance = [scheduled];
  const later = emptySlot(settings, morning, 4);
  const added = addTemporaryToSlots({ t0900: morning, t1000: later }, [extra]);
  assert.ok(added.t0900.attendance.some((person) => person.id === "b"));
  assert.ok(added.t1000.attendance.some((person) => person.id === "b"));
  added.t0900.seats["A:1"] = [{ ...extra, start: 0, end: 4 }];
  const removed = removeTemporaryFromSlots(added, "b");
  assert.equal(removed.t0900.attendance.some((person) => person.id === "b"), false);
  assert.equal(removed.t0900.seats["A:1"].length, 0);
});

test("保存済みの時間にも臨時の人を足し、予定済みの人は臨時にしない", () => {
  const stored = { t0900: emptySlot(settings, null, 4) };
  stored.t0900.attendance = [scheduled];
  const schedule = emptySchedule();
  schedule.days["1"].t0900 = ["a"];
  const slots = slotsForDay(stored, settings, schedule, [scheduled, extra], 1);
  const next = applyTemporaryToSlots(slots, temporaryPeople(["a", "b"], [scheduled, extra], scheduledUserIds(schedule, 1)));
  assert.equal(next.t0900.attendance.some((person) => person.id === "b"), true);
  assert.equal(next.t0900.attendance.filter((person) => person.id === "a").length, 1);
});
