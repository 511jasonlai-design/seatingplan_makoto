import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { assignDuty, assignPerson, emptySlot, movePerson, removeDuty, setStaffOnDuty } from "./slot-ops";
import type { PersonRef } from "./types";
import { validateSlots } from "./validate";

const settings = defaultSettings();
const staff = (id: string, name: string): PersonRef => ({ id, name, number: null, kind: "staff" });
const user = (id: string, name: string): PersonRef => ({ id, name, number: 1, kind: "user" });

test("受入・サポート・送迎は職員だけを受け付け、同じ人は一つだけ", () => {
  const slot = emptySlot(settings, null);
  const aoki = staff("s1", "青木 直樹");
  slot.staffOnDuty = [aoki];
  assert.equal(assignDuty(slot, "reception", user("u1", "山田 太郎")).error, "職員だけを選べます。");
  const received = assignDuty(slot, "reception", aoki);
  assert.equal(received.error, "");
  assert.equal(received.slot.duties.reception[0]?.name, "青木 直樹");
  assert.match(assignDuty(received.slot, "support", aoki).error, /すでに/);
  const both = assignDuty(received.slot, "transport", staff("s2", "石川 真由"));
  assert.equal(both.slot.duties.transport.length, 1);
  const more = assignDuty(both.slot, "transport", staff("s3", "森本"));
  assert.equal(more.slot.duties.transport.length, 2);
});

test("受入などに入った職員は座席・職員欄・担当へ置けず、外すと戻れる", () => {
  let slot = emptySlot(settings, null);
  const aoki = staff("s1", "青木 直樹");
  slot.staffOnDuty = [aoki];
  slot = assignDuty(slot, "reception", aoki).slot;
  const seat = assignPerson(slot, aoki, { type: "seat", key: "A:1" }, settings.tables);
  assert.match(seat.error, /受入/);
  assert.equal(seat.slot.seats["A:1"].length, 0);
  const area = assignPerson(slot, aoki, { type: "area-staff", areaId: slot.areas[0].id }, settings.tables);
  assert.match(area.error, /受入/);
  const special = assignPerson(slot, aoki, { type: "area-staff", areaId: "area-meeting" }, settings.tables);
  assert.match(special.error, /受入/);
  const tanto = assignPerson(slot, aoki, { type: "tanto", areaId: slot.areas[0].id }, settings.tables);
  assert.match(tanto.error, /受入/);
  assert.equal(movePerson(slot, aoki, { type: "seat", key: "A:1" }).seats["A:1"].length, 0);
  slot = removeDuty(slot, "reception", aoki.id);
  const placed = assignPerson(slot, aoki, { type: "seat", key: "A:1" }, settings.tables);
  assert.equal(placed.error, "");
  assert.equal(placed.slot.seats["A:1"][0]?.id, "s1");
});

test("すでに配置されている職員は受入に入れない", () => {
  const slot = emptySlot(settings, null);
  const aoki = staff("s1", "青木 直樹");
  slot.staffOnDuty = [aoki];
  const seated = assignPerson(slot, aoki, { type: "seat", key: "A:1" }, settings.tables).slot;
  assert.match(assignDuty(seated, "support", aoki).error, /別の配置/);
});

test("当番から外した職員は受入からも外れ、古い保存データは空の担当として読める", () => {
  let slot = emptySlot(settings, null);
  const aoki = staff("s1", "青木 直樹");
  slot = assignDuty(slot, "transport", aoki).slot;
  slot = setStaffOnDuty(slot, []);
  assert.equal(slot.duties.transport.length, 0);
  const legacy = emptySlot(settings, null) as unknown as Record<string, unknown>;
  delete legacy.duties;
  const loaded = validateSlots({ t0900: legacy }, settings);
  assert.deepEqual(loaded.t0900.duties, { reception: [], support: [], transport: [] });
});

test("保存時に利用者や重複した担当は拒否する", () => {
  const slot = emptySlot(settings, null);
  slot.duties.reception = [user("u1", "山田 太郎")];
  assert.throws(() => validateSlots({ t0900: slot }, settings), /職員だけ/);
  const aoki = staff("s1", "青木 直樹");
  const busy = emptySlot(settings, null);
  busy.staffOnDuty = [aoki];
  busy.seats["A:1"] = [{ ...aoki, start: 0, end: busy.quarterCount }];
  busy.duties.support = [aoki];
  assert.throws(() => validateSlots({ t0900: busy }, settings), /サポート/);
});
