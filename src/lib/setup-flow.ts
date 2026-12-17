export const SETUP_CONFIRM_MISMATCH = "パスワードが一致しません";
export const SETUP_CODE_MISMATCH = "初期設定コードが違います";
export const SETUP_ALREADY_DONE = "初期設定は済んでいます。ユーザー名とパスワードでログインしてください";
export const LOGIN_LOCKED = "試行が多すぎます。しばらくしてからもう一度お試しください";
export const LOGIN_FAILED = "ユーザー名またはパスワードが違います";
export const OWNER_RESET_FORBIDDEN = "この操作はアプリの所有者だけができます";

export type SetupOutcome = "locked" | "confirm" | "session" | "created" | "already" | "bad-code" | "bad-login";

export function decideSetup(input: {
  blocked: boolean;
  setupAttempt: boolean;
  confirmMatches: boolean;
  loggedIn: boolean;
  tokenOk: boolean;
  created: boolean;
}): SetupOutcome {
  if (input.blocked) return "locked";
  if (input.setupAttempt && !input.confirmMatches) return "confirm";
  if (input.loggedIn) return "session";
  if (input.setupAttempt && input.tokenOk) {
    return input.created ? "created" : "already";
  }
  if (input.setupAttempt) return "bad-code";
  return "bad-login";
}
