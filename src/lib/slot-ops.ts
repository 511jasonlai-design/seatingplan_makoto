import { coverage, firstSharedGap, isFullSpan, quarterCountFor, spanConflict, spanLabel, type SpanBooking } from "./quarter";
import { readSeatWorks } from "./seat-work";
import { dutyBlockMessage, emptyDuties, readDuties } from "./duties";
import { noteHasContent } from "./note-text";
import { ensureSlotSpecialAreas, ensureSpecialAreas, isMonitoringAreaId, isSpecialAreaId, MONITORING_AREA_ID } from "./special-areas";
import type {
  PersonRef,
  PlaceTarget,
  Placement,
  ScheduleData,
  Settings,
  SlotState,
  TableConfig,
  TimedPerson,
  WorkArea,
} from "./types";

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function seatKey(tableId: string, seat: number): string {
  return `${tableId}:${seat}`;
}

export function asPerson(person: PersonRef): PersonRef {
  return { id: person.id, name: person.name, number: person.number, kind: person.kind };
}

export function timedPerson(person: PersonRef, count: number, start = 0, end = count): TimedPerson {
  return { ...asPerson(person), start, end };
}

function hasId(list: PersonRef[], id: string): boolean {
  return list.some((person) => person.id === id);
}

function withoutId<T extends PersonRef>(list: T[], id: string): T[] {
  return list.filter((person) => person.id !== id);
}

function pushUnique(list: PersonRef[], person: PersonRef): void {
  if (!hasId(list, person.id)) list.push(asPerson(person));
}

function pushTimed(list: TimedPerson[], person: PersonRef, count: number): void {
  if (!hasId(list, person.id)) list.push(timedPerson(person, count));
}

export function companyFields(area: Pick<WorkArea, "name" | "workType">) {
  const suffix = area.workType === undefined && /^(.+?)\s*(?:（(就労|支援)）|\((就労|支援)\))\s*$/.exec(area.name);
  if (suffix && suffix[1].trim()) {
    const workType = suffix[2] || suffix[3];
    if (workType === "就労" || workType === "支援") return { name: suffix[1].trim(), workType } as const;
  }
  return { name: area.name, workType: area.workType ?? "" } as const;
}

export function areaLabel(area: WorkArea) {
  return area.workType ? `${area.name}（${area.workType}）` : area.name;
}

export function workAssignments(slots: Record<string, SlotState>, exclude?: string) {
  const groups = { 就労: new Set<string>(), 支援: new Set<string>() };
  for (const [id, slot] of Object.entries(slots)) {
    if (id === exclude) continue;
    for (const area of slot.areas) {
      if (!area.workType) continue;
      for (const person of area.people) if (person.kind !== "staff") groups[area.workType].add(person.id);
    }
  }
  return groups;
}

type WorkGroups = ReturnType<typeof workAssignments>;

function workTypeFor(groups: WorkGroups, id: string): WorkArea["workType"] {
  return groups.支援.has(id) ? "支援" : groups.就労.has(id) ? "就労" : "";
}

export function attendanceWork(here: WorkGroups, other: WorkGroups, id: string) {
  const currentType = workTypeFor(here, id);
  const otherType = workTypeFor(other, id);
  return {
    workType: currentType || otherType,
    otherType,
    mixed: (here.就労.has(id) && other.支援.has(id)) || (here.支援.has(id) && other.就労.has(id)),
  };
}

export function dailyWorkers(slots: Record<string, SlotState>) {
  return workAssignments(slots).就労.size;
}

export function workConflict(
  slots: Record<string, SlotState>,
  changed?: string,
  previous?: Record<string, SlotState>,
) {
  const assignments = workAssignments(slots);
  for (const [id, slot] of Object.entries(slots)) {
    if (changed && id !== changed) continue;
    for (const area of slot.areas) {
      if (!area.workType) continue;
      const opposite = area.workType === "就労" ? "支援" : "就労";
      const before = previous?.[id]?.areas.find((a) => a.id === area.id && a.workType === area.workType);
      const person = area.people.find(
        (p) =>
          p.kind !== "staff" &&
          assignments[opposite].has(p.id) &&
          !before?.people.some((old) => old.kind !== "staff" && old.id === p.id),
      );
      if (person) return `${person.name}さんは同日の「${opposite}」に配置済みです。「${area.workType}」には配置できません。`;
    }
  }
  return "";
}

export const WORKER_LIMIT = 20;

export function printError(count: number) {
  return count > WORKER_LIMIT ? `印刷NG：施設外就労人数が${count}人です。${WORKER_LIMIT}人以下にしてください。` : "";
}

