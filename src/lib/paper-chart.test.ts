import assert from "node:assert/strict";
import test from "node:test";
import { showCleaningFrame } from "./cleaning";
import { defaultSettings } from "./defaults";
import { clampPercent, emptyFreeBox } from "./free-boxes";
import { assignPerson, emptySlot, materializeSlots, timedPerson } from "./slot-ops";
import { cleaningAreaOf, regularAreas } from "./special-areas";
import { validateSlots } from "./validate";
import type { PersonRef } from "./types";

const settings = defaultSettings();

function user(id: string, name: string, number: number): PersonRef {
  return { id, name, number, kind: "user" };
}

test("自由配置の枠は作業名と位置を保存して読み直せる", () => {
  const slot = emptySlot(settings, null);
  const person = user("a", "山田 太郎", 1);
  slot.attendance = [person];
  const box = emptyFreeBox("free-box1", "箱詰め");
  box.x = 42;
  box.y = 18;
  box.people = [timedPerson(person, slot.quarterCount)];
  slot.areas = [...regularAreas(slot.areas), box, ...slot.areas.filter((area) => area.id !== box.id && !regularAreas(slot.areas).some((item) => item.id === area.id))];
  const saved = validateSlots({ t0900: slot }, settings).t0900;
  const loaded = materializeSlots({ t0900: saved }, settings).t0900;
  const found = loaded.areas.find((area) => area.id === "free-box1");
  assert.equal(found?.name, "箱詰め");
  assert.equal(found?.free, true);
  assert.equal(found?.x, 42);
  assert.equal(found?.y, 18);
  assert.equal(found?.people[0]?.name, "山田 太郎");
  assert.equal(regularAreas(loaded.areas).some((area) => area.id === "free-box1"), false);
});

test("施設外の作業場所は6人まで", () => {
  let slot = emptySlot(settings, null);
  const people = [1, 2, 3, 4, 5, 6, 7].map((n) => user(`u${n}`, `山田 ${n}`, n));
  slot.attendance = people;
  for (const person of people.slice(0, 6)) {
    const result = assignPerson(slot, person, { type: "area-people", areaId: "area-momo-work" }, settings.tables);
    assert.equal(result.error, "");
    slot = result.slot;
  }
  const seventh = assignPerson(slot, people[6], { type: "area-people", areaId: "area-momo-work" }, settings.tables);
  assert.match(seventh.error, /6人/);
});

test("掃除枠は松前の15:00-15:30だけ出す", () => {
  assert.equal(showCleaningFrame("matsumae", "15:00-15:30"), true);
  assert.equal(showCleaningFrame("matsumae", "14:00-15:00"), false);
  assert.equal(showCleaningFrame("honmachi", "15:00-15:30"), false);
  const slot = emptySlot(settings, null);
  assert.equal(cleaningAreaOf(slot.areas).name, "施設内掃除");
});

test("自由配置の空座標は0にせず、未配置のまま残す", () => {
  assert.equal(clampPercent(null), null);
  assert.equal(clampPercent(undefined), null);
  const slot = emptySlot(settings, null);
  const box = emptyFreeBox("free-box2", "検品");
  slot.areas = [...regularAreas(slot.areas), box, ...slot.areas.filter((area) => !regularAreas(slot.areas).some((item) => item.id === area.id))];
  const saved = validateSlots({ t0900: slot }, settings).t0900;
  const found = saved.areas.find((area) => area.id === "free-box2");
  assert.equal(found?.x, null);
  assert.equal(found?.y, null);
});

test("モニタリングの時刻と外部の人は枠を動かさずに残る", () => {
  const slot = emptySlot(settings, null);
  const monitoring = slot.areas.find((area) => area.id === "area-monitoring")!;
  monitoring.tanto = "外部の会社";
  monitoring.timeStart = 2;
  monitoring.timeEnd = 4;
  const saved = validateSlots({ t0900: slot }, settings).t0900;
  const found = saved.areas.find((area) => area.id === "area-monitoring");
  assert.equal(found?.tanto, "外部の会社");
  assert.equal(found?.timeStart, 2);
  assert.equal(found?.timeEnd, 4);
  assert.equal(saved.areas.filter((area) => area.id === "area-monitoring").length, 1);
});
