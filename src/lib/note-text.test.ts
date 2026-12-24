import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettings } from "./defaults";
import { emptySlot } from "./slot-ops";
import { appendNoteName, displayNoteLabel } from "./note-text";
import { validateSlots } from "./validate";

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

test("古いメモの自由記述は保存し直しても残る", () => {
  const slot = emptySlot(defaultSettings(), null);
  const transport = slot.notes.find((note) => note.id === "note-transport");
  assert.ok(transport);
  transport.value = "8時台あり";
  const loaded = validateSlots({ t0900: slot }, defaultSettings());
  assert.equal(loaded.t0900.notes.find((note) => note.id === "note-transport")?.value, "8時台あり");
});