function areaById(slot: SlotState, id: string): WorkArea | undefined {
  return slot.areas.find((area) => area.id === id);
}

export function locate(slot: SlotState, id: string): Placement | null {
  for (const [key, people] of Object.entries(slot.seats)) {
    if (people.some((person) => person.id === id)) return { type: "seat", key };
  }
  for (const area of slot.areas) {
    if (area.people.some((person) => person.id === id)) return { type: "area-people", areaId: area.id };
    if (area.staff.some((person) => person.id === id)) return { type: "area-staff", areaId: area.id };
  }
  if (slot.consultation.some((person) => person.id === id)) return { type: "consult" };
  if (slot.absent.some((person) => person.id === id)) return { type: "absent" };
  return null;
}

function placeList(slot: SlotState, place: PlaceTarget): TimedPerson[] | null {
  if (place.type === "seat") return slot.seats[place.key] ?? null;
  if (place.type === "consult") return slot.consultation;
  const area = areaById(slot, place.areaId);
  if (!area) return null;
  return place.type === "area-people" ? area.people : area.staff;
}

function samePlace(current: Placement | null, to: Placement): boolean {
  if (to.type === "tanto") return false;
  if (!current) return to.type === "pool" || to.type === "duty";
  if (current.type !== to.type) return false;
  if (current.type === "seat" && to.type === "seat") return current.key === to.key;
  if (
    (current.type === "area-people" || current.type === "area-staff") &&
    (to.type === "area-people" || to.type === "area-staff")
  ) {
    return current.type === to.type && current.areaId === to.areaId;
  }
  return true;
}

function inMonitoring(slot: SlotState, id: string): boolean {
  const area = areaById(slot, MONITORING_AREA_ID);
  return Boolean(area && (area.people.some((person) => person.id === id) || area.staff.some((person) => person.id === id)));
}

function takeOut(slot: SlotState, id: string, keepMonitoring = false): Placement | null {
  const where = locate(slot, id);
  for (const key of Object.keys(slot.seats)) slot.seats[key] = withoutId(slot.seats[key], id);
  for (const area of slot.areas) {
    if (keepMonitoring && isMonitoringAreaId(area.id)) continue;
    area.people = withoutId(area.people, id);
    area.staff = withoutId(area.staff, id);
  }
  slot.consultation = withoutId(slot.consultation, id);
  slot.absent = withoutId(slot.absent, id);
  return where;
}

function removeSpan(slot: SlotState, id: string, place: PlaceTarget, start: number): void {
  const list = placeList(slot, place);
  if (!list) return;
  const index = list.findIndex((person) => person.id === id && person.start === start);
  if (index >= 0) list.splice(index, 1);
}

function ensureActive(slot: SlotState, person: PersonRef): void {
  slot.absent = withoutId(slot.absent, person.id);
  if (person.kind === "staff") {
    slot.attendance = withoutId(slot.attendance, person.id);
    pushUnique(slot.staffOnDuty, person);
  } else {
    slot.staffOnDuty = withoutId(slot.staffOnDuty, person.id);
    pushUnique(slot.attendance, person);
  }
}

function parkOccupant(slot: SlotState, occupant: PersonRef, from: Placement | null): void {
  const count = slot.quarterCount;
  if (from?.type === "seat") {
    slot.seats[from.key] = [timedPerson(occupant, count)];
    ensureActive(slot, occupant);
    return;
  }
  if (from?.type === "area-people") {
    const area = areaById(slot, from.areaId);
    if (area) pushTimed(area.people, occupant, count);
    ensureActive(slot, occupant);
    return;
  }
  if (from?.type === "area-staff") {
    const area = areaById(slot, from.areaId);
    if (area) {
      if (occupant.kind === "staff") pushTimed(area.staff, occupant, count);
      else pushTimed(area.people, occupant, count);
    }
    ensureActive(slot, occupant);
    return;
  }
  if (from?.type === "consult") {
    pushTimed(slot.consultation, occupant, count);
    ensureActive(slot, occupant);
    return;
  }
  if (from?.type === "absent") {
    slot.attendance = withoutId(slot.attendance, occupant.id);
    slot.staffOnDuty = withoutId(slot.staffOnDuty, occupant.id);
    pushUnique(slot.absent, occupant);
    return;
  }
  if (occupant.kind === "staff") pushUnique(slot.staffOnDuty, occupant);
  else {
    slot.absent = withoutId(slot.absent, occupant.id);
    pushUnique(slot.attendance, occupant);
  }
}

