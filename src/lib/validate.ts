import { UNASSIGNED_KEY, dutyOptions, isDailyLabel, type DailyDuties } from "./daily-duties";
import { defaultSettings } from "./defaults";
import { quarterCountFor, spanConflict } from "./quarter";
import { clampPercent, isFreeBox } from "./free-boxes";
import { ensureSettingsAreas, ensureSpecialAreas, isFixedAreaId, specialAreaName } from "./special-areas";
import { dutyConflict, readDuties } from "./duties";
import { defaultWorks } from "./defaults";
import { migrateNote, readNoteStaff } from "./note-text";
import { readSeatWorks } from "./seat-work";
import { alignSlot, areaLabel, seatCaption, workConflict } from "./slot-ops";
import { normalizeTemporaryIds } from "./temporary";
import type {
  AreaTemplate,
  NoteTemplate,
  PersonRef,
  PersonRow,
  Settings,
  SlotConfig,
  SlotState,
  TableConfig,
  TableZone,
  TimedPerson,
  WorkTemplate,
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

function timedPerson(value: unknown, count: number): TimedPerson {
  const person = personRef(value);
  const row = value as Record<string, unknown>;
  let start = Number.isInteger(row.start) ? Number(row.start) : 0;
  let end = Number.isInteger(row.end) ? Number(row.end) : count;
  if (start < 0) start = 0;
  if (end > count) end = count;
  if (start >= end) throw new ValidationError("開始と終了の時刻を確認してください。");
  return { ...person, start, end };
}

function timedList(value: unknown, label: string, max: number, count: number): TimedPerson[] {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : [value];
  if (list.length > max) throw new ValidationError(`${label}が多すぎます`);
  return list.filter((item) => item != null).map((item) => timedPerson(item, count));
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

  const areas = ensureSettingsAreas(namedList<AreaTemplate>(row.areas, "作業場所", 40, (id, name) => ({ id, name })));
  const works = readWorks(row.works);
  const notes = namedList<NoteTemplate>(row.notes, "メモ欄", 20, (id, name) => ({ id, label: name }), "label");
  const managerStaffId = cleanId(row.managerStaffId);
  if (row.managerStaffId && !managerStaffId) throw new ValidationError("管理者を職員から選んでください");
  return { facilityName, managerStaffId, slots, tables, areas, works, notes: notes.filter((n) => !isDailyLabel(n.label)), demo: false };
}

function readWorks(value: unknown): WorkTemplate[] {
  if (value == null) return defaultWorks.map((work) => ({ ...work }));
  return namedList<WorkTemplate>(value, "座席の作業", 20, (id, name) => ({ id, name }));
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

export function validateSlots(
  value: unknown,
  settings: Settings,
  previous?: Record<string, SlotState>,
  staff: PersonRef[] = [],
): Record<string, SlotState> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidationError("配置データの形式が正しくありません");
  }
  const source = value as Record<string, unknown>;
  const keys = Object.keys(source);
  if (keys.length > 24) throw new ValidationError("時間帯が多すぎます");
  const slots: Record<string, SlotState> = {};
  for (const key of keys) {
    if (!ID_RE.test(key)) throw new ValidationError("時間帯の形式が正しくありません");
    slots[key] = validateSlot(source[key], settings, key, staff);
  }
  const conflict = workConflict(slots, undefined, previous);
  if (conflict) throw new ValidationError(conflict);
  return slots;
}

