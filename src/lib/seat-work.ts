import type { Settings, SlotState, TableConfig, WorkTemplate } from "./types";

export const UNSET_WORK = "";
export const WORK_CHOICE_UNSET = "__unset__";

export type SeatWorkMap = Record<string, string>;

export type WorkMark = {
  symbol: string;
  tint: string;
  ink: string;
};

export type TableWorkPattern = "A" | "B" | "C" | "D";

export type WorkBand = {
  workId: string;
  seats: number[];
};

export type TableWorkView = {
  pattern: TableWorkPattern;
  kinds: number;
  heading: string;
  headingNames: string[];
  bands: WorkBand[];
  legend: WorkBand[];
  unsetSeats: number[];
};

export type WorkSummaryRow = {
  workId: string;
  name: string;
  seats: number[];
  count: number;
  label: string;
};

const MARKS: WorkMark[] = [
  { symbol: "●", tint: "#dcecc4", ink: "#1e6b45" },
  { symbol: "◆", tint: "#e7eef8", ink: "#2c4d86" },
  { symbol: "▲", tint: "#fff4df", ink: "#8a5a12" },
  { symbol: "■", tint: "#f6eefe", ink: "#6a3d86" },
  { symbol: "○", tint: "#f8e8e3", ink: "#8d2f2f" },
  { symbol: "◇", tint: "#e7eef2", ink: "#3d6d86" },
  { symbol: "△", tint: "#eef6e8", ink: "#3d5a2c" },
  { symbol: "□", tint: "#efe6d4", ink: "#5a4632" },
];

export function layoutSeatNumbers(tables: TableConfig[]): number[] {
  const seats: number[] = [];
  for (const table of tables) {
    for (const seat of table.seats) {
      if (!seats.includes(seat)) seats.push(seat);
    }
  }
  return seats.sort((a, b) => a - b);
}

export function workMark(works: WorkTemplate[], workId: string): WorkMark | null {
  const index = works.findIndex((work) => work.id === workId);
  if (index < 0) return null;
  return MARKS[index % MARKS.length];
}

export function workName(works: WorkTemplate[], workId: string): string {
  return works.find((work) => work.id === workId)?.name ?? "";
}

export function seatWorkId(seatWorks: SeatWorkMap | undefined, seat: number): string {
  const value = seatWorks?.[String(seat)];
  return typeof value === "string" ? value : "";
}

export function uniqueSeats(values: number[], allowed?: Set<number>): number[] {
  const seen = new Set<number>();
  const seats: number[] = [];
  for (const value of values) {
    if (!Number.isInteger(value) || seen.has(value)) continue;
    if (allowed && !allowed.has(value)) continue;
    seen.add(value);
    seats.push(value);
  }
  return seats.sort((a, b) => a - b);
}

export function addSeatRange(selected: number[], start: number, end: number, allowed: Set<number>): number[] {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const next = [...selected];
  for (let seat = from; seat <= to; seat += 1) next.push(seat);
  return uniqueSeats(next, allowed);
}

export function toggleSeat(selected: number[], seat: number, allowed: Set<number>): number[] {
  if (!allowed.has(seat)) return uniqueSeats(selected, allowed);
  if (selected.includes(seat)) return selected.filter((item) => item !== seat);
  return uniqueSeats([...selected, seat], allowed);
}

export function formatSeatList(seats: number[]): string {
  const ordered = uniqueSeats(seats);
  if (ordered.length === 0) return "";
  const groups: string[] = [];
  let start = ordered[0];
  let prev = ordered[0];
  const flush = () => {
    if (start === prev) groups.push(String(start));
    else if (prev === start + 1) groups.push(`${start}・${prev}`);
    else groups.push(`${start}〜${prev}`);
  };
  for (let i = 1; i < ordered.length; i += 1) {
    if (ordered[i] === prev + 1) {
      prev = ordered[i];
      continue;
    }
    flush();
    start = ordered[i];
    prev = ordered[i];
  }
  flush();
  return `${groups.join("、")}番`;
}

export function assignSeatWorks(current: SeatWorkMap | undefined, seats: number[], workId: string): SeatWorkMap {
  const next: SeatWorkMap = { ...(current ?? {}) };
  for (const seat of uniqueSeats(seats)) {
    const key = String(seat);
    if (!workId) delete next[key];
    else next[key] = workId;
  }
  return next;
}

export function carryTableWorks(
  tables: TableConfig[],
  works: WorkTemplate[],
  seatWorks: SeatWorkMap | undefined,
  tableWorks: Record<string, string> | undefined,
): SeatWorkMap {
  const allowedWorks = new Set(works.map((work) => work.id));
  const allowedSeats = new Set(layoutSeatNumbers(tables).map(String));
  const next: SeatWorkMap = {};
  if (tableWorks && typeof tableWorks === "object") {
    for (const table of tables) {
      const workId = tableWorks[table.id];
      if (!workId || !allowedWorks.has(workId)) continue;
      for (const seat of table.seats) next[String(seat)] = workId;
    }
  }
  if (seatWorks && typeof seatWorks === "object") {
    for (const [key, value] of Object.entries(seatWorks)) {
      if (!allowedSeats.has(key)) continue;
      if (!value) {
        delete next[key];
        continue;
      }
      if (allowedWorks.has(value)) next[key] = value;
    }
  }
  return next;
}

