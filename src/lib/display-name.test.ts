import assert from "node:assert/strict";
import test from "node:test";
import { areaStaffBeside, shortDisplayName, shortNameMap, splitPersonName } from "./display-name";

test("苗字が一意なら苗字だけを出す", () => {
  assert.equal(shortDisplayName("山田 太郎", ["山田 太郎", "佐藤 花子"]), "山田");
  assert.equal(shortDisplayName("青木 直樹", ["青木 直樹"]), "青木");
});

test("同姓なら空白と名前の先頭1文字を足し、括弧は使わない", () => {
  const context = ["岡田 大和", "岡田 英", "佐藤 花子"];
  assert.equal(shortDisplayName("岡田 大和", context), "岡田 大");
  assert.equal(shortDisplayName("岡田 英", context), "岡田 英");
  assert.equal(shortDisplayName("佐藤 花子", context), "佐藤");
  assert.doesNotMatch(shortDisplayName("岡田 大和", context), /[（）()]/);
});

test("空白のない名前はそのまま出す", () => {
  assert.deepEqual(splitPersonName("管理者"), { surname: "管理者", given: "" });
  assert.equal(shortDisplayName("管理者", ["管理者", "山田 太郎"]), "管理者");
});

test("作業名の横の職員名は苗字だけにし、担当と職員の重複は出さない", () => {
  const names = shortNameMap([
    { id: "s1", name: "青木 直樹" },
    { id: "u1", name: "山田 太郎" },
  ]);
  const label = areaStaffBeside(
    { tanto: "青木 直樹", staff: [{ id: "s1", name: "青木 直樹" }] },
    (person) => names.get(person.id) ?? person.name,
    ["青木 直樹", "山田 太郎"],
  );
  assert.equal(label, "青木");
});

test("同じ文脈の人だけで同姓を判定する", () => {
  const map = shortNameMap([
    { id: "a", name: "岡田 大和" },
    { id: "b", name: "岡田 英" },
    { id: "c", name: "山田 太郎" },
  ]);
  assert.equal(map.get("a"), "岡田 大");
  assert.equal(map.get("b"), "岡田 英");
  assert.equal(map.get("c"), "山田");
});