export function movePerson(slot: SlotState, person: PersonRef, to: Placement): SlotState {
  if (to.type === "duty" && person.kind !== "staff") return slot;
  if (to.type === "absent" && person.kind === "staff") return slot;
  if (person.kind === "staff" && to.type !== "pool" && to.type !== "duty" && dutyBlockMessage(slot, person)) return slot;

  let target = to;
  if (target.type === "area-staff" && person.kind !== "staff") {
    target = { type: "area-people", areaId: target.areaId };
  }

  const current = locate(slot, person.id);
  if ((target.type === "area-people" || target.type === "area-staff") && isMonitoringAreaId(target.areaId) && inMonitoring(slot, person.id)) {
    return slot;
  }
  if (samePlace(current, target) && !((target.type === "area-people" || target.type === "area-staff") && isMonitoringAreaId(target.areaId))) {
    return slot;
  }

  if (target.type === "tanto") {
    const area = areaById(slot, target.areaId);
    if (!area) return slot;
    const name = person.name.trim();
    if (!name || area.tanto.includes(name)) return slot;
    const next = clone(slot);
    const nextArea = areaById(next, area.id);
    if (!nextArea) return slot;
    nextArea.tanto = nextArea.tanto.trim() ? `${nextArea.tanto.trim()} ${name}` : name;
    return next;
  }

  if (target.type === "seat" && !(target.key in slot.seats)) return slot;
  if ((target.type === "area-people" || target.type === "area-staff") && !areaById(slot, target.areaId)) {
    return slot;
  }

  const next = clone(slot);
  const monitoringTarget = (target.type === "area-people" || target.type === "area-staff") && isMonitoringAreaId(target.areaId);
  const from = monitoringTarget ? locate(next, person.id) : takeOut(next, person.id, target.type !== "pool" && target.type !== "duty" && target.type !== "absent");

  if (target.type === "pool" || target.type === "duty") {
    if (person.kind === "staff") {
      next.attendance = withoutId(next.attendance, person.id);
      pushUnique(next.staffOnDuty, person);
    } else {
      next.absent = withoutId(next.absent, person.id);
      pushUnique(next.attendance, person);
    }
    return next;
  }

  if (target.type === "absent") {
    next.attendance = withoutId(next.attendance, person.id);
    next.staffOnDuty = withoutId(next.staffOnDuty, person.id);
    pushUnique(next.absent, person);
    return next;
  }

  if (target.type === "seat") {
    const remaining = next.seats[target.key].filter((row) => row.id !== person.id);
    if (remaining.length === 1 && isFullSpan(remaining[0].start, remaining[0].end, next.quarterCount)) {
      takeOut(next, remaining[0].id, true);
      parkOccupant(next, remaining[0], from);
    }
    next.seats[target.key] = [timedPerson(person, next.quarterCount)];
    ensureActive(next, person);
    return next;
  }

  if (target.type === "consult") {
    pushTimed(next.consultation, person, next.quarterCount);
    ensureActive(next, person);
    return next;
  }

  if (target.type === "area-people" || target.type === "area-staff") {
    const area = areaById(next, target.areaId);
    if (!area) return slot;
    if (target.type === "area-people") pushTimed(area.people, person, next.quarterCount);
    else pushTimed(area.staff, person, next.quarterCount);
    ensureActive(next, person);
    return next;
  }

  return slot;
}

function bookingsOf(slot: SlotState, tables: TableConfig[] = []): SpanBooking[] {
  const rows: SpanBooking[] = [];
  for (const [key, people] of Object.entries(slot.seats)) {
    for (const person of people) {
      rows.push({
        personId: person.id,
        place: `seat:${key}`,
        exclusive: true,
        start: person.start,
        end: person.end,
        label: seatCaption(key, tables),
      });
    }
  }
  for (const area of slot.areas) {
    for (const person of area.people) {
      rows.push({
        personId: person.id,
        place: `area-people:${area.id}`,
        exclusive: false,
        start: person.start,
        end: person.end,
        label: areaLabel(area),
      });
    }
    for (const person of area.staff) {
      rows.push({
        personId: person.id,
        place: `area-staff:${area.id}`,
        exclusive: false,
        start: person.start,
        end: person.end,
        label: `${areaLabel(area)}（職員）`,
      });
    }
  }
  for (const person of slot.consultation) {
    rows.push({
      personId: person.id,
      place: "consult",
      exclusive: false,
      start: person.start,
      end: person.end,
      label: "相談",
    });
  }
  return rows;
}

