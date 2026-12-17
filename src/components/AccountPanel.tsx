"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { useAuth } from "./AuthGate";

type Account = { id: string; username: string; role: "admin" | "user" };

export function AccountPanel() {
  const { username, role } = useAuth();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [message, setMessage] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newConfirm, setNewConfirm] = useState("");
  const [resets, setResets] = useState<Record<string, string>>({});

  async function reload() {
    const res = await api<{ accounts: Account[] }>("/api/auth/accounts");
    setAccounts(res.accounts);
  }

  useEffect(() => {
    if (role !== "admin") return;
    void reload().catch((error: unknown) => {
      setMessage(error instanceof ApiError ? error.message : "アカウントを読み込めませんでした");
    });
  }, [role]);

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (nextPassword !== confirmPassword) {
      setMessage("確認用のパスワードが一致しません");
      return;
    }
    try {
      await api("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, nextPassword }),
      });
      setCurrentPassword("");
      setNextPassword("");
      setConfirmPassword("");
      setMessage("パスワードを変更しました");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "変更できませんでした");
    }
  }

  async function addAccount(event: React.FormEvent) {
    event.preventDefault();
    if (newPassword !== newConfirm) {
      setMessage("確認用のパスワードが一致しません");
      return;
    }
    try {
      await api("/api/auth/accounts", {
        method: "POST",
        body: JSON.stringify({ username: newName, password: newPassword }),
      });
      setNewName("");
      setNewPassword("");
      setNewConfirm("");
      await reload();
      setMessage("アカウントを追加しました");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "追加できませんでした");
    }
  }

  async function remove(account: Account) {
    if (!window.confirm(`${account.username} を削除しますか？`)) return;
    try {
      await api(`/api/auth/accounts/${account.id}`, { method: "DELETE" });
      await reload();
      setMessage("アカウントを削除しました");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "削除できませんでした");
    }
  }

  async function reset(account: Account) {
    const password = resets[account.id] ?? "";
    try {
      await api(`/api/auth/accounts/${account.id}/password`, {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setResets((current) => ({ ...current, [account.id]: "" }));
      setMessage("パスワードを再設定しました");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "再設定できませんでした");
    }
  }

  return (
    <section className="panel">
      <h2>アカウント</h2>
      <p className="muted">
        ログイン中: {username}（{role === "admin" ? "管理者" : "一般"}）
      </p>
      {message && <p className="notice">{message}</p>}
      <form className="stack" onSubmit={(event) => void changePassword(event)}>
        <h3>パスワードを変更</h3>
        <input
          className="text"
          type="password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          autoComplete="current-password"
          placeholder="今のパスワード"
          aria-label="今のパスワード"
          required
        />
        <input
          className="text"
          type="password"
          value={nextPassword}
          onChange={(event) => setNextPassword(event.target.value)}
          autoComplete="new-password"
          placeholder="新しいパスワード"
          aria-label="新しいパスワード"
          required
          minLength={8}
          maxLength={72}
        />
        <input
          className="text"
          type="password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          autoComplete="new-password"
          placeholder="新しいパスワード（確認）"
          aria-label="新しいパスワードの確認"
          required
          minLength={8}
          maxLength={72}
        />
        <button type="submit" className="btn">
          パスワードを変更
        </button>
      </form>
      {role === "admin" && (
        <>
          <ul className="account-list">
            {accounts.map((account) => (
              <li key={account.id}>
                <span>
                  {account.username}（{account.role === "admin" ? "管理者" : "一般"}）
                </span>
                {account.username !== username && (
                  <span className="account-actions">
                    <input
                      className="text"
                      type="password"
                      value={resets[account.id] ?? ""}
                      onChange={(event) => setResets((current) => ({ ...current, [account.id]: event.target.value }))}
                      autoComplete="new-password"
                      placeholder="新しいパスワード"
                      aria-label={`${account.username} の新しいパスワード`}
                      minLength={8}
                      maxLength={72}
                    />
                    <button type="button" className="btn small" onClick={() => void reset(account)}>
                      再設定
                    </button>
                    <button type="button" className="btn small" onClick={() => void remove(account)}>
                      削除
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          <form className="stack" onSubmit={(event) => void addAccount(event)}>
            <h3>アカウントを追加</h3>
            <input
              className="text"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              autoComplete="off"
              placeholder="ユーザー名"
              aria-label="追加するユーザー名"
              required
              maxLength={32}
            />
            <input
              className="text"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              placeholder="パスワード"
              aria-label="追加するパスワード"
              required
              minLength={8}
              maxLength={72}
            />
            <input
              className="text"
              type="password"
              value={newConfirm}
              onChange={(event) => setNewConfirm(event.target.value)}
              autoComplete="new-password"
              placeholder="パスワード（確認）"
              aria-label="追加するパスワードの確認"
              required
              minLength={8}
              maxLength={72}
            />
            <button type="submit" className="btn">
              追加する
            </button>
          </form>
        </>
      )}
    </section>
  );
}
