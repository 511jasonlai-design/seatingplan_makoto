import assert from "node:assert/strict";
import test from "node:test";
import { boardSpace, callerMayUseBoard } from "./guard";

function identity(partial: Parameters<typeof callerMayUseBoard>[0]) {
  return { kind: "person", ...partial };
}

test("a team admin, member, or admitted key may use the shared board", () => {
  assert.equal(callerMayUseBoard(identity({ appVisibility: "team", teamRole: "admin", userId: 1 })), true);
  assert.equal(callerMayUseBoard(identity({ appVisibility: "team", teamRole: "member", userId: 2 })), true);
  assert.equal(
    callerMayUseBoard(identity({ appVisibility: "team", kind: "key", teamRole: "service", ownerTeamId: 4 })),
    true,
  );
});

test("a private app admits an invited person or a key its owner granted", () => {
  assert.equal(callerMayUseBoard(identity({ appVisibility: "private", userId: 9 })), true);
  assert.equal(
    callerMayUseBoard(identity({ appVisibility: "private", kind: "key", ownerUserId: 9 })),
    true,
  );
  assert.equal(
    callerMayUseBoard(identity({ appVisibility: "private", kind: "key", ownerTeamId: 3 })),
    true,
  );
});

test("a public caller and a team caller without a role are refused", () => {
  assert.equal(callerMayUseBoard(identity({ appVisibility: "public", kind: "key", ownerUserId: 9 })), false);
  assert.equal(callerMayUseBoard(identity({ appVisibility: "public", userId: 9 })), false);
  assert.equal(callerMayUseBoard(identity({ appVisibility: "team", userId: 9 })), false);
  assert.equal(callerMayUseBoard(identity({ appVisibility: "private", kind: "person" })), false);
  assert.equal(callerMayUseBoard(identity({ appVisibility: "private", kind: "key" })), false);
});

test("a visitor with no sign-in header is refused", () => {
  assert.equal(boardSpace({ verified: false, reason: "missing_header" }), null);
  assert.equal(boardSpace({ verified: false, reason: "bad_signature" }), null);
  assert.equal(
    boardSpace({ verified: true, appVisibility: "private", kind: "person", userId: 1, stage: "preview" }),
    "preview",
  );
});
