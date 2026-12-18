import type { SeatTime, SlotState } from "./types";
import { clone, locate } from "./slot-ops";

export function seatRows(slot: SlotState, key: string, count: number): SeatTime[] {
  const person = slot.seats[key];
  if (person) return [{ key, id: person.id, start: 0, end: count }];
  return (slot.timed ?? []).filter(row => row.key === key).sort((a,b) => a.start - b.start);
}

export function validateTimes(slot: SlotState, rows: SeatTime[], count: number) {
  const people = new Set(slot.attendance.filter(person => person.kind !== "staff").map(p => p.id));
  const regular = { ...slot, timed: undefined };
  const busy = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row.key !== "string" || !Object.hasOwn(slot.seats, row.key) ||
        !Number.isInteger(row.start) || !Number.isInteger(row.end) ||
        row.start < 0 || row.end > count || row.start >= row.end) return "席と利用時間を確認してください。";
    if (!people.has(row.id) || locate(regular, row.id)) return "出勤者とほかの配置を確認してください。";
    if (slot.seats[row.key]) return "その席はすでに使用中です。";
    for (let i = row.start; i < row.end; i++) {
      const seat = "seat/" + row.key + "/" + i;
      const user = "user/" + row.id + "/" + i;
      if (busy.has(seat)) return "その時間は席が埋まっています。";
      if (busy.has(user)) return "この利用者の予定が重なっています。";
      busy.add(seat);
      busy.add(user);
    }
  }
  return "";
}

// Replace only the selected interval. A full-slot assignment keeps the legacy format.
export function changeTime(slot: SlotState, count: number, old: SeatTime | undefined, add: SeatTime[]) {
  const next = clone(slot);
  if (old && next.seats[old.key]?.id === old.id) next.seats[old.key] = null;
  const rows = (slot.timed ?? []).filter(r => !old || r.key !== old.key ||
    r.id !== old.id || r.start !== old.start || r.end !== old.end).concat(add);
  const error = validateTimes(next, rows, count);
  if (error) return { error, next: slot };
  next.timed = rows.filter(row => {
    if (row.start !== 0 || row.end !== count) return true;
    next.seats[row.key] = next.attendance.find(p => p.id === row.id)!;
    return false;
  });
  return { error: "", next };
}
