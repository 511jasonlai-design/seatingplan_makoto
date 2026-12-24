import type { PersonRef, ScheduleData, SlotState } from "./types";

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export function scheduledUserIds(schedule: ScheduleData | null | undefined, weekday: number | null): Set<string> {
  const ids = new Set<string>();
  if (!weekday || !schedule) return ids;
  const day = schedule.days[String(weekday)] ?? {};
  for (const list of Object.values(day)) {
    if (!Array.isArray(list)) continue;
    for (const id of list) if (typeof id === "string") ids.add(id);
  }
  return ids;
}

export function normalizeTemporaryIds(value: unknown, allowedIds?: Set<string>): string[] {
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !ID_RE.test(item) || ids.includes(item)) continue;
    if (allowedIds && !allowedIds.has(item)) continue;
    ids.push(item);
    if (ids.length >= 300) break;
  }
  return ids;
}

export function temporaryPeople(
  ids: string[],
  roster: PersonRef[],
  scheduled: Set<string>,
): PersonRef[] {
  const byId = new Map(roster.filter((person) => person.kind === "user").map((person) => [person.id, person]));
  const people: PersonRef[] = [];
  for (const id of ids) {
    if (scheduled.has(id)) continue;
    const person = byId.get(id);
    if (!person || people.some((row) => row.id === person.id)) continue;
    people.push({ ...person });
  }
  return people;
}

export function applyTemporaryToSlot(slot: SlotState, people: PersonRef[]): SlotState {
  if (people.length === 0) return slot;
  const attendance = [...slot.attendance];
  let changed = false;
  for (const person of people) {
    if (attendance.some((row) => row.id === person.id)) continue;
    if (slot.absent.some((row) => row.id === person.id)) continue;
    attendance.push({ ...person });
    changed = true;
  }
  return changed ? { ...slot, attendance } : slot;
}

export function applyTemporaryToSlots(
  slots: Record<string, SlotState>,
  people: PersonRef[],
): Record<string, SlotState> {
  if (people.length === 0) return slots;
  const next: Record<string, SlotState> = {};
  for (const [id, slot] of Object.entries(slots)) next[id] = applyTemporaryToSlot(slot, people);
  return next;
}

export function temporaryCandidates(
  roster: PersonRef[],
  attendingIds: Iterable<string>,
  scheduled: Set<string>,
): PersonRef[] {
  const attending = new Set(attendingIds);
  return roster.filter(
    (person) => person.kind === "user" && !scheduled.has(person.id) && !attending.has(person.id),
  );
}

export function isTemporaryAttendee(
  person: PersonRef,
  scheduled: Set<string>,
  temporaryIds: Iterable<string>,
  weekday: number | null,
): boolean {
  if (person.kind !== "user") return false;
  if ([...temporaryIds].includes(person.id)) return true;
  return Boolean(weekday) && !scheduled.has(person.id);
}

export function addTemporaryToSlots(
  slots: Record<string, SlotState>,
  people: PersonRef[],
): Record<string, SlotState> {
  const next: Record<string, SlotState> = {};
  for (const [id, slot] of Object.entries(slots)) {
    const attendance = [...slot.attendance];
    const absent = slot.absent.filter((person) => !people.some((row) => row.id === person.id));
    for (const person of people) {
      if (!attendance.some((row) => row.id === person.id)) attendance.push({ ...person });
    }
    next[id] = { ...slot, attendance, absent };
  }
  return next;
}

export function removeTemporaryFromSlot(slot: SlotState, id: string): SlotState {
  const drop = <T extends PersonRef>(list: T[]) => list.filter((person) => person.id !== id);
  const seats = { ...slot.seats };
  for (const key of Object.keys(seats)) seats[key] = drop(seats[key] ?? []);
  return {
    ...slot,
    attendance: drop(slot.attendance),
    absent: drop(slot.absent),
    consultation: drop(slot.consultation),
    seats,
    areas: slot.areas.map((area) => ({
      ...area,
      people: drop(area.people),
      staff: drop(area.staff),
    })),
  };
}

export function removeTemporaryFromSlots(
  slots: Record<string, SlotState>,
  id: string,
): Record<string, SlotState> {
  const next: Record<string, SlotState> = {};
  for (const [slotId, slot] of Object.entries(slots)) next[slotId] = removeTemporaryFromSlot(slot, id);
  return next;
}
