import { defaultTables } from "./defaults";
import type { PersonRef, Settings, TableConfig, TimedPerson } from "./types";

export const SHARED_EXTRA_TABLES: TableConfig[] = [
  { id: "H", label: "H卓", cols: 2, seats: [25, 30, 26, 29, 27, 28], zone: "extra" },
  { id: "J", label: "J卓", cols: 1, seats: [31], zone: "extra" },
];

export type ExtraSeatMove = {
  slotId: string;
  key: string;
  people: PersonRef[];
};

export type RecoveredSlots = {
  slots: Record<string, unknown>;
  changed: boolean;
  moves: ExtraSeatMove[];
  retiredExtraSeats: Record<string, Record<string, unknown>>;
};

function sameSeats(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((seat, index) => seat === right[index]);
}

export function isSharedExtraTable(table: TableConfig): boolean {
  return SHARED_EXTRA_TABLES.some(
    (extra) =>
      table.id === extra.id &&
      table.cols === extra.cols &&
      table.zone === extra.zone &&
      sameSeats(table.seats, extra.seats),
  );
}

export function paperChartSeatNumbers(tables: TableConfig[] = defaultTables): number[] {
  const seats: number[] = [];
  for (const table of tables) {
    for (const seat of table.seats) {
      if (!seats.includes(seat)) seats.push(seat);
    }
  }
  return seats.sort((a, b) => a - b);
}

export function dropSharedExtraTables(tables: TableConfig[]): TableConfig[] {
  const next = tables.filter((table) => !isSharedExtraTable(table));
  return next.length > 0 ? next : tables;
}

export function applyPaperChartLayout(settings: Settings): Settings {
  const tables = dropSharedExtraTables(settings.tables);
  if (tables.length === settings.tables.length && tables.every((table, index) => table === settings.tables[index])) {
    return settings;
  }
  return { ...settings, tables };
}

export function tablesEqual(left: TableConfig[], right: TableConfig[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((table, index) => {
    const other = right[index];
    return (
      table.id === other.id &&
      table.label === other.label &&
      table.cols === other.cols &&
      table.zone === other.zone &&
      sameSeats(table.seats, other.seats)
    );
  });
}

function allowedSeatKeys(tables: TableConfig[]): Set<string> {
  const keys = new Set<string>();
  for (const table of tables) {
    for (const seat of table.seats) keys.add(`${table.id}:${seat}`);
  }
  return keys;
}

function asPerson(value: unknown): PersonRef | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.name !== "string") return null;
  const kind = row.kind === "staff" || row.kind === "guest" ? row.kind : "user";
  return {
    id: row.id,
    name: row.name,
    number: typeof row.number === "number" ? row.number : null,
    kind,
  };
}

function occupantsOf(value: unknown): PersonRef[] {
  const list = Array.isArray(value) ? value : value == null ? [] : [value];
  const people: PersonRef[] = [];
  for (const item of list) {
    const person = asPerson(item);
    if (person && !people.some((row) => row.id === person.id)) people.push(person);
  }
  return people;
}

function asSlot(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function attendanceOf(slot: Record<string, unknown>): PersonRef[] {
  if (!Array.isArray(slot.attendance)) return [];
  return slot.attendance.flatMap((item) => {
    const person = asPerson(item);
    return person ? [person] : [];
  });
}

function staffOf(slot: Record<string, unknown>): PersonRef[] {
  if (!Array.isArray(slot.staffOnDuty)) return [];
  return slot.staffOnDuty.flatMap((item) => {
    const person = asPerson(item);
    return person ? [person] : [];
  });
}

export function recoverRemovedSeatPlacements(
  stored: unknown,
  tables: TableConfig[],
  previousRetired: Record<string, Record<string, unknown>> = {},
): RecoveredSlots {
  const source = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  const allowed = allowedSeatKeys(tables);
  const slots: Record<string, unknown> = {};
  const retiredExtraSeats: Record<string, Record<string, unknown>> = { ...previousRetired };
  const moves: ExtraSeatMove[] = [];
  let changed = false;

  for (const [slotId, raw] of Object.entries(source)) {
    const slot = asSlot(raw);
    if (!slot) {
      slots[slotId] = raw;
      continue;
    }
    const seats = slot.seats && typeof slot.seats === "object" ? { ...(slot.seats as Record<string, unknown>) } : {};
    const attendance = attendanceOf(slot);
    const staffOnDuty = staffOf(slot);
    const retired = { ...(retiredExtraSeats[slotId] ?? {}) };
    let slotChanged = false;

    for (const [key, value] of Object.entries(seats)) {
      if (allowed.has(key)) continue;
      const people = occupantsOf(value);
      if (people.length > 0) {
        retired[key] = value;
        moves.push({ slotId, key, people });
        for (const person of people) {
          if (person.kind === "staff") {
            if (!staffOnDuty.some((row) => row.id === person.id)) staffOnDuty.push(person);
          } else if (!attendance.some((row) => row.id === person.id)) {
            attendance.push(person);
          }
        }
      }
      delete seats[key];
      slotChanged = true;
    }

    if (slotChanged) {
      changed = true;
      if (Object.keys(retired).length > 0) retiredExtraSeats[slotId] = retired;
      slots[slotId] = { ...slot, seats, attendance, staffOnDuty };
    } else {
      slots[slotId] = raw;
    }
  }

  return { slots, changed, moves, retiredExtraSeats };
}

export function extraSeatNotice(moves: ExtraSeatMove[]): string {
  if (moves.length === 0) return "";
  const labels = [...new Set(moves.map((move) => move.key.split(":")[0] + "卓"))];
  return `${labels.join("・")}の座席にいた人は未配置に戻しました。記録は残しています。`;
}

export function keepRecoveredPeople(
  incoming: Record<string, unknown>,
  recovered: RecoveredSlots,
): Record<string, unknown> {
  if (recovered.moves.length === 0) return incoming;
  const next: Record<string, unknown> = { ...incoming };
  for (const move of recovered.moves) {
    const slot = asSlot(next[move.slotId]) ?? asSlot(recovered.slots[move.slotId]);
    if (!slot) continue;
    const attendance = attendanceOf(slot);
    const staffOnDuty = staffOf(slot);
    for (const person of move.people) {
      if (person.kind === "staff") {
        if (!staffOnDuty.some((row) => row.id === person.id)) staffOnDuty.push(person);
      } else if (!attendance.some((row) => row.id === person.id)) {
        attendance.push(person);
      }
    }
    next[move.slotId] = { ...slot, attendance, staffOnDuty };
  }
  return next;
}

export function retiredSeatPeople(retired: Record<string, Record<string, unknown>>): TimedPerson[] {
  const people: TimedPerson[] = [];
  for (const seats of Object.values(retired)) {
    for (const value of Object.values(seats)) {
      for (const person of occupantsOf(value)) {
        if (!people.some((row) => row.id === person.id)) {
          people.push({ ...person, start: 0, end: 0 });
        }
      }
    }
  }
  return people;
}
