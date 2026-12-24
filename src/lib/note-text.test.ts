import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { assignDuty, assignPerson, emptySlot } from "./slot-ops";
import { appendNoteName, displayNoteLabel, hydrateSlotNotes, migrateNote, noteDisplayText } from "./note-text";
import type { PersonRef } from "./types";
import { validateSlots } from "./validate";

const staff = (id: string, name: string): PersonRef => ({ id, name, number: null, kind: "staff" });
const roster = [staff("s1", "青木 直樹"), staff("s2", "石川 真由"), staff("s3", "森本")];

test("既定の送迎メモだけ表示名を変え、保存名は変えない", () => {
  assert.equal(displayNoteLabel("送迎"), "送迎メモ");
  assert.equal(displayNoteLabel("送迎メモ"), "送迎メモ");
  assert.equal(displayNoteLabel("送迎担当"), "送迎担当");
});

test("職員名をメモへ足しても、既存の自由記述は残る", () => {
  assert.equal(appendNoteName("8時台あり", "森本"), "8時台あり、森本");
  assert.equal(appendNoteName("8時台あり、森本", "森本"), "8時台あり、森本");
  assert.equal(appendNoteName("", "青木 直樹"), "青木 直樹");
});

test("古いメモの職員名は選択済みになり、自由記述は残る", () => {
  const named = migrateNote({ id: "note-support", label: "支援担当", value: "青木 直樹", staff: [] }, roster);
  assert.deepEqual(named.staff?.map((person) => person.name), ["青木 直樹"]);
  assert.equal(named.value, "");
  const free = migrateNote({ id: "note-transport", label: "送迎", value: "8時台あり" }, roster);
  assert.deepEqual(free.staff, []);
  assert.equal(free.value, "8時台あり");
  const mixed = migrateNote({ id: "note-transport", label: "送迎", value: "8時台あり、森本" }, roster);
  assert.deepEqual(mixed.staff?.map((person) => person.name), ["森本"]);
  assert.equal(mixed.value, "8時台あり");
  assert.equal(noteDisplayText(mixed), "森本、8時台あり");
});

test("同じ名前の職員が複数いるときは自由記述のまま残す", () => {
  const twins = [staff("s1", "青木 直樹"), staff("s9", "青木 直樹")];
  const kept = migrateNote({ id: "note-support", label: "支援担当", value: "青木 直樹" }, twins);
  assert.deepEqual(kept.staff, []);
  assert.equal(kept.value, "青木 直樹");
});

test("古いメモの自由記述は保存し直しても残る", () => {
  const slot = emptySlot(defaultSettings(), null);
  const transport = slot.notes.find((note) => note.id === "note-transport");
  assert.ok(transport);
  transport.value = "8時台あり";
  const loaded = validateSlots({ t0900: slot }, defaultSettings());
  assert.equal(loaded.t0900.notes.find((note) => note.id === "note-transport")?.value, "8時台あり");
});

test("保存時に名簿の職員名をメモの選択へ移し、自由記述は消さない", () => {
  const slot = emptySlot(defaultSettings(), null);
  const support = slot.notes.find((note) => note.id === "note-support");
  const transport = slot.notes.find((note) => note.id === "note-transport");
  assert.ok(support && transport);
  support.value = "青木 直樹";
  transport.value = "8時台あり";
  const loaded = validateSlots({ t0900: slot }, defaultSettings(), undefined, roster);
  const nextSupport = loaded.t0900.notes.find((note) => note.id === "note-support");
  const nextTransport = loaded.t0900.notes.find((note) => note.id === "note-transport");
  assert.deepEqual(nextSupport?.staff?.map((person) => person.id), ["s1"]);
  assert.equal(nextSupport?.value, "");
  assert.deepEqual(nextTransport?.staff, []);
  assert.equal(nextTransport?.value, "8時台あり");
});

test("メモの職員は複数選べ、受入の制限はメモには付かない", () => {
  const settings = defaultSettings();
  let slot = emptySlot(settings, null);
  const aoki = staff("s1", "青木 直樹");
  const ishikawa = staff("s2", "石川 真由");
  slot.staffOnDuty = [aoki, ishikawa];
  slot = assignDuty(slot, "reception", aoki).slot;
  const support = slot.notes.find((note) => note.id === "note-support");
  assert.ok(support);
  support.staff = [aoki, ishikawa];
  support.value = "";
  const seated = assignPerson(slot, aoki, { type: "seat", key: "A:1" }, settings.tables);
  assert.match(seated.error, /受入/);
  const loaded = validateSlots({ t0900: slot }, settings, undefined, roster);
  assert.equal(loaded.t0900.notes.find((note) => note.id === "note-support")?.staff?.length, 2);
  const hydrated = hydrateSlotNotes(slot, roster);
  assert.equal(hydrated.notes.find((note) => note.id === "note-support")?.staff?.length, 2);
});
