import { DUTY_WEEKDAYS, emptyDutyDay, emptyWeekDuty, type DutyWeekday, type StaffDutyDay, type StaffWeekDuty } from "./staff-duty";
import { emptySchedule } from "./schedule";
import type { PersonRow, ScheduleData, SlotConfig } from "./types";

const DEFAULT_WORK_STATUS = "出勤（正）";
const DEFAULT_REST_STATUS = "休み（パ）";

export function isRestStatus(status: string): boolean {
  return status.includes("休み");
}

export function isBlankDutyDay(day: StaffDutyDay): boolean {
  return !day.status && !day.start && !day.end && !(day.slots && day.slots.length > 0);
}

export function isOffDutyDay(day: StaffDutyDay): boolean {
  return isBlankDutyDay(day) || isRestStatus(day.status);
}

export function slotRangeMinutes(label: string): { start: number; end: number } | null {
  const match = label.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)\s*[-–—〜～~]\s*([01]?\d|2[0-3]|24):([0-5]\d)$/);
  if (!match) return null;
  const start = Number(match[1]) * 60 + Number(match[2]);
  const end = Number(match[3]) * 60 + Number(match[4]);
  if (end <= start || end > 24 * 60) return null;
  return { start, end };
}

export function dutyTimeMinutes(value: string): number | null {
  const match = value.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function dutyOverlapsSlot(day: StaffDutyDay, slot: SlotConfig): boolean {
  const range = slotRangeMinutes(slot.label);
  if (!range) return false;
  const start = day.start ? dutyTimeMinutes(day.start) : 0;
  const end = day.end ? dutyTimeMinutes(day.end) : 24 * 60;
  if (start == null || end == null || start >= end) return false;
  return start < range.end && end > range.start;
}

export function slotsForDutyDay(day: StaffDutyDay, slots: SlotConfig[]): string[] {
  if (isOffDutyDay(day)) return [];
  const known = new Set(slots.map((slot) => slot.id));
  if (day.slots && day.slots.length > 0) {
    return slots.map((slot) => slot.id).filter((id) => day.slots?.includes(id) && known.has(id));
  }
  if (!day.start && !day.end) return slots.map((slot) => slot.id);
  return slots.filter((slot) => dutyOverlapsSlot(day, slot)).map((slot) => slot.id);
}

export function sameSlotIds(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const other = new Set(right);
  return left.every((id) => other.has(id));
}

export function scheduleFromStaff(
  people: Pick<PersonRow, "id" | "kind" | "active" | "duty">[],
  slots: SlotConfig[],
): ScheduleData {
  const schedule = emptySchedule();
  const staff = people.filter((person) => person.kind === "staff" && person.active);
  for (const weekday of DUTY_WEEKDAYS) {
    for (const slot of slots) {
      schedule.days[weekday][slot.id] = staff
        .filter((person) => slotsForDutyDay(person.duty?.[weekday] ?? emptyDutyDay(), slots).includes(slot.id))
        .map((person) => person.id);
    }
  }
  return schedule;
}

export function dutyDayFromSlots(previous: StaffDutyDay, selected: string[], slots: SlotConfig[]): StaffDutyDay {
  const ordered = slots.map((slot) => slot.id).filter((id) => selected.includes(id));
  if (sameSlotIds(slotsForDutyDay(previous, slots), ordered)) {
    return copyDutyDay(previous);
  }
  if (ordered.length === 0) {
    return {
      status: isRestStatus(previous.status) ? previous.status : DEFAULT_REST_STATUS,
      start: "",
      end: "",
    };
  }
  const status = previous.status && !isRestStatus(previous.status) ? previous.status : DEFAULT_WORK_STATUS;
  if (ordered.length === slots.length) {
    return { status, start: "", end: "" };
  }
  const first = slots.find((slot) => slot.id === ordered[0]);
  const last = slots.find((slot) => slot.id === ordered[ordered.length - 1]);
  const firstRange = first ? slotRangeMinutes(first.label) : null;
  const lastRange = last ? slotRangeMinutes(last.label) : null;
  const start = firstRange ? minutesToHm(firstRange.start) : "";
  const end = lastRange ? minutesToHm(lastRange.end) : "";
  const spanned: StaffDutyDay = { status, start, end };
  if (sameSlotIds(slotsForDutyDay(spanned, slots), ordered)) return spanned;
  return { status, start, end, slots: ordered };
}

export function applyStaffSchedule(
  people: Pick<PersonRow, "id" | "kind" | "active" | "duty">[],
  schedule: ScheduleData,
  slots: SlotConfig[],
): Map<string, StaffWeekDuty> {
  const changed = new Map<string, StaffWeekDuty>();
  for (const person of people) {
    if (person.kind !== "staff" || !person.active) continue;
    const current = person.duty ?? emptyWeekDuty();
    const next = emptyWeekDuty();
    let dirty = false;
    for (const weekday of DUTY_WEEKDAYS) {
      const selected = selectedSlots(schedule, weekday, person.id, slots);
      const updated = dutyDayFromSlots(current[weekday], selected, slots);
      next[weekday] = updated;
      if (!sameDutyDay(current[weekday], updated)) dirty = true;
    }
    if (dirty) changed.set(person.id, next);
  }
  return changed;
}

export function encodeDutySlots(slots: string[] | undefined): string {
  if (!slots || slots.length === 0) return "";
  return JSON.stringify(slots);
}

export function decodeDutySlots(value: unknown): string[] | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    const ids = parsed.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= 40);
    return ids.length > 0 ? ids : undefined;
  } catch {
    return undefined;
  }
}

function selectedSlots(schedule: ScheduleData, weekday: DutyWeekday, staffId: string, slots: SlotConfig[]): string[] {
  return slots
    .filter((slot) => (schedule.days[weekday]?.[slot.id] ?? []).includes(staffId))
    .map((slot) => slot.id);
}

function copyDutyDay(day: StaffDutyDay): StaffDutyDay {
  return day.slots && day.slots.length > 0
    ? { status: day.status, start: day.start, end: day.end, slots: [...day.slots] }
    : { status: day.status, start: day.start, end: day.end };
}

function sameDutyDay(left: StaffDutyDay, right: StaffDutyDay): boolean {
  return (
    left.status === right.status &&
    left.start === right.start &&
    left.end === right.end &&
    sameSlotIds(left.slots ?? [], right.slots ?? [])
  );
}

function minutesToHm(total: number): string {
  const hour = Math.floor(total / 60);
  const minute = total % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
