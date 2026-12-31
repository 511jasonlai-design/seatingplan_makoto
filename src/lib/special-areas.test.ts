import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { alignSlot, assignPerson, emptySlot, materializeSlots, movePerson, removeSpanAt, setAttendance, timedPerson } from "./slot-ops";
import { ensureSpecialAreas, isSpecialAreaId, SPECIAL_AREAS, specialAreaHasPrintData, specialAreasForPrint } from "./special-areas";
import { validateSettings, validateSlots } from "./validate";
import type { PersonRef } from "./types";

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
  assert.equal(restored.filter((area) => !isSpecialAreaId(area.id) && area.id !== "area-cleaning").length, stripped.filter((area) => area.id !== "area-cleaning").length);
  assert.ok(restored.some((area) => area.id === "area-cleaning"));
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

test("座席にいる人も同じ時間にモニタリングへ置け、片方を外してももう片方は残る", () => {
  const user: PersonRef = { id: "a", name: "山田 太郎", number: 1, kind: "user" };
  let slot = setAttendance(emptySlot(settings), [user]);
  slot = movePerson(slot, user, { type: "seat", key: "A:1" });
  const added = assignPerson(slot, user, { type: "area-people", areaId: "area-monitoring" }, settings.tables);
  assert.equal(added.error, "");
  slot = added.slot;
  assert.equal(slot.seats["A:1"][0]?.id, "a");
  assert.equal(slot.areas.find((area) => area.id === "area-monitoring")?.people[0]?.id, "a");
  const saved = validateSlots({ t0900: slot }, settings).t0900;
  assert.equal(saved.seats["A:1"][0]?.id, "a");
  assert.equal(saved.areas.find((area) => area.id === "area-monitoring")?.people[0]?.id, "a");
  const withoutSeat = removeSpanAt(saved, "a", { type: "seat", key: "A:1" }, 0);
  assert.equal(withoutSeat.seats["A:1"].length, 0);
  assert.equal(withoutSeat.areas.find((area) => area.id === "area-monitoring")?.people[0]?.id, "a");
  const withoutMonitoring = removeSpanAt(saved, "a", { type: "area-people", areaId: "area-monitoring" }, 0);
  assert.equal(withoutMonitoring.seats["A:1"][0]?.id, "a");
  assert.equal(withoutMonitoring.areas.find((area) => area.id === "area-monitoring")?.people.length, 0);
});

test("印刷では空のモニタリングと会議を出さず、片方だけデータがあればその枠だけ出す", () => {
  const slot = emptySlot(settings);
  const monitoring = slot.areas.find((area) => area.id === "area-monitoring")!;
  const meeting = slot.areas.find((area) => area.id === "area-meeting")!;
  assert.equal(specialAreaHasPrintData(monitoring), false);
  assert.equal(specialAreaHasPrintData(meeting), false);
  assert.deepEqual(specialAreasForPrint(slot.areas).map((area) => area.id), []);

  monitoring.tanto = "   ";
  assert.equal(specialAreaHasPrintData(monitoring), false);

  monitoring.tanto = "外部の会社";
  assert.equal(specialAreaHasPrintData(monitoring), true);
  assert.deepEqual(specialAreasForPrint(slot.areas).map((area) => area.id), ["area-monitoring"]);

  monitoring.tanto = "";
  monitoring.timeStart = 1;
  monitoring.timeEnd = 3;
  assert.deepEqual(specialAreasForPrint(slot.areas).map((area) => area.id), ["area-monitoring"]);

  monitoring.timeStart = null;
  monitoring.timeEnd = null;
  const user: PersonRef = { id: "a", name: "山田 太郎", number: 1, kind: "user" };
  meeting.people = [timedPerson(user, slot.quarterCount)];
  assert.deepEqual(specialAreasForPrint(slot.areas).map((area) => area.id), ["area-meeting"]);

  monitoring.staff = [timedPerson({ id: "s1", name: "青木 直樹", number: null, kind: "staff" }, slot.quarterCount)];
  assert.deepEqual(specialAreasForPrint(slot.areas).map((area) => area.id), ["area-monitoring", "area-meeting"]);
});

test("会議は座席と同じ時間に重ねられず、担当データは読み込める", () => {
  const user: PersonRef = { id: "a", name: "山田 太郎", number: 1, kind: "user" };
  let slot = setAttendance(emptySlot(settings), [user]);
  slot = movePerson(slot, user, { type: "seat", key: "A:1" });
  const meeting = assignPerson(slot, user, { type: "area-people", areaId: "area-meeting" }, settings.tables);
  assert.match(meeting.error, /空いている枠がありません|同じ時間/);
  slot.areas.find((area) => area.id === "area-meeting")!.tanto = "青木 直樹";
  const loaded = alignSlot(slot, settings, 4);
  assert.equal(loaded.areas.find((area) => area.id === "area-meeting")?.tanto, "青木 直樹");
});
