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
