"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/client";
import type { SheetPayload, SheetPreview } from "@/lib/sheet-types";
import { useLocation } from "./LocationProvider";

type PreviewResponse = { preview: SheetPreview; payload: SheetPayload };

export function SheetImport({ onImported }: { onImported: () => void }) {
  const { id: locationId, name: locationName } = useLocation();
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SheetPreview | null>(null);
  const [payload, setPayload] = useState<SheetPayload | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPreview(null);
    setPayload(null);
    setMessage("");
    setFile(null);
  }, [locationId]);

  async function loadPreview(body: FormData | string) {
    setBusy(true);
    setMessage("");
    setPreview(null);
    setPayload(null);
    try {
      const result = await api<PreviewResponse>("/api/roster/sheet", {
        method: "POST",
        body: typeof body === "string" ? JSON.stringify({ url: body }) : body,
      });
      setPreview(result.preview);
      setPayload(result.payload);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "読み取れませんでした");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!payload) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ users: number; staff: number; weekdays: number }>("/api/roster/sheet/apply", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setPreview(null);
      setPayload(null);
      setUrl("");
      setFile(null);
      setMessage(`取り込みました。利用者 ${result.users}人、職員 ${result.staff}人、曜日 ${result.weekdays}つ。`);
      onImported();
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "取り込みできませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>表計算から取り込む</h2>
      <p className="muted">
        {locationName}の名簿と曜日別の出勤を、GoogleスプレッドシートまたはExcelから入れます。リンクは「リンクを知っている全員」が閲覧できるものにしてください。取り込むと、この拠点の利用者と、表にある曜日の出勤予定を置き換えます。すでに記録した日の座席は変わりません。
      </p>
      <label className="stack">
        <span>GoogleスプレッドシートのURL</span>
        <input
          className="text wide"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://docs.google.com/spreadsheets/d/..."
          aria-label="GoogleスプレッドシートのURL"
        />
      </label>
      <div className="toolbar-actions">
        <button type="button" className="btn primary" disabled={busy || !url.trim()} onClick={() => void loadPreview(url.trim())}>
          URLをプレビュー
        </button>
      </div>
      <div className="stack">
        <span>または Excel（.xlsx）</span>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          ファイルを選ぶ
        </button>
        <input
          ref={fileRef}
          className="sr"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          aria-label="Excelファイル"
          onChange={(event) => {
            const next = event.target.files?.[0] ?? null;
            setFile(next);
            if (!next) return;
            const body = new FormData();
            body.set("file", next);
            void loadPreview(body);
          }}
        />
      </div>
      {file && <p className="muted">{file.name}</p>}
      {message && <p className="notice">{message}</p>}
      {preview && (
        <div>
          <p>
            利用者 {preview.users}人 / 職員 {preview.staff}人
          </p>
          <div className="schedule-wrap">
            <table className="schedule-table">
              <thead>
                <tr>
                  <th>曜日</th>
                  <th>時間</th>
                  <th>人数</th>
                  <th>名簿にない番号</th>
                </tr>
              </thead>
              <tbody>
                {preview.slots.length === 0 && (
                  <tr>
                    <td colSpan={4}>時間ごとの出勤は見つかりませんでした。</td>
                  </tr>
                )}
                {preview.slots.map((slot) => (
                  <tr key={`${slot.weekday}-${slot.slotId}`}>
                    <td>{slot.weekdayLabel}</td>
                    <td>{slot.label}</td>
                    <td>{slot.count}</td>
                    <td>{slot.unmatched}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.warnings.length > 0 && (
            <ul className="warn-list">
              {preview.warnings.map((warning, index) => (
                <li key={`${index}-${warning}`}>{warning}</li>
              ))}
            </ul>
          )}
          <button type="button" className="btn primary" disabled={busy} onClick={() => void apply()}>
            この内容で取り込む
          </button>
        </div>
      )}
    </section>
  );
}