export function personSpans(slot: SlotState, id: string, scope: "all" | "chart" | "monitoring" = "all"): TimedPerson[] {
  const rows: TimedPerson[] = [];
  if (scope !== "monitoring") {
    for (const people of Object.values(slot.seats)) for (const person of people) if (person.id === id) rows.push(person);
  }
  for (const area of slot.areas) {
    const monitoring = isMonitoringAreaId(area.id);
    if (scope === "chart" && monitoring) continue;
    if (scope === "monitoring" && !monitoring) continue;
    for (const person of area.people) if (person.id === id) rows.push(person);
    for (const person of area.staff) if (person.id === id) rows.push(person);
  }
  if (scope !== "monitoring") {
    for (const person of slot.consultation) if (person.id === id) rows.push(person);
  }
  return rows;
}

export function placementCoverage(slot: SlotState, id: string) {
  return coverage(personSpans(slot, id), slot.quarterCount);
}

function asTarget(to: Placement, person: PersonRef): PlaceTarget | null {
  if (to.type === "seat") return { type: "seat", key: to.key };
  if (to.type === "consult") return { type: "consult" };
  if (to.type === "area-people") return { type: "area-people", areaId: to.areaId };
  if (to.type === "area-staff") {
    return person.kind === "staff" ? { type: "area-staff", areaId: to.areaId } : { type: "area-people", areaId: to.areaId };
  }
  return null;
}

function addSpan(slot: SlotState, person: PersonRef, place: PlaceTarget, start: number, end: number, tables: TableConfig[]) {
  const list = placeList(slot, place);
  if (!list) return { slot, error: "置き場所が見つかりません。" };
  const next = clone(slot);
  const target = placeList(next, place);
  if (!target) return { slot, error: "置き場所が見つかりません。" };
  target.push({ ...asPerson(person), start, end });
  ensureActive(next, person);
  const error = spanConflict(bookingsOf(next, tables), next.quarterCount);
  return error ? { slot, error } : { slot: next, error: "" };
}

export function assignPerson(
  slot: SlotState,
  person: PersonRef,
  to: Placement,
  tables: TableConfig[] = [],
): { slot: SlotState; error: string } {
  if (to.type === "duty" && person.kind !== "staff") return { slot, error: "" };
  if (to.type === "absent" && person.kind === "staff") return { slot, error: "" };
  if (person.kind === "staff" && to.type !== "pool" && to.type !== "duty") {
    const blocked = dutyBlockMessage(slot, person);
    if (blocked) return { slot, error: blocked };
  }
  if (to.type === "pool" || to.type === "duty" || to.type === "absent" || to.type === "tanto") {
    const next = movePerson(slot, person, to);
    if (to.type === "tanto" && next === slot && dutyBlockMessage(slot, person)) {
      return { slot, error: dutyBlockMessage(slot, person) };
    }
    return { slot: next, error: "" };
  }
  const place = asTarget(to, person);
  if (!place) return { slot, error: "" };
  const count = slot.quarterCount;
  const monitoring = (place.type === "area-people" || place.type === "area-staff") && isMonitoringAreaId(place.areaId);
  const spans = personSpans(slot, person.id, monitoring ? "monitoring" : "chart");
  const empty = coverage(spans, count) === "none";
  if (place.type === "seat") {
    if (!(place.key in slot.seats)) return { slot, error: "座席が見つかりません。" };
    const occupants = slot.seats[place.key];
    const fullSingle = occupants.length === 1 && isFullSpan(occupants[0].start, occupants[0].end, count);
    if (empty && (occupants.length === 0 || fullSingle)) return { slot: movePerson(slot, person, place), error: "" };
    const gap = firstSharedGap(occupants, spans, count);
    if (gap.start >= gap.end) return { slot, error: "その時間に空いている枠がありません。" };
    return addSpan(slot, person, place, gap.start, gap.end, tables);
  }
  if ((place.type === "area-people" || place.type === "area-staff") && !areaById(slot, place.areaId)) {
    return { slot, error: "作業場所が見つかりません。" };
  }
  if (monitoring) {
    if (empty) return addSpan(slot, person, place, 0, count, tables);
    const gap = firstSharedGap([], spans, count);
    if (gap.start >= gap.end) return { slot, error: "その時間に空いている枠がありません。" };
    return addSpan(slot, person, place, gap.start, gap.end, tables);
  }
  if (empty) return { slot: movePerson(slot, person, place), error: "" };
  const gap = firstSharedGap([], spans, count);
  if (gap.start >= gap.end) return { slot, error: "その時間に空いている枠がありません。" };
  return addSpan(slot, person, place, gap.start, gap.end, tables);
}

