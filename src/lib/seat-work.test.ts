import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import {
  addSeatRange,
  assignSeatWorks,
  canApplySeatWork,
  carryTableWorks,
  formatSeatList,
  layoutSeatNumbers,
  readSeatWorks,
  summarizeSeatWorks,
  tableWorkView,
  toggleSeat,
  uniqueSeats,
  workIdFromChoice,
  WORK_CHOICE_UNSET,
} from "./seat-work";
import { emptySlot, materializeSlots, movePerson, remapQuarter, timedPerson } from "./slot-ops";
import { validateSettings, validateSlots } from "./validate";
import type { PersonRef } from "./types";

const settings = defaultSettings();
const works = settings.works;
const pack = works[0].id;
const inspect = works[1].id;
const enclose = works[2].id;
const allowed = new Set(layoutSeatNumbers(settings.tables));

function person(id: string, name: string, number: number): PersonRef {
  return { id, name, number, kind: "user" };
}

test("1-8を一度に作業へ設定できる", () => {
  const selected = addSeatRange([], 1, 8, allowed);
  assert.deepEqual(selected, [1, 2, 3, 4, 5, 6, 7, 8]);
  const seatWorks = assignSeatWorks({}, selected, pack);
  assert.equal(Object.keys(seatWorks).length, 8);
  for (let seat = 1; seat <= 8; seat += 1) assert.equal(seatWorks[String(seat)], pack);
  assert.equal(seatWorks["9"], undefined);
});

test("13と14を作業Bに設定できる", () => {
  let selected = addSeatRange([], 1, 8, allowed);
  selected = toggleSeat(selected, 13, allowed);
  selected = toggleSeat(selected, 14, allowed);
  const seatWorks = assignSeatWorks(assignSeatWorks({}, [1, 2, 3, 4, 5, 6, 7, 8], pack), [13, 14], inspect);
  assert.equal(seatWorks["13"], inspect);
  assert.equal(seatWorks["14"], inspect);
  assert.equal(seatWorks["7"], pack);
});

test("同じ卓に複数の作業を置ける", () => {
  const table = settings.tables.find((item) => item.id === "B")!;
  const seatWorks = assignSeatWorks(assignSeatWorks({}, [7, 8], pack), [13, 14], inspect);
  const view = tableWorkView(table, seatWorks, works);
  assert.equal(view.pattern, "B");
  assert.equal(view.heading, "箱詰め 検品");
  assert.deepEqual(view.headingNames, ["箱詰め", "検品"]);
  assert.deepEqual(view.bands.map((band) => band.seats), [[7, 8], [13, 14]]);
});

test("作業は複数の卓にまたがれる", () => {
  const seatWorks = assignSeatWorks({}, [1, 2, 3, 4, 5, 6, 7, 8], pack);
  const a = tableWorkView(settings.tables[0], seatWorks, works);
  const b = tableWorkView(settings.tables[1], seatWorks, works);
  assert.equal(a.pattern, "A");
  assert.equal(b.bands[0]?.workId ?? seatWorks["7"], pack);
  assert.equal(seatWorks["7"], pack);
  assert.equal(seatWorks["8"], pack);
});

test("離れた座席を選べて、同じ番号は二重に数えない", () => {
  let selected = addSeatRange([], 1, 6, allowed);
  selected = toggleSeat(selected, 9, allowed);
  selected = toggleSeat(selected, 13, allowed);
  selected = toggleSeat(selected, 15, allowed);
  selected = addSeatRange(selected, 1, 6, allowed);
  assert.deepEqual(selected, [1, 2, 3, 4, 5, 6, 9, 13, 15]);
  assert.equal(uniqueSeats([1, 1, 9, 9]).length, 2);
  assert.equal(formatSeatList(selected), "1〜6、9、13、15番");
});

test("左右で作業が違うときは座席位置を保ったまま凡例で示す", () => {
  const table = settings.tables.find((item) => item.id === "B")!;
  const seatWorks = assignSeatWorks(assignSeatWorks({}, [7, 13], pack), [8, 14], inspect);
  const view = tableWorkView(table, seatWorks, works);
  assert.equal(view.pattern, "C");
  assert.deepEqual(table.seats, [7, 8, 13, 14]);
  assert.deepEqual(
    view.legend.map((row) => [row.workId, row.seats]),
    [
      [pack, [7, 13]],
      [inspect, [8, 14]],
    ],
  );
});

test("作業の変更と未設定への戻しができる", () => {
  let seatWorks = assignSeatWorks({}, [13, 14], inspect);
  seatWorks = assignSeatWorks(seatWorks, [13, 14], pack);
  assert.equal(seatWorks["13"], pack);
  seatWorks = assignSeatWorks(seatWorks, [13, 14], workIdFromChoice(WORK_CHOICE_UNSET));
  assert.equal(seatWorks["13"], undefined);
  assert.equal(canApplySeatWork([13], ""), false);
  assert.equal(canApplySeatWork([], pack), false);
  assert.equal(canApplySeatWork([13], pack), true);
});

test("作業を揃えると帯がひとつにまとまる", () => {
  const table = settings.tables.find((item) => item.id === "B")!;
  let seatWorks = assignSeatWorks(assignSeatWorks({}, [7, 8], pack), [13, 14], inspect);
  assert.equal(tableWorkView(table, seatWorks, works).pattern, "B");
  seatWorks = assignSeatWorks(seatWorks, [13, 14], pack);
  const view = tableWorkView(table, seatWorks, works);
  assert.equal(view.pattern, "A");
  assert.match(view.heading, /箱詰め/);
});

