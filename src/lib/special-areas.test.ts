import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { alignSlot, emptySlot, materializeSlots, timedPerson } from "./slot-ops";
import { ensureSpecialAreas, isSpecialAreaId, SPECIAL_AREAS } from "./special-areas";
import { validateSettings, validateSlots } from "./validate";

const settings = defaultSettings();

test("特別欄は欠けていても必ず付き、通常の作業場所とは分けて残る", () => {
  const slot = emptySlot(settings);
  assert.deepEqual(
    slot.areas.filter((area) => isSpecialAreaId(area.id)).map((area) => area.id),
    SPECIAL_AREAS.map((area) => area.id),
  );
  const stripped = slot.areas.filter((area) => !isSpecialAreaId(area.id));
  const restored = ensureSpecialAreas(stripped);
  assert.equal(restored.filter((area) => isSpecialAreaId(area.id)).length, 2);
  assert.equal(restored.filter((area) => !isSpecialAreaId(area.id)).length, stripped.length);
});

test("旧データの特別欄にいた人は残し、重複は一つにまとめる", () => {
  const person = timedPerson({ id: "a", name: "山田 太郎", number: 1, kind: "user" }, 4);
  const areas = [
    { id: "area-office", name: "事務作業", tanto: "", people: [], staff: [], workType: "" as const },
    { id: "area-monitoring", name: "旧モニタリング", tanto: "青木", people: [person], staff: [], workType: "" as const },
    { id: "other-mon", name: "外部の人とのモニタリング", tanto: "", people: [person], staff: [], workType: "" as const },
  ];
  const next = ensureSpecialAreas(areas);
  const monitoring = next.find((area) => area.id === "area-monitoring");
  assert.equal(monitoring?.name, "外部の人とのモニタリング");
  assert.equal(monitoring?.people.length, 1);
  assert.equal(monitoring?.people[0]?.id, "a");
  assert.equal(next.filter((area) => area.id === "area-monitoring").length, 1);
  assert.ok(next.some((area) => area.id === "area-meeting"));
});

test("保存と再読込でも特別欄が残り、設定からも消えない", () => {
  const slot = emptySlot(settings);
  slot.areas = slot.areas.filter((area) => area.id !== "area-meeting");
  const saved = validateSlots({ t0900: slot }, settings);
  assert.ok(saved.t0900.areas.some((area) => area.id === "area-meeting"));
  const loaded = materializeSlots({ t0900: { ...slot, areas: slot.areas.filter((area) => !isSpecialAreaId(area.id)) } }, settings);
  assert.equal(loaded.t0900.areas.filter((area) => isSpecialAreaId(area.id)).length, 2);
  const cleaned = validateSettings({ ...settings, areas: settings.areas.filter((area) => area.id !== "area-monitoring") });
  assert.ok(cleaned.areas.some((area) => area.id === "area-monitoring"));
  const aligned = alignSlot({ areas: [] }, settings, 4);
  assert.equal(aligned.areas.filter((area) => isSpecialAreaId(area.id)).length, 2);
});