function validateSlot(value: unknown, settings: Settings, slotId: string, staff: PersonRef[]): SlotState {
  if (!value || typeof value !== "object") throw new ValidationError("時間の配置が正しくありません");
  const row = value as Record<string, unknown>;
  const count = quarterCountFor(settings.slots.find((item) => item.id === slotId)?.label ?? "");
  const attendance = personList(row.attendance ?? [], "出勤", 300);
  const staffOnDuty = personList(row.staffOnDuty ?? [], "職員", 80);
  const duties = readDuties(row.duties);
  if (row.duties != null) {
    if (typeof row.duties !== "object" || Array.isArray(row.duties)) throw new ValidationError("受入・サポート・送迎の形式が正しくありません");
    const rawDuties = row.duties as Record<string, unknown>;
    for (const role of ["reception", "support", "transport"] as const) {
      const list = rawDuties[role];
      if (list == null) continue;
      if (!Array.isArray(list) || list.length > 40) throw new ValidationError("受入・サポート・送迎の人数が多すぎます");
      for (const item of list) {
        if (!item || typeof item !== "object" || (item as { kind?: unknown }).kind !== "staff") {
          throw new ValidationError("受入・サポート・送迎には職員だけを選べます");
        }
      }
    }
  }
  const memo = cleanText(row.memo ?? "", 2000);
  if (!Array.isArray(row.areas) || row.areas.length > 40) throw new ValidationError("作業場所が多すぎます");
  const areaIds = new Set<string>();
  const areas = row.areas.map((item): SlotState["areas"][number] => {
    if (!item || typeof item !== "object") throw new ValidationError("作業場所の形式が正しくありません");
    const area = item as Record<string, unknown>;
    const id = cleanId(area.id);
    const name = isFixedAreaId(id) ? specialAreaName(id) : cleanName(area.name, 40);
    if (!id || !name) throw new ValidationError("作業場所の名前を入力してください");
    if (areaIds.has(id)) throw new ValidationError("作業場所が重複しています");
    areaIds.add(id);
    const workType = area.workType;
    if (workType !== undefined && workType !== "" && workType !== "就労" && workType !== "支援") {
      throw new ValidationError("就労種別を確認してください");
    }
    const free = isFreeBox({ id, free: area.free === true });
    const timeStart = Number.isInteger(area.timeStart) ? Number(area.timeStart) : null;
    const timeEnd = Number.isInteger(area.timeEnd) ? Number(area.timeEnd) : null;
    return {
      workType,
      id,
      name,
      tanto: cleanText(area.tanto ?? "", 200).trim(),
      people: timedList(area.people ?? [], name, free ? 1 : 80, count),
      staff: timedList(area.staff ?? [], `${name}の職員`, 40, count),
      ...(free ? { free: true, x: clampPercent(area.x), y: clampPercent(area.y) } : {}),
      ...(timeStart != null || timeEnd != null ? { timeStart, timeEnd } : {}),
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
    if (note.staff != null) {
      if (!Array.isArray(note.staff) || note.staff.length > 40) throw new ValidationError("メモの職員が多すぎます");
      for (const person of note.staff) {
        if (!person || typeof person !== "object" || (person as { kind?: unknown }).kind !== "staff") {
          throw new ValidationError("メモには職員だけを選べます");
        }
      }
    }
    const cleaned = {
      id,
      label,
      value: cleanText(note.value ?? "", 200).trim(),
      ...(note.staff == null ? {} : { staff: readNoteStaff(note.staff) }),
    };
    return staff.length ? migrateNote(cleaned, staff) : cleaned;
  });
  const seats: SlotState["seats"] = {};
  const rawSeats = row.seats && typeof row.seats === "object" ? (row.seats as Record<string, unknown>) : {};
  for (const table of settings.tables) {
    for (const seat of table.seats) {
      const key = `${table.id}:${seat}`;
      seats[key] = timedList(rawSeats[key] ?? [], key, 16, count);
    }
  }
  const seatWorks = readSeatWorks(
    {
      seatWorks: row.seatWorks as SlotState["seatWorks"],
      tableWorks: (row.tableWorks ?? row.tableWork) as SlotState["tableWorks"],
    },
    settings,
  );
  const slot = alignSlot(
    {
      attendance,
      seats,
      seatWorks,
      areas: ensureSpecialAreas(areas),
      staffOnDuty,
      duties,
      notes,
      memo,
      timed: row.timed as SlotState["timed"],
    },
    settings,
    count,
  );
  const bookings = [];
  for (const [key, people] of Object.entries(slot.seats)) {
    for (const person of people) {
      bookings.push({
        personId: person.id,
        place: `seat:${key}`,
        exclusive: true,
        start: person.start,
        end: person.end,
        label: seatCaption(key, settings.tables),
      });
    }
  }
  for (const area of slot.areas) {
    for (const person of area.people) {
      bookings.push({ personId: person.id, place: `area-people:${area.id}`, exclusive: false, start: person.start, end: person.end, label: areaLabel(area) });
    }
    for (const person of area.staff) {
      bookings.push({ personId: person.id, place: `area-staff:${area.id}`, exclusive: false, start: person.start, end: person.end, label: `${areaLabel(area)}（職員）` });
    }
  }
  for (const area of slot.areas) {
    if (isFreeBox(area) && area.people.length > 1) throw new ValidationError("自由配置の枠には1人だけ置けます");
  }
  const conflict = spanConflict(bookings, slot.quarterCount);
  if (conflict) throw new ValidationError(conflict);
  const dutyIssue = dutyConflict(slot);
  if (dutyIssue) throw new ValidationError(dutyIssue);
  return slot;
}

export function validateTemporary(value: unknown, allowedIds?: Set<string>): string[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new ValidationError("臨時出席の形式が正しくありません");
  if (value.length > 300) throw new ValidationError("臨時出席が多すぎます");
  return normalizeTemporaryIds(value, allowedIds);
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

export function validateDailyDuties(input: unknown, previous: DailyDuties, settings: Settings, roster: PersonRow[]): DailyDuties {
  if (input === undefined) return previous;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ValidationError("担当者の形式が正しくありません");
  const options = dutyOptions(roster, settings.managerStaffId);
  function select(role: keyof DailyDuties) {
    const id = (input as Record<string, unknown>)[role];
    if (role === "key" && id === UNASSIGNED_KEY.id) return UNASSIGNED_KEY;
    if (id === previous[role].id) return previous[role];
    const selected = options.find((p) => p.id === id);
    if (!selected) throw new ValidationError("この拠点の職員から担当者を1人選んでください");
    return selected;
  }
  return { support: select("support"), key: select("key") };
}
