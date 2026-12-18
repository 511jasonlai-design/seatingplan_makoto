import { createHash, randomBytes } from "node:crypto";
import { sql, withTransaction, type Query } from "./db";
import { insertLoginFailure, loginIsLimited, pruneAndCount } from "./login-limit";
import { newId } from "./people";
import {
  checkPassword,
  checkUsername,
  dummyPasswordCheck,
  hashPassword,
  usernameKey,
  verifyPassword,
} from "./passwords";
import { ValidationError } from "./validate";

const COOKIE = "zaseki_session";
const SESSION_SECONDS = 14 * 24 * 60 * 60;
const MAX_ACCOUNTS = 50;

export type Role = "admin" | "user";
export type Account = { id: string; username: string; role: Role };

export function sessionView(account: Account | null): { username: string | null; role?: Role } {
  if (!account) return { username: null };
  return { username: account.username, role: account.role };
}

export function isAdmin(account: Account): boolean {
  return account.role === "admin";
}

function asRole(value: string): Role {
  return value === "admin" ? "admin" : "user";
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function readCookie(request: Request, name = COOKIE): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1);
  }
  return null;
}

export function requestIsSecure(request: Request): boolean {
  if (process.env.NODE_ENV === "production") return true;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return proto === "https" || request.url.startsWith("https:");
}

