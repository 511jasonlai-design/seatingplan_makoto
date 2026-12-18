import assert from "node:assert/strict";
import test from "node:test";
import { dataSpaceFromIdentity } from "./guard";
import { checkPassword, checkUsername, hashPassword, verifyPassword } from "./passwords";
import { contentSecurityPolicy } from "./frame";
import { clearSessionCookie, readCookie, sessionCookie } from "./session";

test("preview hosts keep a separate data space after login", () => {
  assert.equal(dataSpaceFromIdentity({ verified: true, stage: "preview" }), "preview");
  assert.equal(dataSpaceFromIdentity({ verified: true, stage: "production" }), "production");
  assert.equal(dataSpaceFromIdentity({ verified: false }), "production");
});

test("usernames and passwords have limits and no stored plaintext", async () => {
  assert.equal(checkUsername("  "), "ユーザー名を入力してください");
  assert.equal(checkUsername("試験 太郎"), "ユーザー名は32文字までです。使えるのは文字、数字、_、-、. です");
  assert.equal(checkUsername("matsumae-staff"), null);
  assert.equal(checkPassword("short"), "パスワードは8文字以上にしてください");
  assert.equal(checkPassword("a".repeat(73)), "パスワードは72文字までです");
  const hash = await hashPassword("correct-horse-1");
  assert.equal(hash.includes("correct-horse-1"), false);
  assert.equal(await verifyPassword("correct-horse-1", hash), true);
  assert.equal(await verifyPassword("wrong-horse-1", hash), false);
});

test("session cookie is read by name", () => {
  const request = new Request("http://local/", { headers: { cookie: "other=1; zaseki_session=abc.def; extra=2" } });
  assert.equal(readCookie(request), "abc.def");
  assert.equal(readCookie(new Request("http://local/")), null);
});

test("https session cookie can be sent inside a teams iframe", () => {
  const secure = sessionCookie("token-value", true);
  assert.match(secure, /SameSite=None/);
  assert.match(secure, /Secure/);
  assert.match(secure, /HttpOnly/);
  assert.equal(secure.includes("SameSite=Lax"), false);
  const local = sessionCookie("token-value", false);
  assert.match(local, /SameSite=Lax/);
  assert.equal(local.includes("Secure"), false);
  const cleared = clearSessionCookie(true);
  assert.match(cleared, /Max-Age=0/);
  assert.match(cleared, /SameSite=None/);
  assert.match(cleared, /Secure/);
});

test("framing policy allows teams and does not deny embedding", () => {
  const policy = contentSecurityPolicy();
  assert.match(policy, /frame-ancestors /);
  assert.match(policy, /https:\/\/teams\.microsoft\.com/);
  assert.match(policy, /https:\/\/\*\.teams\.microsoft\.com/);
  assert.match(policy, /https:\/\/teams\.cloud\.microsoft/);
  assert.match(policy, /https:\/\/\*\.cloud\.microsoft/);
  assert.match(policy, /https:\/\/\*\.office\.com/);
  assert.equal(policy.includes("'none'"), false);
  assert.equal(policy.toLowerCase().includes("x-frame-options"), false);
});
