import bcrypt from "bcryptjs";

const USERNAME = /^[\p{L}\p{N}_.-]{1,32}$/u;

export function checkUsername(value: string): string | null {
  const username = value.trim();
  if (!username) return "ユーザー名を入力してください";
  if (!USERNAME.test(username)) return "ユーザー名は32文字までです。使えるのは文字、数字、_、-、. です";
  return null;
}

export function checkPassword(value: string): string | null {
  if (!value) return "パスワードを入力してください";
  if (value.length < 8) return "パスワードは8文字以上にしてください";
  if (value.length > 72) return "パスワードは72文字までです";
  return null;
}

export function usernameKey(username: string): string {
  return username.trim().toLocaleLowerCase("en");
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

let dummyHash = "";

export async function dummyPasswordCheck(password: string): Promise<void> {
  if (!dummyHash) dummyHash = await bcrypt.hash("dummy-password-not-used", 12);
  await bcrypt.compare(password, dummyHash);
}
