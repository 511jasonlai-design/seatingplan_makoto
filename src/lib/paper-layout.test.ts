import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings, defaultTables } from "./defaults";
import {
  applyPaperChartLayout,
  dropSharedExtraTables,
  extraSeatNotice,
  isSharedExtraTable,
  keepRecoveredPeople,
  paperChartSeatNumbers,
  recoverRemovedSeatPlacements,
  SHARED_EXTRA_TABLES,
} from "./paper-layout";
import { emptySlot, materializeSlots, unplacedAttendance } from "./slot-ops";
import { validateSettings } from "./validate";
import type { PersonRef, TableConfig } from "./types";

const sharedH = SHARED_EXTRA_TABLES[0];
const sharedJ = SHARED_EXTRA_TABLES[1];

function user(id: string, name: string, number: number): PersonRef {
  return { id, name, number, kind: "user" };
}

test("初期の座席表は紙と同じ1から24だけ", () => {
  const settings = defaultSettings();
  assert.deepEqual(
    settings.tables.map((table) => table.id),
    ["A", "B", "C", "D", "E", "F", "G"],
  );
  assert.deepEqual(paperChartSeatNumbers(settings.tables), [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
  ]);
  assert.equal(settings.tables.some((table) => table.id === "H" || table.id === "J"), false);
});

test("共有レイアウトのH卓とJ卓だけ外し、作り変えた卓は残す", () => {
  const shared = [...defaultTables, sharedH, sharedJ];
  assert.deepEqual(
    dropSharedExtraTables(shared).map((table) => table.id),
    ["A", "B", "C", "D", "E", "F", "G"],
  );
  const customH: TableConfig = { id: "H", label: "H卓", cols: 2, seats: [25, 26], zone: "extra" };
  assert.equal(isSharedExtraTable(customH), false);
  assert.deepEqual(
    dropSharedExtraTables([...defaultTables, customH, sharedJ]).map((table) => table.id),
    ["A", "B", "C", "D", "E", "F", "G", "H"],
  );
  const migrated = applyPaperChartLayout({ ...defaultSettings(), tables: shared });
  assert.equal(migrated.tables.some((table) => table.id === "H" || table.id === "J"), false);
  assert.doesNotThrow(() => validateSettings(migrated));
});

test("外した卓の座席にいた人は未配置へ戻し、空席の記録だけ消す", () => {
  const settings = defaultSettings();
  const person = user("u1", "山田 太郎", 1);
  const stored = {
    t0900: {
      ...emptySlot({ ...settings, tables: [...settings.tables, sharedH, sharedJ] }, null),
      attendance: [person],
      seats: {
        "A:1": [],
        "H:25": [{ ...person, start: 0, end: 4 }],
        "J:31": [],
      },
    },
  };
  const recovered = recoverRemovedSeatPlacements(stored, settings.tables);
  assert.equal(recovered.changed, true);
  assert.equal(recovered.moves[0]?.key, "H:25");
  assert.equal("H:25" in ((recovered.slots.t0900 as { seats: Record<string, unknown> }).seats), false);
  assert.equal("J:31" in ((recovered.slots.t0900 as { seats: Record<string, unknown> }).seats), false);
  assert.deepEqual(recovered.retiredExtraSeats.t0900["H:25"], [{ ...person, start: 0, end: 4 }]);
  const loaded = materializeSlots(recovered.slots, settings).t0900;
  assert.equal(loaded.attendance[0]?.id, "u1");
  assert.deepEqual(unplacedAttendance(loaded).map((item) => item.id), ["u1"]);
  assert.match(extraSeatNotice(recovered.moves), /H卓/);
});

test("保存時に外した座席の人が欠けていても出勤へ戻す", () => {
  const settings = defaultSettings();
  const person = user("u1", "山田 太郎", 1);
  const stored = {
    t0900: {
      attendance: [person],
      seats: { "H:25": [{ ...person, start: 0, end: 4 }] },
    },
  };
  const recovered = recoverRemovedSeatPlacements(stored, settings.tables);
  const incoming = { t0900: { attendance: [], seats: { "A:1": [] } } };
  const kept = keepRecoveredPeople(incoming, recovered).t0900 as { attendance: PersonRef[] };
  assert.equal(kept.attendance[0]?.id, "u1");
});