export function sameTarget(a: PlaceTarget | null | undefined, b: PlaceTarget | null | undefined): boolean {
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === "seat" && b.type === "seat") return a.key === b.key;
  if (a.type === "consult" && b.type === "consult") return true;
  if ((a.type === "area-people" || a.type === "area-staff") && (b.type === "area-people" || b.type === "area-staff")) {
    return a.areaId === b.areaId;
  }
  return false;
}

export function previewSpan(edit: {
  origin: { place: PlaceTarget; start: number };
  start: number;
  end: number;
  target: PlaceTarget | null;
  split: number;
}): { place: PlaceTarget; start: number; end: number }[] {
  const origin = edit.origin.place;
  if (!edit.target || sameTarget(edit.target, origin)) {
    return [{ place: origin, start: edit.start, end: edit.end }];
  }
  const split = Math.min(Math.max(edit.split, edit.start), edit.end);
  if (split <= edit.start) return [{ place: edit.target, start: edit.start, end: edit.end }];
  if (split >= edit.end) return [{ place: origin, start: edit.start, end: edit.end }];
  return [
    { place: origin, start: edit.start, end: split },
    { place: edit.target, start: split, end: edit.end },
  ];
}

export function applySpanEdit(
  slot: SlotState,
  edit: {
    person: PersonRef;
    origin: { place: PlaceTarget; start: number };
    start: number;
    end: number;
    target: PlaceTarget | null;
    split: number;
  },
  tables: TableConfig[] = [],
): { slot: SlotState; error: string } {
  const next = clone(slot);
  removeSpan(next, edit.person.id, edit.origin.place, edit.origin.start);
  for (const piece of previewSpan(edit)) {
    const list = placeList(next, piece.place);
    if (list) list.push({ ...asPerson(edit.person), start: piece.start, end: piece.end });
  }
  ensureActive(next, edit.person);
  const blocked = edit.person.kind === "staff" ? dutyBlockMessage(next, edit.person) : "";
  if (blocked) return { slot, error: blocked };
  const error = spanConflict(bookingsOf(next, tables), next.quarterCount);
  return error ? { slot, error } : { slot: next, error: "" };
}

export function removeSpanAt(slot: SlotState, id: string, place: PlaceTarget, start: number): SlotState {
  const next = clone(slot);
  removeSpan(next, id, place, start);
  return next;
}

export function seatCaption(key: string, tables: TableConfig[]): string {
  const [tableId, num] = key.split(":");
  const table = tables.find((item) => item.id === tableId);
  return `${table?.label ?? tableId} ${num}番`;
}

export function placeCaption(place: PlaceTarget, slot: SlotState, tables: TableConfig[]): string {
  if (place.type === "seat") return seatCaption(place.key, tables);
  if (place.type === "consult") return "相談";
  const area = areaById(slot, place.areaId);
  const label = area ? areaLabel(area) : "作業場所";
  return place.type === "area-staff" ? `${label}（職員）` : label;
}

export function remapQuarter(slot: SlotState, count: number): SlotState {
  const next = clone(slot);
  next.quarterCount = count;
  const clip = (rows: TimedPerson[]) =>
    rows.flatMap((row) => {
      const start = Math.max(0, Math.min(row.start, count));
      const end = Math.max(start, Math.min(row.end, count));
      return start >= end ? [] : [{ ...row, start, end }];
    });
  for (const key of Object.keys(next.seats)) next.seats[key] = clip(next.seats[key] ?? []);
  for (const area of next.areas) {
    area.people = clip(area.people);
    area.staff = clip(area.staff);
  }
  next.consultation = clip(next.consultation);
  return next;
}

function readTimed(value: unknown, count: number): TimedPerson[] {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : [value];
  const people: TimedPerson[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id.trim() || typeof row.name !== "string") continue;
    if (row.kind !== "user" && row.kind !== "staff" && row.kind !== "guest") continue;
    let start = Number.isInteger(row.start) ? Number(row.start) : 0;
    let end = Number.isInteger(row.end) ? Number(row.end) : count;
    if (start < 0) start = 0;
    if (end > count) end = count;
    if (start >= end) continue;
    people.push({
      id: row.id,
      name: row.name,
      number: typeof row.number === "number" && Number.isFinite(row.number) ? row.number : null,
      kind: row.kind,
      start,
      end,
    });
  }
  return people;
}

