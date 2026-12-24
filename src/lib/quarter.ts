export type Booking = { person: number; seat: number; start: number; end: number };

export function boundaries(label: string) {
  const match = label.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)\s*[-–—〜～~]\s*([01]?\d|2[0-3]|24):([0-5]\d)$/);
  if (!match) return [];
  const [a, b] = [match[1]+":"+match[2], match[3]+":"+match[4]].map(time => {
    const [h,m] = time.split(":").map(Number);
    return 60*h + m;
  });
  if (b <= a || b > 1440 || a % 15 || b % 15) return [];
  return Array.from({length: (b-a)/15 + 1}, (_,i) => {
    const t = a + i*15;
    return String(Math.floor(t/60)).padStart(2,"0") + ":" + String(t%60).padStart(2,"0");
  });
}

export function conflict(rows: Booking[], count: number) {
  for (let i=0; i<rows.length; i++) {
    const a = rows[i];
    if (!Number.isInteger(a.start) || !Number.isInteger(a.end) ||
        a.start<0 || a.start>=a.end || a.end>count) return "開始と終了の時刻を確認してください。";
    for (const b of rows.slice(0,i)) {
      if (a.end <= b.start || b.end <= a.start) continue;
      if (a.seat === b.seat) return a.seat + "番席はその時間に別の予定があります。";
      if (a.person === b.person) return "この利用者には同じ時間に別の予定があります。";
    }
  }
  return "";
}

export function firstGap(rows: Booking[], seat: number, count: number) {
  const free = (t:number) => !rows.some(r => r.seat===seat && r.start<=t && t<r.end);
  let start=0;
  while (start<count && !free(start)) start++;
  let end=start;
  while (end<count && free(end)) end++;
  return {start,end};
}

export function quarterCountFor(label: string): number {
  const count = boundaries(label).length - 1;
  return count > 0 ? count : 4;
}

export function slotTimes(label: string): string[] {
  const times = boundaries(label);
  return times.length > 1 ? times : ["00:00", "00:15", "00:30", "00:45", "01:00"];
}

export function spanLabel(times: string[], start: number, end: number): string {
  const from = times[start];
  const to = times[end];
  return from && to ? `${from}〜${to}` : "";
}

export function isFullSpan(start: number, end: number, count: number): boolean {
  return start === 0 && end === count;
}

export type SpanBooking = {
  personId: string;
  place: string;
  exclusive: boolean;
  start: number;
  end: number;
  label: string;
};

function isMonitoringBooking(place: string) {
  return place === "area-people:area-monitoring" || place === "area-staff:area-monitoring";
}

export function spanConflict(rows: SpanBooking[], count: number): string {
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!Number.isInteger(row.start) || !Number.isInteger(row.end) || row.start < 0 || row.start >= row.end || row.end > count) {
      return "開始と終了の時刻を確認してください。";
    }
    for (const other of rows.slice(0, i)) {
      if (!(row.start < other.end && other.start < row.end)) continue;
      if (row.place === other.place && row.exclusive) return `${row.label}はその時間に別の予定があります。`;
      if (row.personId === other.personId && isMonitoringBooking(row.place) === isMonitoringBooking(other.place)) {
        return "この人は同じ時間に別の予定があります。";
      }
    }
  }
  return "";
}

export function firstSharedGap(
  occupied: { start: number; end: number }[],
  busy: { start: number; end: number }[],
  count: number,
): { start: number; end: number } {
  const free = (rows: { start: number; end: number }[], t: number) => !rows.some((row) => row.start <= t && t < row.end);
  let start = 0;
  while (start < count) {
    if (free(occupied, start) && free(busy, start)) {
      let end = start + 1;
      while (end < count && free(occupied, end) && free(busy, end)) end += 1;
      return { start, end };
    }
    start += 1;
  }
  return { start: count, end: count };
}

export function coverage(rows: { start: number; end: number }[], count: number): "none" | "partial" | "full" {
  if (count <= 0) return "none";
  const filled = Array(count).fill(false);
  for (const row of rows) {
    for (let t = Math.max(0, row.start); t < Math.min(count, row.end); t += 1) filled[t] = true;
  }
  const n = filled.filter(Boolean).length;
  return n === 0 ? "none" : n >= count ? "full" : "partial";
}
