"use client";

import { personLabel } from "@/lib/people";
import type { PersonRef } from "@/lib/types";

export function SpanEditor({
  person,
  times,
  count,
  start,
  end,
  target,
  split,
  options,
  preview,
  warning,
  onStart,
  onEnd,
  onTarget,
  onSplit,
  onSave,
  onDelete,
  onClose,
}: {
  person: PersonRef;
  times: string[];
  count: number;
  start: number;
  end: number;
  target: string;
  split: number;
  options: { id: string; label: string }[];
  preview: { label: string; text: string }[];
  warning: string;
  onStart: (value: number) => void;
  onEnd: (value: number) => void;
  onTarget: (value: string) => void;
  onSplit: (value: number) => void;
  onSave: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const starts = Array.from({ length: count }, (_, i) => i).filter((i) => i < end);
  const ends = Array.from({ length: count }, (_, i) => i + 1).filter((i) => i > start);
  const splits = Array.from({ length: Math.max(end - start, 0) }, (_, i) => start + i);
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="span-title">
      <form
        className="modal-card"
        onSubmit={(event) => {
          event.preventDefault();
          if (!warning) onSave();
        }}
      >
        <h2 id="span-title">{personLabel(person)}</h2>
        <p className="muted">この時間の中で、15分単位の開始・終了と、途中からの移動を選べます。</p>
        <div className="span-times">
          <label className="span-field">
            開始
            <select className="text" value={start} onChange={(event) => onStart(Number(event.target.value))}>
              {starts.map((value) => (
                <option key={value} value={value}>
                  {times[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="span-field">
            終了
            <select className="text" value={end} onChange={(event) => onEnd(Number(event.target.value))}>
              {ends.map((value) => (
                <option key={value} value={value}>
                  {times[value]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="span-field">
          移動先
          <select className="text" value={target} onChange={(event) => onTarget(event.target.value)}>
            <option value="">移動しない</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="span-field">
          移動時刻
          <select className="text" value={split} disabled={!target} onChange={(event) => onSplit(Number(event.target.value))}>
            {splits.map((value) => (
              <option key={value} value={value}>
                {times[value]}
                {value === start ? "（全時間）" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="span-preview">
          <strong>結果</strong>
          {preview.map((row) => (
            <p key={`${row.label}-${row.text}`}>
              {row.label} {row.text}
            </p>
          ))}
        </div>
        {warning ? <p className="span-error">{warning}</p> : null}
        <div className="modal-actions">
          <button type="button" className="btn danger" onClick={onDelete}>
            予定を削除
          </button>
          <button type="button" className="btn" onClick={onClose}>
            キャンセル
          </button>
          <button type="submit" className="btn primary" disabled={!!warning}>
            保存
          </button>
        </div>
      </form>
    </div>
  );
}
