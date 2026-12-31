import { weekdayLabels } from "./dates";
import { asRecord } from "./json";
import { cleanName, cleanText } from "./validate";

export const DUTY_WEEKDAYS = ["1", "2", "3", "4", "5"] as const;
export type DutyWeekday = (typeof DUTY_WEEKDAYS)[number];

export const DUTY_STATUS_OPTIONS = ["出勤（正）", "出勤（パ）", "出勤（外）", "休み（パ）"] as const;

export type StaffDutyDay = {
  status: string;
  start: string;
  end: string;
  // Exact weekday-slot membership when start/end alone would not round-trip.
  slots?: string[];
};

export type StaffWeekDuty = Record<DutyWeekday, StaffDutyDay>;

export type StaffDutyImport = {
  name: string;
  days: StaffWeekDuty;
};

export function emptyDutyDay(): StaffDutyDay {
  return { status: "", start: "", end: "" };
}

export function emptyWeekDuty(): StaffWeekDuty {
  return {
    "1": emptyDutyDay(),
    "2": emptyDutyDay(),
    "3": emptyDutyDay(),
    "4": emptyDutyDay(),
    "5": emptyDutyDay(),
  };
}

export function hasRecordedDuty(duty: StaffWeekDuty | null | undefined): boolean {
  if (!duty) return false;
  return DUTY_WEEKDAYS.some((weekday) => {
    const day = duty[weekday];
    return Boolean(day.status || day.start || day.end);
  });
}

export function normalizeDutyTime(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value === "number" && Number.isFinite(value)) return timeFromExcelNumber(value);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatHm(value.getUTCHours(), value.getUTCMinutes());
  }
  if (typeof value !== "string") return "";
  const text = asciiDigits(value)
    .replace(/\u3000/g, " ")
    .replace(/[：]/g, ":")
    .replace(/時/g, ":")
    .replace(/分/g, "")
    .trim();
  if (!text) return "";
  const hm = text.match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?$/);
  if (hm) return validHm(Number(hm[1]), Number(hm[2]));
  const compact = text.match(/^(\d{3,4})$/);
  if (compact) {
    const raw = compact[1].padStart(4, "0");
    return validHm(Number(raw.slice(0, 2)), Number(raw.slice(2)));
  }
  return "";
}

export function normalizeDutyStatus(value: unknown): string {
  if (typeof value !== "string") return "";
  return cleanText(value.replace(/\u3000/g, " "), 40).replace(/\s+/g, " ").trim();
}

export function normalizeDutyDay(value: unknown): StaffDutyDay {
  const record = asRecord(value);
  const day: StaffDutyDay = {
    status: normalizeDutyStatus(record.status),
    start: normalizeDutyTime(record.start),
    end: normalizeDutyTime(record.end),
  };
  const slots = normalizeDutySlots(record.slots);
  if (slots) day.slots = slots;
  return day;
}

export function normalizeDutySlots(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (!id || id.length > 40 || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length >= 24) break;
  }
  return ids.length > 0 ? ids : undefined;
}

export function normalizeWeekDuty(value: unknown): StaffWeekDuty {
  const record = asRecord(value);
  const duty = emptyWeekDuty();
  for (const weekday of DUTY_WEEKDAYS) {
    if (record[weekday] == null) continue;
    duty[weekday] = normalizeDutyDay(record[weekday]);
  }
  return duty;
}

export function sanitizeStaffDuties(value: unknown): StaffDutyImport[] {
  if (!Array.isArray(value)) return [];
  const duties: StaffDutyImport[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const record = asRecord(item);
    const name = cleanName(typeof record.name === "string" ? record.name.replace(/\u3000/g, " ") : "");
    if (!name || seen.has(name)) continue;
    seen.add(name);
    duties.push({ name, days: normalizeWeekDuty(record.days) });
    if (duties.length >= 100) break;
  }
  return duties;
}

export function dutyDayLabel(day: StaffDutyDay): string {
  if (!day.status && !day.start && !day.end) return "勤務なし";
  const time = day.start || day.end ? `${day.start || "—"}–${day.end || "—"}` : "";
  return [day.status, time].filter(Boolean).join(" ");
}

export function weekdayDutyLabel(weekday: DutyWeekday): string {
  return `${weekdayLabels[weekday] ?? weekday}曜`;
}

function timeFromExcelNumber(value: number): string {
  if (value < 0) return "";
  const fraction = value >= 1 ? value % 1 : value;
  if (value >= 1 && fraction === 0 && value < 24) return validHm(value, 0);
  const total = Math.round(fraction * 24 * 60);
  const hours = Math.floor(total / 60) % 24;
  const minutes = total % 60;
  return formatHm(hours, minutes);
}

function validHm(hour: number, minute: number): string {
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return "";
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return "";
  return formatHm(hour, minute);
}

function formatHm(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function asciiDigits(text: string): string {
  return text.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}