export function readSeatWorks(raw: Partial<SlotState> | null | undefined, settings: Settings): SeatWorkMap {
  return carryTableWorks(settings.tables, settings.works ?? [], raw?.seatWorks, raw?.tableWorks);
}

function tableRows(table: TableConfig): number[][] {
  const rows: number[][] = [];
  for (let i = 0; i < table.seats.length; i += table.cols) {
    rows.push(table.seats.slice(i, i + table.cols));
  }
  return rows;
}

function rowWorkId(row: number[], seatWorks: SeatWorkMap): string | null {
  const ids = row.map((seat) => seatWorkId(seatWorks, seat));
  return ids.every((id) => id === ids[0]) ? ids[0] : null;
}

export function tableWorkView(table: TableConfig, seatWorks: SeatWorkMap | undefined, works: WorkTemplate[]): TableWorkView {
  const map = seatWorks ?? {};
  const assigned = table.seats.map((seat) => seatWorkId(map, seat));
  const uniqueIds = [...new Set(assigned.filter(Boolean))];
  const unsetSeats = table.seats.filter((seat) => !seatWorkId(map, seat));
  const kinds = uniqueIds.length;
  const allUnset = unsetSeats.length === table.seats.length;
  const allSame = kinds === 1 && unsetSeats.length === 0;
  if (allUnset) {
    return { pattern: "D", kinds: 0, heading: "", headingNames: [], bands: [], legend: [], unsetSeats };
  }
  if (allSame) {
    const workId = uniqueIds[0];
    const name = workName(works, workId);
    return {
      pattern: "A",
      kinds: 1,
      heading: name,
      headingNames: name ? [name] : [],
      bands: [],
      legend: [{ workId, seats: [...table.seats] }],
      unsetSeats,
    };
  }

  const rows = tableRows(table);
  const uniform = rows.every((row) => rowWorkId(row, map) !== null);
  const bands: WorkBand[] = [];
  if (uniform) {
    for (const row of rows) {
      const workId = rowWorkId(row, map) ?? "";
      const last = bands[bands.length - 1];
      if (last && last.workId === workId) last.seats.push(...row);
      else bands.push({ workId, seats: [...row] });
    }
  }
  const legendMap = new Map<string, number[]>();
  for (const seat of table.seats) {
    const workId = seatWorkId(map, seat);
    const list = legendMap.get(workId) ?? [];
    list.push(seat);
    legendMap.set(workId, list);
  }
  const legend: WorkBand[] = [...legendMap.entries()].map(([workId, seats]) => ({ workId, seats }));
  const headingNames = uniqueIds.map((workId) => workName(works, workId)).filter(Boolean);
  const heading = headingNames.join(" ");
  if (uniform) {
    return { pattern: "B", kinds, heading, headingNames, bands, legend, unsetSeats };
  }
  return { pattern: "C", kinds, heading, headingNames, bands: [], legend, unsetSeats };
}

export function shortenWorkName(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed[0] : "";
}

export function fitWorkNames(names: string[], budget: number): string[] {
  const full = names.join(" ");
  if (full.length <= budget) return names;
  return names.map(shortenWorkName).filter(Boolean);
}

export function summarizeSeatWorks(
  tables: TableConfig[],
  seatWorks: SeatWorkMap | undefined,
  works: WorkTemplate[],
): { total: number; assigned: number; rows: WorkSummaryRow[]; unset: WorkSummaryRow } {
  const seats = layoutSeatNumbers(tables);
  const map = seatWorks ?? {};
  const rows: WorkSummaryRow[] = [];
  for (const work of works) {
    const matched = seats.filter((seat) => seatWorkId(map, seat) === work.id);
    if (matched.length === 0) continue;
    rows.push({
      workId: work.id,
      name: work.name,
      seats: matched,
      count: matched.length,
      label: formatSeatList(matched),
    });
  }
  const unsetSeats = seats.filter((seat) => !seatWorkId(map, seat));
  return {
    total: seats.length,
    assigned: seats.length - unsetSeats.length,
    rows,
    unset: {
      workId: "",
      name: "未設定",
      seats: unsetSeats,
      count: unsetSeats.length,
      label: formatSeatList(unsetSeats),
    },
  };
}

export function canApplySeatWork(selected: number[], workChoice: string): boolean {
  return selected.length > 0 && workChoice !== "";
}

export function workIdFromChoice(choice: string): string {
  return choice === WORK_CHOICE_UNSET ? UNSET_WORK : choice;
}
