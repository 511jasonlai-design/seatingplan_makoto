import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Query } from "./db";
import { insertLoginFailure, loginIsLimited, pruneAndCount } from "./login-limit";
import { insertFirstAdmin, isAdmin, sessionView } from "./session";
import { privateOwnerMayBootstrap } from "./owner-bootstrap";
import { decideSetup, LOGIN_LOCKED, SETUP_ALREADY_DONE, SETUP_CODE_MISMATCH, SETUP_CONFIRM_MISMATCH } from "./setup-flow";
import { canonSetupCode, setupTokenMatches } from "./setup-token";

test("logged-out session does not say whether an account exists", () => {
  const body = JSON.stringify(sessionView(null));
  assert.equal(body, JSON.stringify({ username: null }));
  assert.equal(body.includes("setupRequired"), false);
  const signedIn = sessionView({ id: "acct1", username: "kanri", role: "admin" });
  assert.equal(signedIn.role, "admin");
  assert.equal("setupRequired" in signedIn, false);
});

test("setup token ignores paste whitespace and unicode form", () => {
  const previous = process.env.ZASEKI_SETUP_TOKEN;
  process.env.ZASEKI_SETUP_TOKEN = "test-token-value\n";
  try {
    assert.equal(setupTokenMatches("test-token-value"), true);
    assert.equal(setupTokenMatches("test-token-value\r\n"), true);
    assert.equal(setupTokenMatches("  test-token-value  "), true);
    assert.equal(setupTokenMatches("test-token-value\u200b"), true);
    assert.equal(setupTokenMatches("\uFEFFtest-token-value"), true);
    assert.equal(setupTokenMatches("other-token-value"), false);
    assert.equal(setupTokenMatches("test-token-valu"), false);
    assert.equal(setupTokenMatches(""), false);
    process.env.ZASEKI_SETUP_TOKEN = "e\u0301-token";
    assert.equal(setupTokenMatches("é-token"), true);
    process.env.ZASEKI_SETUP_TOKEN = "  test-token-value\u00a0";
    assert.equal(canonSetupCode("test-token-value"), "test-token-value");
    assert.equal(setupTokenMatches("test-token-value"), true);
    process.env.ZASEKI_SETUP_TOKEN = "";
    assert.equal(setupTokenMatches("test-token-value"), false);
  } finally {
    if (previous === undefined) delete process.env.ZASEKI_SETUP_TOKEN;
    else process.env.ZASEKI_SETUP_TOKEN = previous;
  }
});

test("setup errors stay distinct", () => {
  const base = {
    blocked: false,
    setupAttempt: true,
    confirmMatches: true,
    loggedIn: false,
    tokenOk: false,
    ownerOk: false,
    created: false,
  };
  assert.equal(decideSetup({ ...base, blocked: true, tokenOk: true }), "locked");
  assert.equal(decideSetup({ ...base, confirmMatches: false, tokenOk: true }), "confirm");
  assert.equal(decideSetup({ ...base, loggedIn: true }), "session");
  assert.equal(decideSetup({ ...base, tokenOk: true, created: true }), "created");
  assert.equal(decideSetup({ ...base, ownerOk: true, created: true }), "created");
  assert.equal(decideSetup({ ...base, tokenOk: true }), "already");
  assert.equal(decideSetup(base), "bad-code");
  assert.equal(decideSetup({ ...base, setupAttempt: false }), "bad-login");
  assert.equal(SETUP_CODE_MISMATCH, "初期設定コードが違います");
  assert.equal(SETUP_CONFIRM_MISMATCH, "パスワードが一致しません");
  assert.equal(SETUP_ALREADY_DONE.includes("初期設定は済んでいます"), true);
  assert.equal(LOGIN_LOCKED.includes("試行が多すぎます"), true);
});

test("only a private signed-in person can skip the setup code", () => {
  assert.equal(privateOwnerMayBootstrap({ verified: true, kind: "person", appVisibility: "private", userId: 7 }), true);
  assert.equal(privateOwnerMayBootstrap({ verified: true, kind: "person", simulated: true, appVisibility: "team", userId: 0 }), true);
  assert.equal(privateOwnerMayBootstrap({ verified: true, kind: "person", appVisibility: "public", userId: 7 }), false);
  assert.equal(privateOwnerMayBootstrap({ verified: true, kind: "person", appVisibility: "team", userId: 7 }), false);
  assert.equal(privateOwnerMayBootstrap({ verified: true, kind: "key", appVisibility: "private", userId: 7 }), false);
  assert.equal(privateOwnerMayBootstrap({ verified: false, kind: "person", appVisibility: "private", userId: 7 }), false);
  assert.equal(privateOwnerMayBootstrap({ verified: true, kind: "person", appVisibility: "private", userId: 0 }), false);
});

test("login limits and admin role are fixed rules", () => {
  assert.equal(loginIsLimited(7, 19), false);
  assert.equal(loginIsLimited(8, 0), true);
  assert.equal(loginIsLimited(0, 20), true);
  assert.equal(isAdmin({ id: "a", username: "kanri", role: "admin" }), true);
  assert.equal(isAdmin({ id: "b", username: "staff", role: "user" }), false);
});

test("login failures stay in the database until the window passes", async () => {
  const db = new PGlite();
  await db.exec(`
    create table login_failures (
      username_key text not null,
      ip text not null,
      attempted_at timestamptz not null default now()
    );
    create table accounts (
      id text primary key,
      username text not null,
      username_key text not null unique,
      password_hash text not null,
      role text not null,
      created_at timestamptz not null default now()
    );
  `);
  const query: Query = async (text, params = []) => (await db.query(text, params)).rows as never[];
  for (let i = 0; i < 8; i += 1) await insertLoginFailure(query, "kanri", "203.0.113.4");
  const blocked = await pruneAndCount(query, "kanri", "203.0.113.9");
  assert.equal(loginIsLimited(blocked.user, blocked.ip), true);
  await db.exec(`update login_failures set attempted_at = now() - interval '1 hour'`);
  const cleared = await pruneAndCount(query, "kanri", "203.0.113.4");
  assert.equal(cleared.user, 0);
  assert.equal(cleared.ip, 0);
  await db.close();
});

test("the first account is the only admin created while the table is empty", async () => {
  const db = new PGlite();
  await db.exec(`
    create table accounts (
      id text primary key,
      username text not null,
      username_key text not null unique,
      password_hash text not null,
      role text not null,
      created_at timestamptz not null default now()
    );
  `);
  const created = await db.transaction(async (tx) => {
    const query: Query = async (text, params = []) => (await tx.query(text, params)).rows as never[];
    const first = await insertFirstAdmin(query, { id: "acct" + "a".repeat(32), username: "kanri", passwordHash: "hash" });
    const second = await insertFirstAdmin(query, { id: "acct" + "b".repeat(32), username: "other", passwordHash: "hash" });
    return { first, second };
  });
  assert.equal(created.first?.role, "admin");
  assert.equal(created.second, null);
  const rows = (await db.query<{ n: number }>(`select count(*)::int as n from accounts`)).rows;
  assert.equal(Number(rows[0]?.n), 1);
  await db.close();
});
