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
  assignMode: boolean;
  displayMode: DisplayMode;
  canUndoWork: boolean;
  onSelected: (seats: number[]) => void;
  onWorkChoice: (value: string) => void;
  onPickerOpen: (open: boolean) => void;
  onAssignMode: (on: boolean) => void;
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
  assignMode,
  displayMode,
  canUndoWork,
  onSelected,
  onWorkChoice,
  onPickerOpen,
  onAssignMode,
  onDisplayMode,
  onApply,
  onUndoWork,
}: Props) {
  const seats = useMemo(() => layoutSeatNumbers(tables), [tables]);
  const allowed = useMemo(() => new Set(seats), [seats]);
  const [start, setStart] = useState(seats[0] ?? 1);
  const [end, setEnd] = useState(seats[0] ?? 1);
  const summary = summarizeSeatWorks(tables, seatWorks, works);
  const canApply = canApplySeatWork(selected, workChoice);

  return (
    <section className={assignMode ? "seat-work-panel assigning" : "seat-work-panel"} aria-label="座席の作業">
      <div className="seat-work-bar">
        <button
          type="button"
          className="seat-work-toggle"
          aria-expanded={assignMode}
          onClick={() => onAssignMode(!assignMode)}
        >
          {assignMode ? "▾" : "▸"} 座席の作業
        </button>
        <div className="seat-work-chips" aria-live="polite">
          {summary.rows.map((row) => {
            const mark = workMark(works, row.workId);
            return (
              <span key={row.workId} className="seat-work-chip" style={mark ? { borderColor: mark.ink } : undefined}>
                <span className="work-tag" style={mark ? { color: mark.ink } : undefined}>
                  {mark?.symbol} {row.name}
                </span>
                <span>{row.label}</span>
                <span>{row.count}席</span>
              </span>
            );
          })}
          <span className="seat-work-chip unset">
            <span className="work-tag unset">— 未設定</span>
            <span>{summary.unset.count}席</span>
          </span>
        </div>
        <div className="seat-work-display" role="group" aria-label="作業の表示">
          <button
            type="button"
            className={displayMode === "bands" ? "btn small primary" : "btn small"}
            onClick={() => onDisplayMode("bands")}
          >
            帯を表示
          </button>
          <button
            type="button"
            className={displayMode === "compact" ? "btn small primary" : "btn small"}
            onClick={() => onDisplayMode("compact")}
          >
            コンパクト
          </button>
        </div>
        {!assignMode && (
          <button type="button" className="btn primary seat-work-open" onClick={() => onAssignMode(true)}>
            割り当てる
          </button>
        )}
      </div>

      {assignMode && (
        <>
          <div className="seat-work-banner">
            <p>
              <strong>作業を割り当て中</strong>
              <span>座席表の席を押して選び、作業を選んで「反映」を押します。</span>
            </p>
            <button type="button" className="btn small" onClick={() => onAssignMode(false)}>
              終了
            </button>
          </div>
          <div className="seat-work-controls">
            <div className="seat-work-step">
              <span className="seat-work-num" aria-hidden="true">
                1
              </span>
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
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => onSelected(addSeatRange(selected, start, end, allowed))}
                      >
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
              {selected.length > 0 && <span className="seat-work-selected">{formatSeatList(selected)}</span>}
            </div>
            <div className="seat-work-step">
              <span className="seat-work-num" aria-hidden="true">
                2
              </span>
              <label className="seat-work-select">
                <span className="sr">作業</span>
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
            </div>
            <div className="seat-work-step">
              <span className="seat-work-num" aria-hidden="true">
                3
              </span>
              <button
                type="button"
                className={canApply ? "btn primary seat-work-apply" : "btn seat-work-apply"}
                onClick={onApply}
                disabled={!canApply}
              >
                座席表に反映
              </button>
            </div>
            <button type="button" className="btn seat-work-undo" onClick={onUndoWork} disabled={!canUndoWork}>
              ↶ 作業を元に戻す
            </button>
          </div>
        </>
      )}
    </section>
  );
}
