import assert from "node:assert/strict";
import test from "node:test";
import { nearestPlacementDrop, printSlotPages } from "./drop-target";

const seat = { id: "seat:A:1", left: 100, top: 100, right: 180, bottom: 170 };

test("a drop just outside a seat still lands on that seat", () => {
  assert.equal(nearestPlacementDrop(188, 130, [seat]), "seat:A:1");
  assert.equal(nearestPlacementDrop(140, 92, [seat]), "seat:A:1");
});

test("a drop clearly outside the cells does not snap to a seat", () => {
  assert.equal(nearestPlacementDrop(230, 130, [seat]), null);
  assert.equal(nearestPlacementDrop(40, 40, [seat]), null);
});

test("the attendance column is not a near-miss placement target", () => {
  assert.equal(nearestPlacementDrop(188, 130, [{ id: "pool", left: 100, top: 100, right: 180, bottom: 170 }]), null);
});

test("six time slots print as two pages of three", () => {
  assert.deepEqual(printSlotPages(["a", "b", "c", "d", "e", "f"]), [
    ["a", "b", "c"],
    ["d", "e", "f"],
  ]);
});
