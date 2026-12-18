"use client";

import { useEffect, useRef, useState } from "react";
import { changeTime, seatRows } from "@/lib/seat-times";
import { locate, seatKey } from "@/lib/slot-ops";
import type { SeatTime, SlotState, TableConfig } from "@/lib/types";

export type SeatEdit = { key: string; row?: SeatTime; personId?: string; destination?: string };

export function SeatTimeDialog({ slot, edit, times, tables, close, save }: {
  slot: SlotState; edit: SeatEdit; times: string[]; tables: TableConfig[];
  close: () => void; save: (next: SlotState) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const { key, row } = edit;
  const count = times.length - 1;
  const seats = tables.flatMap(t => t.seats.map(n => ({ key: seatKey(t.id, n), label: t.label + " " + n + "番" })));
  const rows = seatRows(slot, key, count);
  const busy = (i: number) => rows.some(r => r.start <= i && i < r.end);
  let first = 0;
  while (first < count && busy(first)) first++;
  let last = first;
  while (last < count && !busy(last)) last++;
  const people = slot.attendance.filter(p => p.kind !== "staff" &&
    (p.id === row?.id || !locate(slot, p.id) || slot.timed?.some(r => r.id === p.id)));
  const [id, setId] = useState(row?.id ?? edit.personId ?? people.find(p => !locate(slot,p.id))?.id ?? "");
  const [start, setStart] = useState(row?.start ?? first);
  const [end, setEnd] = useState(row?.end ?? last);
  const [destination, setDestination] = useState(edit.destination ?? "");
  const [move, setMove] = useState(start);
  const split = destination ? move : end;
  const add: SeatTime[] = [];
  if (split > start) add.push({ id, key, start, end: split });
  if (destination) add.push({ id, key: destination, start: split, end });
  const result = changeTime(slot, count, row, add);
  const error = !people.length ? "右側の「出勤を選ぶ」で利用者を追加してください。" :
    !id ? "利用者を選んでください。" : result.error;
  const name = (personId: string) => slot.attendance.find(p => p.id === personId)?.name;
  return (
    <dialog ref={dialog} className="seat-editor" aria-labelledby="seat-title" onCancel={close}>
      <h2 id="seat-title">{seats.find(s => s.key === key)?.label}　{row ? "予定を編集" : "予定を追加"}</h2>
      {rows.map(r => <div className="seat-summary" key={r.start}>
        {times[r.start]}〜{times[r.end]}　{name(r.id)}
      </div>)}
      <label>利用者
        <select value={id} onChange={e => setId(e.target.value)}>
          <option value="">出勤者から選択</option>
          {people.map(p => <option key={p.id} value={p.id}>{p.number} {p.name}</option>)}
        </select>
      </label>
      <div className="seat-fields">
        <label>開始<select value={start} onChange={e => {
          const n = Number(e.target.value);
          setStart(n); setEnd(Math.max(n + 1, end)); setMove(n);
        }}>{times.slice(0,-1).map((t,i) => <option key={t} value={i}>{t}</option>)}</select></label>
        <label>終了<select value={end} onChange={e => {
          const n = Number(e.target.value);
          setEnd(n); if (move >= n) setMove(start);
        }}>{times.map((t,i) => i > start && <option key={t} value={i}>{t}</option>)}</select></label>
      </div>
      <div className="seat-fields">
        <label>移動先<select value={destination} onChange={e => setDestination(e.target.value)}>
          <option value="">移動なし</option>
          {seats.filter(s => s.key !== key).map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select></label>
        <label>移動時刻<select disabled={!destination} value={move} onChange={e => setMove(Number(e.target.value))}>
          {times.map((t,i) => i >= start && i < end && <option key={t} value={i}>{t}{i === start ? "（全時間）" : ""}</option>)}
        </select></label>
      </div>
      <div role="status">{error || add.map(r => <div key={r.key}>
        {times[r.start]}〜{times[r.end]}　{seats.find(s => s.key === r.key)?.label}　{name(id)}
      </div>)}</div>
      <footer>
        {row && <button className="btn small" onClick={() => save(changeTime(slot,count,row,[]).next)}>この予定を外す</button>}
        <button className="btn small" onClick={close}>キャンセル</button>
        <button className="btn primary" disabled={!!error} onClick={() => save(result.next)}>保存</button>
      </footer>
    </dialog>
  );
}