function applyLegacyTimed(slot: SlotState, raw: Partial<SlotState> & { timed?: { key: string; id: string; start: number; end: number }[] }) {
  if (!Array.isArray(raw.timed) || raw.timed.length === 0) return;
  const byId = new Map(slot.attendance.map((person) => [person.id, person]));
  for (const row of raw.timed) {
    if (!row || typeof row.key !== "string" || !Object.hasOwn(slot.seats, row.key)) continue;
    const person = byId.get(row.id);
    if (!person) continue;
    if (slot.seats[row.key].some((item) => item.id === person.id && item.start === row.start)) continue;
    slot.seats[row.key].push({ ...asPerson(person), start: row.start, end: row.end });
  }
}

export function emptySlot(settings: Settings, previous?: SlotState | null, quarterCount = 4): SlotState {
  const seats: SlotState["seats"] = {};
  for (const table of settings.tables) {
    for (const seat of table.seats) seats[seatKey(table.id, seat)] = [];
  }
  const areaSource = previous?.areas?.length
    ? previous.areas
    : settings.areas.map((area) => ({ id: area.id, name: area.name, tanto: "", people: [], staff: [] }));
  const noteSource = previous?.notes?.length
    ? previous.notes
    : settings.notes.map((note) => ({ id: note.id, label: note.label, value: "", staff: [] }));
  return ensureSlotSpecialAreas({
    attendance: previous ? clone(previous.attendance) : [],
    seats,
    areas: areaSource.map((area) => ({
      id: area.id,
      ...companyFields(area),
      tanto: "",
      people: [],
      staff: [],
    })),
    consultation: [],
    absent: [],
    staffOnDuty: previous ? clone(previous.staffOnDuty) : [],
    duties: emptyDuties(),
    notes: noteSource.map((note) => ({ id: note.id, label: note.label, value: "", staff: [] })),
    memo: "",
    quarterCount,
    seatWorks: {},
  });
}

export function alignSlot(raw: Partial<SlotState> | null | undefined, settings: Settings, quarterCount = 4): SlotState {
  const base = emptySlot(settings, null, quarterCount);
  if (!raw) return base;
  if (Array.isArray(raw.attendance)) base.attendance = raw.attendance;
  if (Array.isArray(raw.absent)) base.absent = raw.absent;
  if (Array.isArray(raw.staffOnDuty)) base.staffOnDuty = raw.staffOnDuty;
  base.duties = readDuties(raw.duties);
  if (typeof raw.memo === "string") base.memo = raw.memo;
  if (Array.isArray(raw.notes)) base.notes = raw.notes;
  base.consultation = readTimed(raw.consultation, quarterCount);
  if (Array.isArray(raw.areas)) {
    base.areas = ensureSpecialAreas(
      raw.areas.map((area) => ({
        id: area.id,
        ...companyFields(area),
        tanto: typeof area.tanto === "string" ? area.tanto : "",
        people: readTimed(area.people, quarterCount),
        staff: readTimed(area.staff, quarterCount),
      })),
    );
  } else {
    base.areas = ensureSpecialAreas(base.areas);
  }
  const seats: SlotState["seats"] = {};
  const incoming = raw.seats ?? {};
  for (const table of settings.tables) {
    for (const seat of table.seats) {
      const key = seatKey(table.id, seat);
      seats[key] = readTimed((incoming as Record<string, unknown>)[key], quarterCount);
    }
  }
  base.seats = seats;
  base.seatWorks = readSeatWorks(raw, settings);
  base.quarterCount = quarterCount;
  applyLegacyTimed(base, raw);
  return base;
}

export function materializeSlots(stored: unknown, settings: Settings): Record<string, SlotState> {
  const source = stored && typeof stored === "object" ? (stored as Record<string, SlotState>) : {};
  const slots: Record<string, SlotState> = {};
  let previous: SlotState | null = null;
  for (const item of settings.slots) {
    const count = quarterCountFor(item.label);
    const raw = source[item.id];
    if (raw && typeof raw === "object") {
      const aligned = alignSlot(raw, settings, count);
      slots[item.id] = aligned;
      previous = aligned;
    } else {
      const created = emptySlot(settings, previous, count);
      slots[item.id] = created;
      previous = created;
    }
  }
  return slots;
}

