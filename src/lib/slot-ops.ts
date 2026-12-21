import type { PersonRef, Placement, ScheduleData, Settings, SlotState, TableConfig, WorkArea } from "./types";

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function seatKey(tableId: string, seat: number): string {
  return `${tableId}:${seat}`;
}

function hasId(list: PersonRef[], id: string): boolean {
  return list.some((person) => person.id === id);
}

function withoutId(list: PersonRef[], id: string): PersonRef[] {
  return list.filter((person) => person.id !== id);
}

function pushUnique(list: PersonRef[], person: PersonRef): void {
  if (!hasId(list, person.id)) list.push(person);
}

export function companyFields(area: Pick<WorkArea, "name" | "workType">) {
  // An explicit blank overrides the suffix convention used by older boards.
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
      // 旧データに混在が残っていても、無関係な編集や一人ずつの修正を妨げない。
      const before = previous?.[id]?.areas.find(a => a.id === area.id && a.workType === area.workType);
      const person = area.people.find(p =>
        p.kind !== "staff" && assignments[opposite].has(p.id) &&
        !before?.people.some(old => old.kind !== "staff" && old.id === p.id)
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
  const timed = slot.timed?.find(row => row.id === id);
  if (timed) return { type: "seat", key: timed.key };
  for (const [key, person] of Object.entries(slot.seats)) {
    if (person?.id === id) return { type: "seat", key };
  }
  for (const area of slot.areas) {
    if (area.people.some((person) => person.id === id)) return { type: "area-people", areaId: area.id };
    if (area.staff.some((person) => person.id === id)) return { type: "area-staff", areaId: area.id };
  }
  if (slot.consultation.some((person) => person.id === id)) return { type: "consult" };
  if (slot.absent.some((person) => person.id === id)) return { type: "absent" };
  return null;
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

function takeOut(slot: SlotState, id: string): Placement | null {
  const where = locate(slot, id);
  if (!where) return null;
  if (where.type === "seat") {
    if (slot.timed) slot.timed = slot.timed.filter(row => row.id !== id);
    if (slot.seats[where.key]?.id === id) slot.seats[where.key] = null;
  }
  else if (where.type === "area-people") {
    const area = areaById(slot, where.areaId);
    if (area) area.people = withoutId(area.people, id);
  } else if (where.type === "area-staff") {
    const area = areaById(slot, where.areaId);
    if (area) area.staff = withoutId(area.staff, id);
  } else if (where.type === "consult") slot.consultation = withoutId(slot.consultation, id);
  else if (where.type === "absent") slot.absent = withoutId(slot.absent, id);
  return where;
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
  if (from?.type === "seat") {
    slot.seats[from.key] = occupant;
    ensureActive(slot, occupant);
    return;
  }
  if (from?.type === "area-people") {
    const area = areaById(slot, from.areaId);
    if (area) pushUnique(area.people, occupant);
    ensureActive(slot, occupant);
    return;
  }
  if (from?.type === "area-staff") {
    const area = areaById(slot, from.areaId);
    if (area) {
      if (occupant.kind === "staff") pushUnique(area.staff, occupant);
      else pushUnique(area.people, occupant);
    }
    ensureActive(slot, occupant);
    return;
  }
  if (from?.type === "consult") {
    pushUnique(slot.consultation, occupant);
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

  let target = to;
  if (target.type === "area-staff" && person.kind !== "staff") {
    target = { type: "area-people", areaId: target.areaId };
  }

  const current = locate(slot, person.id);
  if (samePlace(current, target)) return slot;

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

  if (target.type === "seat" && (!(target.key in slot.seats) ||
    slot.timed?.some(row => row.key === target.key || row.id === person.id))) return slot;
  if ((target.type === "area-people" || target.type === "area-staff") && !areaById(slot, target.areaId)) {
    return slot;
  }

  const next = clone(slot);
  const from = takeOut(next, person.id);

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
    const occupant = next.seats[target.key];
    if (occupant && occupant.id !== person.id) {
      takeOut(next, occupant.id);
      parkOccupant(next, occupant, from);
    }
    next.seats[target.key] = person;
    ensureActive(next, person);
    return next;
  }

  if (target.type === "consult") {
    pushUnique(next.consultation, person);
    ensureActive(next, person);
    return next;
  }

  if (target.type === "area-people" || target.type === "area-staff") {
    const area = areaById(next, target.areaId);
    if (!area) return slot;
    if (target.type === "area-people") pushUnique(area.people, person);
    else pushUnique(area.staff, person);
    ensureActive(next, person);
    return next;
  }

  return slot;
}

export function emptySlot(settings: Settings, previous?: SlotState | null): SlotState {
  const seats: SlotState["seats"] = {};
  for (const table of settings.tables) {
    for (const seat of table.seats) seats[seatKey(table.id, seat)] = null;
  }
  const areaSource = previous?.areas?.length
    ? previous.areas
    : settings.areas.map((area) => ({ id: area.id, name: area.name, tanto: "", people: [], staff: [] }));
  const noteSource = previous?.notes?.length
    ? previous.notes
    : settings.notes.map((note) => ({ id: note.id, label: note.label, value: "" }));
  return {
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
    notes: noteSource.map((note) => ({ id: note.id, label: note.label, value: "" })),
    memo: "",
  };
}

export function alignSlot(raw: Partial<SlotState> | null | undefined, settings: Settings): SlotState {
  const base = emptySlot(settings, null);
  if (!raw) return base;
  if (Array.isArray(raw.attendance)) base.attendance = raw.attendance;
  if (Array.isArray(raw.consultation)) base.consultation = raw.consultation;
  if (Array.isArray(raw.absent)) base.absent = raw.absent;
  if (Array.isArray(raw.staffOnDuty)) base.staffOnDuty = raw.staffOnDuty;
  if (typeof raw.memo === "string") base.memo = raw.memo;
  if (Array.isArray(raw.areas)) base.areas = raw.areas.map(area => ({ ...area, ...companyFields(area) }));
  if (Array.isArray(raw.notes)) base.notes = raw.notes;
  const seats: SlotState["seats"] = {};
  const incoming = raw.seats ?? {};
  for (const table of settings.tables) {
    for (const seat of table.seats) {
      const key = seatKey(table.id, seat);
      seats[key] = incoming[key] ?? null;
    }
  }
  base.seats = seats;
  if (raw.timed?.length) base.timed = raw.timed.filter(row => Object.hasOwn(seats, row.key));
  return base;
}

export function materializeSlots(stored: unknown, settings: Settings): Record<string, SlotState> {
  const source = stored && typeof stored === "object" ? (stored as Record<string, SlotState>) : {};
  const slots: Record<string, SlotState> = {};
  let previous: SlotState | null = null;
  for (const item of settings.slots) {
    const raw = source[item.id];
    if (raw && typeof raw === "object") {
      const aligned = alignSlot(raw, settings);
      slots[item.id] = aligned;
      previous = aligned;
    } else {
      const created = emptySlot(settings, previous);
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

export function setAttendance(slot: SlotState, people: PersonRef[]): SlotState {
  const next = clone(slot);
  const byId = new Map(people.map((person) => [person.id, person]));
  if (next.timed) next.timed = next.timed.filter(row => byId.has(row.id));
  next.attendance = people.map((person) => ({ ...person }));
  for (const key of Object.keys(next.seats)) {
    const seated = next.seats[key];
    if (!seated || seated.kind === "staff") continue;
    const fresh = byId.get(seated.id);
    next.seats[key] = fresh ? { ...fresh } : null;
  }
  for (const area of next.areas) {
    area.people = area.people.flatMap((person) => {
      if (person.kind === "staff") return [person];
      const fresh = byId.get(person.id);
      return fresh ? [{ ...fresh }] : [];
    });
  }
  next.consultation = next.consultation.flatMap((person) => {
    if (person.kind === "staff") return [person];
    const fresh = byId.get(person.id);
    return fresh ? [{ ...fresh }] : [];
  });
  next.absent = next.absent.filter((person) => !byId.has(person.id));
  return next;
}

export function setStaffOnDuty(slot: SlotState, people: PersonRef[]): SlotState {
  const next = clone(slot);
  const byId = new Map(people.map((person) => [person.id, person]));
  next.staffOnDuty = people.map((person) => ({ ...person }));
  for (const key of Object.keys(next.seats)) {
    const seated = next.seats[key];
    if (!seated || seated.kind !== "staff") continue;
    const fresh = byId.get(seated.id);
    next.seats[key] = fresh ? { ...fresh } : null;
  }
  for (const area of next.areas) {
    area.staff = area.staff.flatMap((person) => {
      const fresh = byId.get(person.id);
      return fresh ? [{ ...fresh }] : [];
    });
    area.people = area.people.flatMap((person) => {
      if (person.kind !== "staff") return [person];
      const fresh = byId.get(person.id);
      return fresh ? [{ ...fresh }] : [];
    });
  }
  next.consultation = next.consultation.flatMap((person) => {
    if (person.kind !== "staff") return [person];
    const fresh = byId.get(person.id);
    return fresh ? [{ ...fresh }] : [];
  });
  return next;
}

export function removePersonEntirely(slot: SlotState, id: string): SlotState {
  const next = clone(slot);
  takeOut(next, id);
  next.attendance = withoutId(next.attendance, id);
  next.staffOnDuty = withoutId(next.staffOnDuty, id);
  next.absent = withoutId(next.absent, id);
  next.consultation = withoutId(next.consultation, id);
  return next;
}

export function slotHasPlacements(slot: SlotState): boolean {
  if (slot.timed?.length || slot.memo.trim()) return true;
  if (slot.consultation.length > 0 || slot.absent.length > 0) return true;
  if (Object.values(slot.seats).some(Boolean)) return true;
  if (slot.areas.some((area) => area.people.length > 0 || area.staff.length > 0 || area.tanto.trim())) return true;
  if (slot.notes.some((note) => note.value.trim())) return true;
  return false;
}

export function locationLabel(slot: SlotState, personId: string, tables: TableConfig[], times: string[] = []): string {
  const bookings = slot.timed?.filter(row => row.id === personId);
  if (bookings?.length) return bookings.sort((a,b) => a.start-b.start).map(row => {
    const [id, num] = row.key.split(":");
    const name = tables.find(table => table.id === id)?.label ?? id;
    return name + " " + num + (times[row.end] ? " " + times[row.start] + "〜" + times[row.end] : "");
  }).join("、");
  for (const [key, person] of Object.entries(slot.seats)) {
    if (person?.id !== personId) continue;
    const [tableId, num] = key.split(":");
    const table = tables.find((item) => item.id === tableId);
    return `${table?.label ?? tableId} ${num}`;
  }
  for (const area of slot.areas) {
    if (area.people.some((person) => person.id === personId)) return areaLabel(area);
    if (area.staff.some((person) => person.id === personId)) return `${areaLabel(area)}（職員）`;
  }
  if (slot.consultation.some((person) => person.id === personId)) return "相談";
  if (slot.absent.some((person) => person.id === personId)) return "欠席";
  return "未配置";
}

export function unplacedAttendance(slot: SlotState): PersonRef[] {
  const placed = new Set(slot.timed?.map(row => row.id));
  for (const person of Object.values(slot.seats)) if (person && person.kind !== "staff") placed.add(person.id);
  for (const area of slot.areas) for (const person of area.people) if (person.kind !== "staff") placed.add(person.id);
  for (const person of slot.consultation) if (person.kind !== "staff") placed.add(person.id);
  return slot.attendance.filter((person) => !placed.has(person.id));
}

export function placedAttendance(slot: SlotState): PersonRef[] {
  const open = new Set(unplacedAttendance(slot).map((person) => person.id));
  return slot.attendance.filter((person) => !open.has(person.id));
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
