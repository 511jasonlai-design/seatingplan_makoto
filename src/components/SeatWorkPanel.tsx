"use client";

import { useMemo, useState } from "react";
import {
  addSeatRange,
  canApplySeatWork,
  formatSeatList,
  layoutSeatNumbers,
  summarizeSeatWorks,
  toggleSeat,
  WORK_CHOICE_UNSET,
  workMark,
  type SeatWorkMap,
} from "@/lib/seat-work";
import type { TableConfig, WorkTemplate } from "@/lib/types";

type DisplayMode = "bands" | "compact";

type Props = {
  tables: TableConfig[];
  works: WorkTemplate[];
  seatWorks: SeatWorkMap;
  selected: number[];
  workChoice: string;
  pickerOpen: boolean;
  pickMode: boolean;
  displayMode: DisplayMode;
  canUndoWork: boolean;
  onSelected: (seats: number[]) => void;
  onWorkChoice: (value: string) => void;
  onPickerOpen: (open: boolean) => void;
  onPickMode: (on: boolean) => void;
  onDisplayMode: (mode: DisplayMode) => void;
  onApply: () => void;
  onUndoWork: () => void;
};

export function SeatWorkPanel({
  tables,
  works,
  seatWorks,
  selected,
  workChoice,
  pickerOpen,
  pickMode,
  displayMode,
  canUndoWork,
  onSelected,
  onWorkChoice,
  onPickerOpen,
  onPickMode,
  onDisplayMode,
  onApply,
  onUndoWork,
}: Props) {
  const seats = useMemo(() => layoutSeatNumbers(tables), [tables]);
  const allowed = useMemo(() => new Set(seats), [seats]);
  const [start, setStart] = useState(seats[0] ?? 1);
  const [end, setEnd] = useState(seats[0] ?? 1);
  const summary = summarizeSeatWorks(tables, seatWorks, works);

  return (
    <section className="seat-work-panel" aria-label="座席の作業">
      <div className="seat-work-head">
        <h2>座席の作業</h2>
        <button type="button" className="btn small" onClick={onUndoWork} disabled={!canUndoWork}>
          元に戻す
        </button>
      </div>
      <div className="seat-work-controls">
        <div className="seat-pick">
          <button
            type="button"
            className="btn"
            aria-expanded={pickerOpen}
            onClick={() => onPickerOpen(!pickerOpen)}
          >
            座席番号 {selected.length}席
          </button>
          {pickerOpen && (
            <div className="seat-pick-menu">
              <div className="seat-range">
                <label>
                  開始
                  <select value={start} onChange={(event) => setStart(Number(event.target.value))} aria-label="開始番号">
                    {seats.map((seat) => (
                      <option key={seat} value={seat}>
                        {seat}番
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  終了
                  <select value={end} onChange={(event) => setEnd(Number(event.target.value))} aria-label="終了番号">
                    {seats.map((seat) => (
                      <option key={seat} value={seat}>
                        {seat}番
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="btn small" onClick={() => onSelected(addSeatRange(selected, start, end, allowed))}>
                  範囲を追加
                </button>
              </div>
              <div className="seat-pick-grid">
                {seats.map((seat) => (
                  <button
                    key={seat}
                    type="button"
                    className={selected.includes(seat) ? "seat-pick-no active" : "seat-pick-no"}
                    onClick={() => onSelected(toggleSeat(selected, seat, allowed))}
                  >
                    {seat}
                  </button>
                ))}
              </div>
              {selected.length > 0 && (
                <div className="seat-picked-list">
                  {selected.map((seat) => (
                    <button
                      key={seat}
                      type="button"
                      className="seat-picked-chip"
                      onClick={() => onSelected(selected.filter((item) => item !== seat))}
                    >
                      {seat}番 ×
                    </button>
                  ))}
                </div>
              )}
              <div className="seat-pick-tools">
                <span>選択 {selected.length}席</span>
                <button type="button" className="btn small" onClick={() => onSelected([])} disabled={selected.length === 0}>
                  すべて解除
                </button>
                <button type="button" className="btn small primary" onClick={() => onPickerOpen(false)}>
                  選択完了
                </button>
              </div>
            </div>
          )}
        </div>
        <label className="seat-work-select">
          作業
          <select value={workChoice} onChange={(event) => onWorkChoice(event.target.value)} aria-label="作業">
            <option value="">作業を選ぶ</option>
            {works.map((work) => (
              <option key={work.id} value={work.id}>
                {workMark(works, work.id)?.symbol} {work.name}
              </option>
            ))}
            <option value={WORK_CHOICE_UNSET}>未設定</option>
          </select>
        </label>
        <button type="button" className="btn primary" onClick={onApply} disabled={!canApplySeatWork(selected, workChoice)}>
          座席表に反映
        </button>
        <button
          type="button"
          className={pickMode ? "btn primary" : "btn"}
          aria-pressed={pickMode}
          onClick={() => onPickMode(!pickMode)}
        >
          座席表から選ぶ
        </button>
      </div>
      {selected.length > 0 && <p className="muted seat-work-selected">選択中: {formatSeatList(selected)}</p>}
      <p className="muted">座席表からも選択できます。作業は座席番号に付き、人を移しても席の作業は残ります。</p>
      <div className="seat-work-display" role="group" aria-label="作業の表示">
        <span>作業の表示</span>
        <button
          type="button"
          className={displayMode === "bands" ? "btn small primary" : "btn small"}
          onClick={() => onDisplayMode("bands")}
        >
          作業ごとに帯を表示
        </button>
        <button
          type="button"
          className={displayMode === "compact" ? "btn small primary" : "btn small"}
          onClick={() => onDisplayMode("compact")}
        >
          コンパクト
        </button>
      </div>
      <div className="seat-work-summary">
        <h3>作業別の座席</h3>
        <p>
          {summary.assigned} / {summary.total}席 設定済み
        </p>
        <ul>
          {summary.rows.map((row) => {
            const mark = workMark(works, row.workId);
            return (
              <li key={row.workId}>
                <span className="work-tag" style={mark ? { color: mark.ink } : undefined}>
                  {mark?.symbol} {row.name}
                </span>
                <span>{row.label}</span>
                <span>{row.count}席</span>
              </li>
            );
          })}
          <li>
            <span className="work-tag unset">— 未設定</span>
            <span>{summary.unset.label || "なし"}</span>
            <span>{summary.unset.count}席</span>
          </li>
        </ul>
      </div>
    </section>
  );
}
