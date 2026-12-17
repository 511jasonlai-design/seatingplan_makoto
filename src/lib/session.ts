import { createHash, randomBytes } from "node:crypto";
import { sql, withTransaction } from "./db";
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

export type Account = { id: string; username: string };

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

export async function accountCount(): Promise<number> {
  const rows = await sql<{ n: number }>(`select count(*)::int as n from accounts`);
  return Number(rows[0]?.n ?? 0);
}

export async function accountFromRequest(request: Request): Promise<Account | null> {
  const token = readCookie(request);
  if (!token || token.length < 20) return null;
  const rows = await sql<{ id: string; username: string; expires_at: string }>(
    `select a.id, a.username, s.expires_at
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
  return { id: account.id, username: account.username };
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
      `insert into accounts (id, username, username_key, password_hash) values ($1, $2, $3, $4)`,
      [id, username, usernameKey(username), hash],
    );
  } catch (error) {
    if (isUnique(error)) throw new ValidationError("そのユーザー名は使われています");
    throw error;
  }
  return { id, username };
}

export async function createFirstAccount(usernameInput: string, password: string): Promise<Account> {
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
  return withTransaction(async (query) => {
    await query(`select pg_advisory_xact_lock(7272742)`);
    const totals = await query<{ n: number }>(`select count(*)::int as n from accounts`);
    if (Number(totals[0]?.n ?? 0) > 0) throw new ValidationError("初期設定は済んでいます");
    await query(`insert into accounts (id, username, username_key, password_hash) values ($1, $2, $3, $4)`, [
      id,
      username,
      usernameKey(username),
      hash,
    ]);
    return { id, username };
  });
}

export async function loginAccount(usernameInput: string, password: string): Promise<Account | null> {
  const username = usernameInput.trim();
  if (!username || !password) return null;
  const rows = await sql<{ id: string; username: string; password_hash: string }>(
    `select id, username, password_hash from accounts where username_key = $1`,
    [usernameKey(username)],
  );
  const account = rows[0];
  const ok = account ? await verifyPassword(password, account.password_hash) : false;
  if (!account) await dummyPasswordCheck(password);
  if (!account || !ok) return null;
  return { id: account.id, username: account.username };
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
  return sql<Account>(`select id, username from accounts order by created_at, username`);
}

export async function deleteAccount(id: string, currentId: string): Promise<void> {
  if (id === currentId) throw new ValidationError("自分のアカウントはここから削除できません");
  const rows = await sql(`delete from accounts where id = $1 returning id`, [id]);
  if (rows.length === 0) throw new ValidationError("そのアカウントはありません");
}

function isUnique(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
