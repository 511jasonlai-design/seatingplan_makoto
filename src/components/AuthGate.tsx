"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";

type AuthValue = { username: string; logout: () => Promise<void> };

const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("auth missing");
  return value;
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<"loading" | "setup" | "login" | "ready">("loading");
  const [username, setUsername] = useState("");

  useEffect(() => {
    let cancel = false;
    void api<{ setupRequired: boolean; username: string | null }>("/api/auth/session")
      .then((res) => {
        if (cancel) return;
        if (res.username) {
          setUsername(res.username);
          setPhase("ready");
          return;
        }
        setPhase(res.setupRequired ? "setup" : "login");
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
    setPhase("login");
  }

  if (phase === "loading") return <p className="loading">読み込んでいます…</p>;
  if (phase === "setup" || phase === "login") {
    return (
      <AuthForm
        mode={phase}
        onDone={(name) => {
          setUsername(name);
          setPhase("ready");
        }}
      />
    );
  }

  return <AuthContext.Provider value={{ username, logout }}>{children}</AuthContext.Provider>;
}

function AuthForm({ mode, onDone }: { mode: "setup" | "login"; onDone: (username: string) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const setup = mode === "setup";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (setup && password !== confirm) {
      setMessage("確認用のパスワードが一致しません");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const res = await api<{ username: string }>(setup ? "/api/auth/setup" : "/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      onDone(res.username);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "送信できませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={(event) => void submit(event)}>
        <h1>{setup ? "初期設定" : "ログイン"}</h1>
        <p className="muted">
          {setup
            ? "最初の管理者アカウントを作ります。この画面は、アカウントがまだ無いときだけ出ます。"
            : "ユーザー名とパスワードを入力してください。"}
        </p>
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
            autoComplete={setup ? "new-password" : "current-password"}
            required
            minLength={8}
            maxLength={72}
          />
        </label>
        {setup && (
          <label>
            パスワード（確認）
            <input
              className="text"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={72}
            />
          </label>
        )}
        {message && <p className="error-box">{message}</p>}
        <button type="submit" className="btn primary" disabled={busy}>
          {setup ? "アカウントを作る" : "ログイン"}
        </button>
      </form>
    </div>
  );
}
