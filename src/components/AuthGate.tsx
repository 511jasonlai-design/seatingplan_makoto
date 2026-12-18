"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { SETUP_CONFIRM_MISMATCH } from "@/lib/setup-flow";

type Role = "admin" | "user";
type AuthValue = { username: string; role: Role; logout: () => Promise<void> };

const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("auth missing");
  return value;
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<"loading" | "login" | "ready">("loading");
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<Role>("user");

  useEffect(() => {
    let cancel = false;
    void api<{ username: string | null; role?: Role }>("/api/auth/session")
      .then((res) => {
        if (cancel) return;
        if (res.username) {
          setUsername(res.username);
          setRole(res.role === "admin" ? "admin" : "user");
          setPhase("ready");
          return;
        }
        setPhase("login");
      })
      .catch(() => {
        if (!cancel) setPhase("login");
      });
    return () => {
      cancel = true;
    };
  }, []);

  async function logout() {
    await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
    setUsername("");
    setRole("user");
    setPhase("login");
  }

  if (phase === "loading") return <p className="loading">読み込んでいます…</p>;
  if (phase === "login") {
    return (
      <LoginScreen
        onDone={(name, nextRole) => {
          setUsername(name);
          setRole(nextRole);
          setPhase("ready");
        }}
      />
    );
  }

  return <AuthContext.Provider value={{ username, role, logout }}>{children}</AuthContext.Provider>;
}

function LoginScreen({ onDone }: { onDone: (username: string, role: Role) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (setupCode.trim() && password !== confirm) {
      setMessage(SETUP_CONFIRM_MISMATCH);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const res = await api<{ username: string; role?: Role }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password, confirm, setupCode }),
      });
      onDone(res.username, res.role === "admin" ? "admin" : "user");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "送信できませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-stack">
      <form className="auth-card" onSubmit={(event) => void submit(event)}>
        <h1>ログイン</h1>
        <p className="muted">ユーザー名とパスワードを入力してください。</p>
        <label>
          ユーザー名
          <input
            className="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            required
            maxLength={32}
          />
        </label>
        <label>
          パスワード
          <input
            className="text"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
            minLength={8}
            maxLength={72}
          />
        </label>
        <details>
          <summary>初めて使う</summary>
          <label>
            初期設定コード
            <input
              className="text"
              type="password"
              value={setupCode}
              onChange={(event) => setSetupCode(event.target.value)}
              autoComplete="off"
              aria-label="初期設定コード"
            />
          </label>
          <label>
            パスワード（確認）
            <input
              className="text"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              aria-label="パスワードの確認"
              maxLength={72}
            />
          </label>
          <p className="muted">初期設定コードは、アプリの秘密情報の画面にあります。確認の欄には、上と同じパスワードを入れてください。2回目からはユーザー名とパスワードだけでログインします。</p>
        </details>
        {message && <p className="error-box">{message}</p>}
        <button type="submit" className="btn primary" disabled={busy}>
          ログイン
        </button>
      </form>
      <OwnerReset onDone={onDone} />
      </div>
    </div>
  );
}

function OwnerReset({ onDone }: { onDone: (username: string, role: Role) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      setMessage(SETUP_CONFIRM_MISMATCH);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const res = await api<{ username: string; role?: Role }>("/api/auth/owner-reset", {
        method: "POST",
        body: JSON.stringify({ username, password, confirm }),
      });
      onDone(res.username, res.role === "admin" ? "admin" : "user");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "送信できませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="auth-card" onSubmit={(event) => void submit(event)}>
      <details>
        <summary>管理者リセット</summary>
        <p className="muted">
          Grokにサインインしているアプリの所有者だけが、管理者のユーザー名とパスワードを設定し直せます。座席の記録はそのまま残ります。
        </p>
        <label>
          ユーザー名
          <input
            className="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            aria-label="管理者のユーザー名"
            required
            maxLength={32}
          />
        </label>
        <label>
          パスワード
          <input
            className="text"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            aria-label="管理者のパスワード"
            required
            minLength={8}
            maxLength={72}
          />
        </label>
        <label>
          パスワード（確認）
          <input
            className="text"
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="new-password"
            aria-label="管理者のパスワードの確認"
            maxLength={72}
          />
        </label>
        {message && <p className="error-box">{message}</p>}
        <button type="submit" className="btn primary" disabled={busy}>
          管理者を設定し直す
        </button>
      </details>
    </form>
  );
}
