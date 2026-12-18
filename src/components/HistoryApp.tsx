"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import { useLocation } from "./LocationProvider";
import { formatJaDate, isIsoDate } from "@/lib/dates";

type DayItem = { day: string; updatedAt: string; sample: boolean };

export function HistoryApp() {
  const { id: locationId, name: locationName, ready } = useLocation();
  const [days, setDays] = useState<DayItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [jump, setJump] = useState("");

  useEffect(() => {
    if (!ready) return;
    let cancel = false;
    setStatus("loading");
    void api<{ days: DayItem[] }>("/api/days")
      .then((res) => {
        if (cancel) return;
        setDays(res.days);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (cancel) return;
        setMessage(error instanceof ApiError ? error.message : "読み込めませんでした");
        setStatus("error");
      });
    return () => {
      cancel = true;
    };
  }, [locationId, ready]);

  if (status === "loading") return <p className="loading">読み込んでいます…</p>;
  if (status === "error") return <p className="error-box">{message}</p>;

  const groups = new Map<string, DayItem[]>();
  for (const day of days) {
    const key = day.day.slice(0, 7);
    const list = groups.get(key) ?? [];
    list.push(day);
    groups.set(key, list);
  }

  return (
    <div className="page history-page">
      <h1>履歴</h1>
      <p className="lead">{locationName}で記録のある日を開きます。まだ保存していない日は一覧に出ません。</p>
      <form
        className="jump"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isIsoDate(jump)) return;
          window.location.href = `/?date=${jump}`;
        }}
      >
        <label>
          日付を指定
          <input type="date" value={jump} onChange={(event) => setJump(event.target.value)} />
        </label>
        <button type="submit" className="btn" disabled={!isIsoDate(jump)}>
          開く
        </button>
      </form>
      {days.length === 0 && <p>まだ記録がありません。</p>}
      {[...groups.entries()].map(([month, items]) => (
        <section key={month}>
          <h2>{monthLabel(month)}</h2>
          <ul className="day-list">
            {items.map((item) => (
              <li key={item.day}>
                <Link href={`/?date=${item.day}`}>{formatJaDate(item.day)}</Link>
                {item.sample && <em className="tag">見本</em>}
                <span className="muted">更新 {item.updatedAt}</span>
                <Link href={`/print?date=${item.day}`}>印刷</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function monthLabel(month: string): string {
  const [year, mon] = month.split("-");
  return `${year}年${Number(mon)}月`;
}
