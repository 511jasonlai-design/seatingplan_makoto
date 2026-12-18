import type { Query } from "./db";

export const LOGIN_USER_LIMIT = 8;
export const LOGIN_IP_LIMIT = 20;

export function loginIsLimited(userCount: number, ipCount: number): boolean {
  return userCount >= LOGIN_USER_LIMIT || ipCount >= LOGIN_IP_LIMIT;
}

export async function pruneAndCount(
  query: Query,
  usernameKey: string,
  ip: string,
): Promise<{ user: number; ip: number }> {
  await query(`delete from login_failures where attempted_at < now() - interval '15 minutes'`);
  const rows = await query<{ user_n: number; ip_n: number }>(
    `select
       (select count(*)::int from login_failures where username_key = $1) as user_n,
       (select count(*)::int from login_failures where ip = $2) as ip_n`,
    [usernameKey, ip],
  );
  return { user: Number(rows[0]?.user_n ?? 0), ip: Number(rows[0]?.ip_n ?? 0) };
}

export async function insertLoginFailure(query: Query, usernameKey: string, ip: string): Promise<void> {
  await query(`insert into login_failures (username_key, ip) values ($1, $2)`, [usernameKey, ip]);
}