export function slotsForDay(
  stored: unknown,
  settings: Settings,
  schedule: ScheduleData | null,
  people: PersonRef[],
  weekday: number | null,
): Record<string, SlotState> {
  const slots = materializeSlots(stored, settings);
  const source = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  const byId = new Map(people.filter((person) => person.kind === "user").map((person) => [person.id, person]));
  const day = weekday && schedule ? schedule.days[String(weekday)] ?? {} : {};
  for (const item of settings.slots) {
    const raw = source[item.id];
    if (raw && typeof raw === "object") continue;
    const ids = Array.isArray(day[item.id]) ? day[item.id] : [];
    const attendance: PersonRef[] = [];
    for (const id of ids) {
      const person = byId.get(id);
      if (!person || attendance.some((row) => row.id === person.id)) continue;
      attendance.push({ ...person });
    }
    slots[item.id] = { ...slots[item.id], attendance };
  }
  return slots;
}

function refreshTimed(list: TimedPerson[], byId: Map<string, PersonRef>, kind: PersonRef["kind"]): TimedPerson[] {
  return list.flatMap((person) => {
    if (person.kind !== kind) return [person];
    const fresh = byId.get(person.id);
    return fresh ? [{ ...person, ...asPerson(fresh) }] : [];
  });
}

export function setAttendance(slot: SlotState, people: PersonRef[]): SlotState {
  const next = clone(slot);
  const byId = new Map(people.map((person) => [person.id, person]));
  next.attendance = people.map((person) => asPerson(person));
  for (const key of Object.keys(next.seats)) next.seats[key] = refreshTimed(next.seats[key], byId, "user");
  for (const area of next.areas) area.people = refreshTimed(area.people, byId, "user");
  next.consultation = refreshTimed(next.consultation, byId, "user");
  next.absent = next.absent.filter((person) => !byId.has(person.id));
  return next;
}

export function setStaffOnDuty(slot: SlotState, people: PersonRef[]): SlotState {
  const next = clone(slot);
  const byId = new Map(people.map((person) => [person.id, person]));
  next.staffOnDuty = people.map((person) => asPerson(person));
  for (const key of Object.keys(next.seats)) next.seats[key] = refreshTimed(next.seats[key], byId, "staff");
  for (const area of next.areas) {
    area.staff = refreshTimed(area.staff, byId, "staff");
    area.people = refreshTimed(area.people, byId, "staff");
  }
  next.consultation = refreshTimed(next.consultation, byId, "staff");
  const duties = next.duties ?? emptyDuties();
  next.duties = {
    reception: duties.reception.filter((person) => byId.has(person.id)).map((person) => asPerson(byId.get(person.id)!)),
    support: duties.support.filter((person) => byId.has(person.id)).map((person) => asPerson(byId.get(person.id)!)),
    transport: duties.transport.filter((person) => byId.has(person.id)).map((person) => asPerson(byId.get(person.id)!)),
  };
  return next;
}

export function assignDuty(slot: SlotState, role: "reception" | "support" | "transport", person: PersonRef): { slot: SlotState; error: string } {
  if (person.kind !== "staff") return { slot, error: "職員だけを選べます。" };
  const duties = slot.duties ?? emptyDuties();
  if (DUTY_TAKEN(duties, person.id)) return { slot, error: `${person.name}さんはすでに受入・サポート・送迎のいずれかに入っています。` };
  if (staffBusy(slot, person)) return { slot, error: `${person.name}さんはこの時間に別の配置があるため、${roleLabel(role)}には入れません。` };
  const next = clone(slot);
  next.duties = readDuties(next.duties);
  next.duties[role] = [...next.duties[role], asPerson(person)];
  if (!next.staffOnDuty.some((item) => item.id === person.id)) next.staffOnDuty.push(asPerson(person));
  return { slot: next, error: "" };
}

export function removeDuty(slot: SlotState, role: "reception" | "support" | "transport", id: string): SlotState {
  const next = clone(slot);
  next.duties = readDuties(next.duties);
  next.duties[role] = next.duties[role].filter((person) => person.id !== id);
  return next;
}

function DUTY_TAKEN(duties: ReturnType<typeof readDuties>, id: string) {
  return duties.reception.some((person) => person.id === id) || duties.support.some((person) => person.id === id) || duties.transport.some((person) => person.id === id);
}

function roleLabel(role: "reception" | "support" | "transport") {
  return role === "reception" ? "受入" : role === "support" ? "サポート" : "送迎";
}

function staffBusy(slot: SlotState, person: PersonRef) {
  if (Object.values(slot.seats).some((people) => people.some((row) => row.id === person.id))) return true;
  if (slot.areas.some((area) => area.people.some((row) => row.id === person.id) || area.staff.some((row) => row.id === person.id) || area.tanto.includes(person.name))) {
    return true;
  }
  return slot.consultation.some((row) => row.id === person.id);
}