function cookieFlags(secure: boolean, maxAge: number): string {
  // Teams loads the app in a cross-site iframe, so the https cookie must be
  // SameSite=None and Secure. Local http cannot set that pair, and uses Lax.
  const parts = ["HttpOnly", "Path=/", secure ? "SameSite=None" : "SameSite=Lax", `Max-Age=${maxAge}`];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function sessionCookie(token: string, secure: boolean): string {
  return `${COOKIE}=${token}; ${cookieFlags(secure, SESSION_SECONDS)}`;
}

export function clearSessionCookie(secure: boolean): string {
  return `${COOKIE}=; ${cookieFlags(secure, 0)}`;
}

export function clientAddress(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const raw = forwarded || request.headers.get("x-real-ip")?.trim() || "local";
  return raw.slice(0, 80);
}

export async function accountFromRequest(request: Request): Promise<Account | null> {
  const token = readCookie(request);
  if (!token || token.length < 20) return null;
  const rows = await sql<{ id: string; username: string; role: string; expires_at: string }>(
    `select a.id, a.username, a.role, s.expires_at
     from sessions s
     join accounts a on a.id = s.account_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  const account = rows[0];
  if (!account) return null;
  const expires = new Date(account.expires_at).getTime();
  if (Number.isFinite(expires) && expires - Date.now() < 7 * 24 * 60 * 60 * 1000) {
    await sql(`update sessions set expires_at = now() + interval '14 days' where token_hash = $1`, [hashToken(token)]);
  }
  return { id: account.id, username: account.username, role: asRole(account.role) };
}

export async function loginBlocked(usernameKey: string, ip: string): Promise<boolean> {
  const counts = await pruneAndCount(sql, usernameKey, ip);
  return loginIsLimited(counts.user, counts.ip);
}

export async function recordLoginFailure(usernameKey: string, ip: string): Promise<void> {
  await insertLoginFailure(sql, usernameKey.slice(0, 40), ip.slice(0, 80));
}

export async function createAccount(usernameInput: string, password: string): Promise<Account> {
  const usernameError = checkUsername(usernameInput);
  if (usernameError) throw new ValidationError(usernameError);
  const passwordError = checkPassword(password);
  if (passwordError) throw new ValidationError(passwordError);
  const username = usernameInput.trim();
  if (usernameKey(username) === usernameKey(password)) {
    throw new ValidationError("パスワードはユーザー名と別にしてください");
  }
  const totals = await sql<{ n: number }>(`select count(*)::int as n from accounts`);
  if (Number(totals[0]?.n ?? 0) >= MAX_ACCOUNTS) throw new ValidationError("アカウントは50までです");
  const id = newId("acct");
  const hash = await hashPassword(password);
  try {
    await sql(
      `insert into accounts (id, username, username_key, password_hash, role) values ($1, $2, $3, $4, 'user')`,
      [id, username, usernameKey(username), hash],
    );
  } catch (error) {
    if (isUnique(error)) throw new ValidationError("そのユーザー名は使われています");
    throw error;
  }
  return { id, username, role: "user" };
}

export async function createFirstAccount(usernameInput: string, password: string): Promise<Account | null> {
  const usernameError = checkUsername(usernameInput);
  if (usernameError) throw new ValidationError(usernameError);
  const passwordError = checkPassword(password);
  if (passwordError) throw new ValidationError(passwordError);
  const username = usernameInput.trim();
  if (usernameKey(username) === usernameKey(password)) {
    throw new ValidationError("パスワードはユーザー名と別にしてください");
  }
  const hash = await hashPassword(password);
  const id = newId("acct");
  return withTransaction((query) => insertFirstAdmin(query, { id, username, passwordHash: hash }));
}

export async function insertFirstAdmin(
  query: Query,
  row: { id: string; username: string; passwordHash: string },
): Promise<Account | null> {
  await query(`select pg_advisory_xact_lock(7272742)`);
  const totals = await query<{ n: number }>(`select count(*)::int as n from accounts`);
  if (Number(totals[0]?.n ?? 0) > 0) return null;
  await query(
    `insert into accounts (id, username, username_key, password_hash, role) values ($1, $2, $3, $4, 'admin')`,
    [row.id, row.username, usernameKey(row.username), row.passwordHash],
  );
  return { id: row.id, username: row.username, role: "admin" };
}

export async function resetAdminAccount(usernameInput: string, password: string): Promise<Account> {
  const usernameError = checkUsername(usernameInput);
  if (usernameError) throw new ValidationError(usernameError);
  const passwordError = checkPassword(password);
  if (passwordError) throw new ValidationError(passwordError);
  const username = usernameInput.trim();
  if (usernameKey(username) === usernameKey(password)) {
    throw new ValidationError("パスワードはユーザー名と別にしてください");
  }
  const hash = await hashPassword(password);
  const id = newId("acct");
  return withTransaction((query) => replaceWithAdmin(query, { id, username, passwordHash: hash }));
}

export async function replaceWithAdmin(
  query: Query,
  row: { id: string; username: string; passwordHash: string },
): Promise<Account> {
  await query(`select pg_advisory_xact_lock(7272742)`);
  await query(`delete from sessions`);
  await query(`delete from login_failures`);
  await query(`delete from accounts`);
  await query(
    `insert into accounts (id, username, username_key, password_hash, role) values ($1, $2, $3, $4, 'admin')`,
    [row.id, row.username, usernameKey(row.username), row.passwordHash],
  );
  return { id: row.id, username: row.username, role: "admin" };
}

export async function loginAccount(usernameInput: string, password: string): Promise<Account | null> {
  const username = usernameInput.trim();
  if (!username || !password) {
    await dummyPasswordCheck(password || "unused");
    return null;
  }
  const rows = await sql<{ id: string; username: string; role: string; password_hash: string }>(
    `select id, username, role, password_hash from accounts where username_key = $1`,
    [usernameKey(username)],
  );
  const account = rows[0];
  const ok = account ? await verifyPassword(password, account.password_hash) : false;
  if (!account) await dummyPasswordCheck(password);
  if (!account || !ok) return null;
  return { id: account.id, username: account.username, role: asRole(account.role) };
}

export async function openSession(accountId: string): Promise<string> {
  const token = newSessionToken();
  await sql(
    `insert into sessions (token_hash, account_id, expires_at) values ($1, $2, now() + interval '14 days')`,
    [hashToken(token), accountId],
  );
  return token;
}

export async function closeSession(request: Request): Promise<void> {
  const token = readCookie(request);
  if (!token) return;
  await sql(`delete from sessions where token_hash = $1`, [hashToken(token)]);
}

export async function changePassword(accountId: string, currentPassword: string, nextPassword: string): Promise<void> {
  const passwordError = checkPassword(nextPassword);
  if (passwordError) throw new ValidationError(passwordError);
  const rows = await sql<{ username: string; password_hash: string }>(
    `select username, password_hash from accounts where id = $1`,
    [accountId],
  );
  const account = rows[0];
  if (!account || !(await verifyPassword(currentPassword, account.password_hash))) {
    throw new ValidationError("今のパスワードが違います");
  }
  if (usernameKey(account.username) === usernameKey(nextPassword)) {
    throw new ValidationError("パスワードはユーザー名と別にしてください");
  }
  const hash = await hashPassword(nextPassword);
  await sql(`update accounts set password_hash = $1 where id = $2`, [hash, accountId]);
  await sql(`delete from sessions where account_id = $1`, [accountId]);
}

export async function listAccounts(): Promise<Account[]> {
  const rows = await sql<{ id: string; username: string; role: string }>(
    `select id, username, role from accounts order by created_at, username`,
  );
  return rows.map((row) => ({ id: row.id, username: row.username, role: asRole(row.role) }));
}

export async function deleteAccount(id: string, currentId: string): Promise<void> {
  if (id === currentId) throw new ValidationError("自分のアカウントはここから削除できません");
  await withTransaction(async (query) => {
    await query(`select pg_advisory_xact_lock(7272743)`);
    const rows = await query<{ role: string }>(`select role from accounts where id = $1`, [id]);
    const target = rows[0];
    if (!target) throw new ValidationError("そのアカウントはありません");
    if (target.role === "admin") {
      const counts = await query<{ n: number }>(`select count(*)::int as n from accounts where role = 'admin'`);
      if (Number(counts[0]?.n ?? 0) <= 1) throw new ValidationError("最後の管理者は削除できません");
    }
    await query(`delete from accounts where id = $1`, [id]);
  });
}

export async function resetPassword(targetId: string, nextPassword: string): Promise<void> {
  const passwordError = checkPassword(nextPassword);
  if (passwordError) throw new ValidationError(passwordError);
  const rows = await sql<{ username: string }>(`select username from accounts where id = $1`, [targetId]);
  const account = rows[0];
  if (!account) throw new ValidationError("そのアカウントはありません");
  if (usernameKey(account.username) === usernameKey(nextPassword)) {
    throw new ValidationError("パスワードはユーザー名と別にしてください");
  }
  const hash = await hashPassword(nextPassword);
  await sql(`update accounts set password_hash = $1 where id = $2`, [hash, targetId]);
  await sql(`delete from sessions where account_id = $1`, [targetId]);
}

function isUnique(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