test("利用者を移しても座席の作業は残る", () => {
  let slot = emptySlot(settings, null);
  const user = person("a", "山田 太郎", 1);
  slot.attendance = [user];
  slot.seats["A:1"] = [timedPerson(user, slot.quarterCount)];
  slot.seatWorks = assignSeatWorks({}, [1, 6], pack);
  slot = movePerson(slot, user, { type: "seat", key: "A:6" });
  assert.equal(slot.seats["A:1"].length, 0);
  assert.equal(slot.seats["A:6"][0]?.id, "a");
  assert.equal(slot.seatWorks?.["1"], pack);
  assert.equal(slot.seatWorks?.["6"], pack);
});

test("保存して読み直しても座席の作業が残る", () => {
  const slot = emptySlot(settings, null);
  slot.seatWorks = assignSeatWorks(assignSeatWorks({}, [1, 2, 3, 4, 5, 6, 7, 8], pack), [13, 14], inspect);
  const saved = validateSlots({ t0900: slot }, settings);
  assert.equal(saved.t0900.seatWorks?.["1"], pack);
  assert.equal(saved.t0900.seatWorks?.["14"], inspect);
  const loaded = materializeSlots(saved, settings);
  assert.equal(loaded.t0900.seatWorks?.["8"], pack);
  assert.equal(loaded.t0900.seatWorks?.["13"], inspect);
});

test("ほかの時間帯と日付の作業は互いに影響しない", () => {
  const morning = emptySlot(settings, null);
  morning.seatWorks = assignSeatWorks({}, [1, 2], pack);
  const later = emptySlot(settings, morning);
  later.seatWorks = assignSeatWorks({}, [13], inspect);
  const saved = validateSlots({ t0900: morning, t1000: later }, settings);
  assert.equal(saved.t0900.seatWorks?.["1"], pack);
  assert.equal(saved.t0900.seatWorks?.["13"], undefined);
  assert.equal(saved.t1000.seatWorks?.["13"], inspect);
  assert.equal(saved.t1000.seatWorks?.["1"], undefined);
  const copied = remapQuarter(saved.t0900, 4);
  assert.equal(copied.seatWorks?.["1"], pack);
});

test("表示の切り替えは保存データを変えない", () => {
  const seatWorks = assignSeatWorks({}, [1, 2, 3, 4, 5, 6], pack);
  const before = JSON.stringify(seatWorks);
  const table = settings.tables[0];
  tableWorkView(table, seatWorks, works);
  summarizeSeatWorks(settings.tables, seatWorks, works);
  assert.equal(JSON.stringify(seatWorks), before);
});

test("既存データは座席作業がなくても読め、卓単位の作業は席へ引き継ぐ", () => {
  const legacy = emptySlot(settings, null);
  delete legacy.seatWorks;
  const loaded = validateSlots({ t0900: legacy }, settings);
  assert.deepEqual(loaded.t0900.seatWorks, {});
  const carried = carryTableWorks(settings.tables, works, undefined, { A: pack, B: inspect });
  assert.equal(carried["1"], pack);
  assert.equal(carried["6"], pack);
  assert.equal(carried["7"], inspect);
  const mixed = readSeatWorks({ tableWorks: { A: pack }, seatWorks: { "1": enclose } }, settings);
  assert.equal(mixed["1"], enclose);
  assert.equal(mixed["2"], pack);
  const oldSettings = { ...settings } as Record<string, unknown>;
  delete oldSettings.works;
  const cleaned = validateSettings(oldSettings);
  assert.equal(cleaned.works[0]?.name, "箱詰め");
});

test("作業別の座席一覧は席数で数え、配置人数とは別", () => {
  const seatWorks = assignSeatWorks(assignSeatWorks({}, [1, 2, 3, 4, 5, 6, 7, 8], pack), [13, 14], inspect);
  const summary = summarizeSeatWorks(settings.tables, seatWorks, works);
  assert.equal(summary.total, 31);
  assert.equal(summary.assigned, 10);
  assert.equal(summary.rows[0]?.label, "1〜8番");
  assert.equal(summary.rows[0]?.count, 8);
  assert.equal(summary.rows[1]?.label, "13・14番");
  assert.equal(summary.unset.label, "9〜12、15〜31番");
  assert.equal(summary.unset.count, 21);
});

test("一部未設定の卓は未設定を見分けられる", () => {
  const table = settings.tables.find((item) => item.id === "C")!;
  const seatWorks = assignSeatWorks({}, [9, 10], pack);
  const view = tableWorkView(table, seatWorks, works);
  assert.ok(view.pattern === "B" || view.pattern === "C");
  assert.deepEqual(view.unsetSeats, [15, 16]);
  assert.equal(view.heading, "箱詰め");
  assert.doesNotMatch(view.heading, /未設定/);
});

test("作業のない卓は未設定と出さない", () => {
  const table = settings.tables[0];
  const view = tableWorkView(table, {}, works);
  assert.equal(view.pattern, "D");
  assert.equal(view.heading, "");
  assert.deepEqual(view.headingNames, []);
});

test("座席番号はレイアウトから取り、31に固定しない", () => {
  const custom = defaultSettings();
  custom.tables = [{ id: "Z", label: "Z卓", cols: 2, seats: [40, 41], zone: "left" }];
  assert.deepEqual(layoutSeatNumbers(custom.tables), [40, 41]);
});
