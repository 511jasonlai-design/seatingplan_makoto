import { defaultSettings } from "./defaults";
import { boundaries } from "./quarter";
import { validateTimes } from "./seat-times";
import { alignSlot, workConflict } from "./slot-ops";
import type {
  AreaTemplate,
  NoteTemplate,
  PersonRef,
  Settings,
  SlotConfig,
  SlotState,
  TableConfig,
  TableZone,
} from "./types";

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export function cleanName(value: unknown, max = 40): string {
  if (typeof value !== "string") return "";
  return value.replace(/[<>\u0000-\u001F]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").slice(0, max);
}

function cleanId(value: unknown): string {
  if (typeof value !== "string" || !ID_RE.test(value)) return "";
  return value;
}

function personRef(value: unknown): PersonRef {
  if (!value || typeof value !== "object") throw new ValidationError("人のデータが正しくありません");
  const row = value as Record<string, unknown>;
  const id = cleanId(row.id);
  const name = cleanName(row.name);
  const kind = row.kind === "user" || row.kind === "staff" || row.kind === "guest" ? row.kind : null;
  if (!id || !name || !kind) throw new ValidationError("人のデータが正しくありません");
  let number: number | null = null;
  if (row.number !== null && row.number !== undefined && row.number !== "") {
    const parsed = Number(row.number);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 9999) {
      throw new ValidationError("番号は1から9999までです");
    }
    number = parsed;
  }
  return { id, name, number, kind };
}

function personList(value: unknown, label: string, max: number): PersonRef[] {
  if (!Array.isArray(value)) throw new ValidationError(`${label}の形式が正しくありません`);
  if (value.length > max) throw new ValidationError(`${label}が多すぎます`);
  const seen = new Set<string>();
  const people: PersonRef[] = [];
  for (const item of value) {
    const person = personRef(item);
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    people.push(person);
  }
  return people;
}

export function validateSettings(value: unknown): Settings {
  if (!value || typeof value !== "object") throw new ValidationError("設定の形式が正しくありません");
  const row = value as Record<string, unknown>;
  const facilityName = cleanName(row.facilityName, 40) || "座席配置";
  if (!Array.isArray(row.slots) || row.slots.length < 1 || row.slots.length > 24) {
    throw new ValidationError("時間帯は1つ以上、24個までです");
  }
  const slots: SlotConfig[] = [];
  const slotIds = new Set<string>();
  for (const item of row.slots) {
    if (!item || typeof item !== "object") throw new ValidationError("時間帯の形式が正しくありません");
    const slot = item as Record<string, unknown>;
    const id = cleanId(slot.id);
    const label = cleanName(slot.label, 40);
    if (!id || !label) throw new ValidationError("時間帯の名前を入力してください");
    if (slotIds.has(id)) throw new ValidationError("時間帯が重複しています");
    slotIds.add(id);
    slots.push({ id, label });
  }

  if (!Array.isArray(row.tables) || row.tables.length < 1 || row.tables.length > 20) {
    throw new ValidationError("卓は1つ以上、20個までです");
  }
  const tables: TableConfig[] = [];
  const tableIds = new Set<string>();
  const usedSeats = new Set<string>();
  for (const item of row.tables) {
    if (!item || typeof item !== "object") throw new ValidationError("卓の形式が正しくありません");
    const table = item as Record<string, unknown>;
    const id = cleanId(table.id);
    const label = cleanName(table.label, 20);
    const cols = Number(table.cols);
    const zone: TableZone =
      table.zone === "left" || table.zone === "top" || table.zone === "bottom" || table.zone === "extra"
        ? table.zone
        : "extra";
    if (!id || !label) throw new ValidationError("卓の名前を入力してください");
    if (tableIds.has(id)) throw new ValidationError("卓が重複しています");
    if (!Number.isInteger(cols) || cols < 1 || cols > 6) throw new ValidationError("卓の列数は1から6です");
    if (!Array.isArray(table.seats) || table.seats.length < 1 || table.seats.length > 40) {
      throw new ValidationError("各卓の座席は1席以上、40席までです");
    }
    const seats: number[] = [];
    for (const seat of table.seats) {
      const n = Number(seat);
      if (!Number.isInteger(n) || n < 1 || n > 999) throw new ValidationError("座席番号が正しくありません");
      const token = String(n);
      if (seats.includes(n) || usedSeats.has(token)) throw new ValidationError(`座席番号 ${n} が重複しています`);
      usedSeats.add(token);
      seats.push(n);
    }
    tableIds.add(id);
    tables.push({ id, label, cols, seats, zone });
  }

  const areas = namedList<AreaTemplate>(row.areas, "作業場所", 40, (id, name) => ({ id, name }));
  const notes = namedList<NoteTemplate>(row.notes, "メモ欄", 20, (id, name) => ({ id, label: name }), "label");
  return { facilityName, slots, tables, areas, notes, demo: false };
}