export function removePersonEntirely(slot: SlotState, id: string): SlotState {
  const next = clone(slot);
  takeOut(next, id);
  next.attendance = withoutId(next.attendance, id);
  next.staffOnDuty = withoutId(next.staffOnDuty, id);
  next.duties = readDuties(next.duties);
  next.duties.reception = withoutId(next.duties.reception, id);
  next.duties.support = withoutId(next.duties.support, id);
  next.duties.transport = withoutId(next.duties.transport, id);
  next.absent = withoutId(next.absent, id);
  next.consultation = withoutId(next.consultation, id);
  return next;
}

export function slotHasPlacements(slot: SlotState): boolean {
  if (slot.memo.trim()) return true;
  if (slot.consultation.length > 0 || slot.absent.length > 0) return true;
  if (Object.values(slot.seats).some((people) => people.length > 0)) return true;
  if (slot.areas.some((area) => area.people.length > 0 || area.staff.length > 0 || area.tanto.trim())) return true;
  if (slot.notes.some((note) => noteHasContent(note))) return true;
  return false;
}

function isSpecialAreaLabel(id: string) {
  return isSpecialAreaId(id);
}

function withSpan(label: string, person: TimedPerson, times: string[] | undefined, count: number): string {
  if (!times || isFullSpan(person.start, person.end, count)) return label;
  const span = spanLabel(times, person.start, person.end);
  return span ? `${label} ${span}` : label;
}

export function locationLabel(slot: SlotState, personId: string, tables: TableConfig[], times: string[] = []): string {
  const parts: string[] = [];
  for (const [key, people] of Object.entries(slot.seats)) {
    for (const person of people) {
      if (person.id !== personId) continue;
      const [tableId, num] = key.split(":");
      const table = tables.find((item) => item.id === tableId);
      parts.push(withSpan(`${table?.label ?? tableId} ${num}`, person, times, slot.quarterCount));
    }
  }
  for (const area of slot.areas) {
    for (const person of area.people) {
      if (person.id !== personId) continue;
      const label = areaLabel(area);
      const span = times.length ? spanLabel(times, person.start, person.end) : "";
      parts.push(isSpecialAreaLabel(area.id) && span ? `${label} ${span}` : withSpan(label, person, times, slot.quarterCount));
    }
    for (const person of area.staff) {
      if (person.id !== personId) continue;
      const label = `${areaLabel(area)}（職員）`;
      const span = times.length ? spanLabel(times, person.start, person.end) : "";
      parts.push(isSpecialAreaLabel(area.id) && span ? `${label} ${span}` : withSpan(label, person, times, slot.quarterCount));
    }
  }
  for (const person of slot.consultation) {
    if (person.id === personId) parts.push(withSpan("相談", person, times, slot.quarterCount));
  }
  if (parts.length > 0) return parts.join("、");
  if (slot.absent.some((person) => person.id === personId)) return "欠席";
  return "未配置";
}

export function unplacedAttendance(slot: SlotState): PersonRef[] {
  return slot.attendance.filter((person) => placementCoverage(slot, person.id) === "none");
}

export function partialAttendance(slot: SlotState): PersonRef[] {
  return slot.attendance.filter((person) => placementCoverage(slot, person.id) === "partial");
}

export function placedAttendance(slot: SlotState): PersonRef[] {
  return slot.attendance.filter((person) => placementCoverage(slot, person.id) === "full");
}

export function parseDropId(id: string): Placement | null {
  if (id === "pool") return { type: "pool" };
  if (id === "duty") return { type: "duty" };
  if (id === "consult") return { type: "consult" };
  if (id === "absent") return { type: "absent" };
  const sep = id.indexOf(":");
  if (sep <= 0) return null;
  const kind = id.slice(0, sep);
  const rest = id.slice(sep + 1);
  if (!rest) return null;
  if (kind === "seat") return { type: "seat", key: rest };
  if (kind === "area-people") return { type: "area-people", areaId: rest };
  if (kind === "area-staff") return { type: "area-staff", areaId: rest };
  if (kind === "tanto") return { type: "tanto", areaId: rest };
  return null;
}

export function parsePlaceId(id: string): PlaceTarget | null {
  const drop = parseDropId(id);
  if (!drop) return null;
  if (drop.type === "seat") return { type: "seat", key: drop.key };
  if (drop.type === "consult") return { type: "consult" };
  if (drop.type === "area-people") return { type: "area-people", areaId: drop.areaId };
  if (drop.type === "area-staff") return { type: "area-staff", areaId: drop.areaId };
  return null;
}