function namedList<T>(
  value: unknown,
  label: string,
  max: number,
  build: (id: string, name: string) => T,
  nameKey = "name",
): T[] {
  if (!Array.isArray(value)) throw new ValidationError(`${label}の形式が正しくありません`);
  if (value.length > max) throw new ValidationError(`${label}が多すぎます`);
  const ids = new Set<string>();
  const items: T[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") throw new ValidationError(`${label}の形式が正しくありません`);
    const row = item as Record<string, unknown>;
    const id = cleanId(row.id);
    const name = cleanName(nameKey === "label" ? row.label : row.name, 40);
    if (!id || !name) throw new ValidationError(`${label}の名前を入力してください`);
    if (ids.has(id)) throw new ValidationError(`${label}が重複しています`);
    ids.add(id);
    items.push(build(id, name));
  }
  return items;
}

export function validateSlots(value: unknown, settings: Settings, previous?: Record<string, SlotState>): Record<string, SlotState> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidationError("配置データの形式が正しくありません");
  }
  const source = value as Record<string, unknown>;
  const keys = Object.keys(source);
  if (keys.length > 24) throw new ValidationError("時間帯が多すぎます");
  const slots: Record<string, SlotState> = {};
  for (const key of keys) {
    if (!ID_RE.test(key)) throw new ValidationError("時間帯の形式が正しくありません");
    slots[key] = validateSlot(source[key], settings, key);
  }
  const conflict = workConflict(slots, undefined, previous);
  if (conflict) throw new ValidationError(conflict);
  return slots;
}

function validateSlot(value: unknown, settings: Settings, slotId: string): SlotState {
  if (!value || typeof value !== "object") throw new ValidationError("時間の配置が正しくありません");
  const row = value as Record<string, unknown>;
  const attendance = personList(row.attendance ?? [], "出勤", 300);
  const consultation = personList(row.consultation ?? [], "相談", 80);
  const absent = personList(row.absent ?? [], "欠席", 300);
  const staffOnDuty = personList(row.staffOnDuty ?? [], "職員", 80);
  const memo = cleanText(row.memo ?? "", 2000);
  if (!Array.isArray(row.areas) || row.areas.length > 40) throw new ValidationError("作業場所が多すぎます");
  const areaIds = new Set<string>();
  const areas = row.areas.map((item): SlotState["areas"][number] => {
    if (!item || typeof item !== "object") throw new ValidationError("作業場所の形式が正しくありません");
    const area = item as Record<string, unknown>;
    const id = cleanId(area.id);
    const name = cleanName(area.name, 40);
    if (!id || !name) throw new ValidationError("作業場所の名前を入力してください");
    if (areaIds.has(id)) throw new ValidationError("作業場所が重複しています");
    areaIds.add(id);
    const workType = area.workType;
    if (workType !== undefined && workType !== "" && workType !== "就労" && workType !== "支援") {
      throw new ValidationError("就労種別を確認してください");
    }
    return {
      workType,
      id,
      name,
      tanto: cleanText(area.tanto ?? "", 200).trim(),
      people: personList(area.people ?? [], name, 80),
      staff: personList(area.staff ?? [], `${name}の職員`, 40),
    };
  });
  if (!Array.isArray(row.notes) || row.notes.length > 30) throw new ValidationError("メモ欄が多すぎます");
  const noteIds = new Set<string>();
  const notes = row.notes.map((item) => {
    if (!item || typeof item !== "object") throw new ValidationError("メモ欄の形式が正しくありません");
    const note = item as Record<string, unknown>;
    const id = cleanId(note.id);
    const label = cleanName(note.label, 30);
    if (!id || !label) throw new ValidationError("メモ欄の名前を入力してください");
    if (noteIds.has(id)) throw new ValidationError("メモ欄が重複しています");
    noteIds.add(id);
    return { id, label, value: cleanText(note.value ?? "", 200).trim() };
  });
  const seats: Record<string, PersonRef | null> = {};
  const rawSeats = row.seats && typeof row.seats === "object" ? (row.seats as Record<string, unknown>) : {};
  for (const table of settings.tables) {
    for (const seat of table.seats) {
      const key = `${table.id}:${seat}`;
      const occupant = rawSeats[key];
      seats[key] = occupant == null ? null : personRef(occupant);
    }
  }
  const slot = alignSlot({ attendance, seats, areas, consultation, absent, staffOnDuty, notes, memo }, settings);
  if (row.timed !== undefined) {
    const count = boundaries(settings.slots.find(s => s.id === slotId)?.label ?? "").length - 1;
    if (!Array.isArray(row.timed) || row.timed.length > Object.keys(seats).length * Math.max(0, count)) {
      throw new ValidationError("座席の時間データが正しくありません");
    }
    const error = validateTimes(slot, row.timed, count);
    if (error) throw new ValidationError(error);
    slot.timed = row.timed.map(({ key, id, start, end }) => ({ key, id, start, end }));
  }
  return slot;
}

export function settingsForMigration(value: unknown): Settings {
  try {
    const clean = validateSettings(value);
    const demo = Boolean(value && typeof value === "object" && (value as { demo?: unknown }).demo === true);
    return { ...clean, demo };
  } catch {
    return defaultSettings();
  }
}
