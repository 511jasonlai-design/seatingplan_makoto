import { resolveDailyDuties, retiredFields, type DailyDuties } from "./daily-duties";
import { sql, withTransaction, type Query } from "./db";
import { isIsoDate } from "./dates";
import { allowBurst, MAX_DAY_RECORDS, MAX_PEOPLE } from "./limits";
import { asBool, asNumber, asRecord } from "./json";
import { newId } from "./people";
import {
  applyPaperChartLayout,
  extraSeatNotice,
  keepRecoveredPeople,
  recoverRemovedSeatPlacements,
  tablesEqual,
} from "./paper-layout";
import { parseRosterText } from "./parse-roster";
import type { LocationId } from "./locations";
import { ensureReady } from "./seed";
import { readDaySlots } from "./sample";
import { materializeSlots } from "./slot-ops";
import { emptySchedule, normalizeSchedule } from "./schedule";
import {
  DUTY_WEEKDAYS,
  emptyWeekDuty,
  normalizeWeekDuty,
  type StaffDutyImport,
  type StaffWeekDuty,
} from "./staff-duty";
import { applyStaffSchedule, decodeDutySlots, encodeDutySlots, scheduleFromStaff } from "./staff-schedule";
import type { SheetPayload } from "./sheet-types";
import type { DataSpace, PersonRow, ScheduleData, Settings } from "./types";
import { ValidationError, cleanName, validateDailyDuties, validateSettings, validateSlots, validateTemporary } from "./validate";

type PersonDb = {
  id: string;
  kind: "user" | "staff";
  number: number | null;
  name: string;
  active: boolean;
  sample: boolean;
  sort_order: number;
};

function mapPerson(row: PersonDb): PersonRow {
  return {
    id: row.id,
    kind: row.kind === "staff" ? "staff" : "user",
    number: row.number == null ? null : asNumber(row.number),
    name: row.name,
    active: asBool(row.active),
    sample: asBool(row.sample),
    sortOrder: asNumber(row.sort_order),
  };
}

export async function loadSettings(
  space: DataSpace,
  location: LocationId,
): Promise<{ settings: Settings; version: number }> {
  await ensureReady(space);
  const rows = await sql<{ data: unknown; version: unknown }>(
    `select data, version from app_settings where space = $1 and location = $2`,
    [space, location],
  );
  if (rows.length === 0) throw new ValidationError("設定がまだありません");
  const data = asRecord(rows[0].data);
  const settings = validateSettings(data);
  settings.demo = data.demo === true;
  const migrated = applyPaperChartLayout(settings);
  const version = asNumber(rows[0].version);
  if (tablesEqual(migrated.tables, settings.tables)) return { settings: migrated, version };
  const payload = JSON.stringify({ ...migrated, demo: settings.demo });
  const saved = await sql<{ version: unknown }>(
    `update app_settings set data = $1::jsonb, version = version + 1, updated_at = now()
     where space = $2 and location = $3 and version = $4
     returning version`,
    [payload, space, location, version],
  );
  if (saved.length === 0) return { settings: migrated, version };
  return { settings: migrated, version: asNumber(saved[0].version) };
}

export async function saveSettings(
  space: DataSpace,
  location: LocationId,
  input: unknown,
  version: number,
  force: boolean,
): Promise<{ version: number } | { conflict: true }> {
  const current = await loadSettings(space, location);
  const next = applyPaperChartLayout(validateSettings(input));
  next.demo = current.settings.demo;
  if (!Object.hasOwn(asRecord(input), "managerStaffId")) next.managerStaffId = current.settings.managerStaffId;
  if (next.managerStaffId && next.managerStaffId !== current.settings.managerStaffId) {
    const roster = await listPeople(space, location);
    if (!roster.some((p) => p.active && p.kind === "staff" && p.id === next.managerStaffId)) {
      throw new ValidationError("管理者はこの拠点の職員から選んでください");
    }
  }
  const payload = JSON.stringify(next);
  const rows = await sql<{ version: unknown }>(
    `update app_settings set data = $1::jsonb, version = version + 1, updated_at = now()
     where space = $2 and location = $3 and ($4::boolean or version = $5)
     returning version`,
    [payload, space, location, force, version],
  );
  if (rows.length === 0) return { conflict: true };
  return { version: asNumber(rows[0].version) };
}

export async function listPeople(space: DataSpace, location: LocationId): Promise<PersonRow[]> {
  await ensureReady(space);
  const rows = await sql<PersonDb>(
    `select id, kind, number, name, active, sample, sort_order
     from people where space = $1 and location = $2
     order by kind, number nulls last, sort_order, name`,
    [space, location],
  );
  const duties = await loadStaffDuties(space, location);
  return rows.map((row) => attachDuty(mapPerson(row), duties));
}

export async function createPerson(
  space: DataSpace,
  location: LocationId,
  input: { kind: "user" | "staff"; name: string; number: number | null },
): Promise<{ person: PersonRow; warning?: string }> {
  const name = cleanName(input.name);
  if (!name) throw new ValidationError("名前を入力してください");
  if (input.kind === "user" && input.number == null) throw new ValidationError("利用者の番号を入力してください");
  const totals = await sql<{ n: unknown }>(
    `select count(*)::int as n from people where space = $1 and location = $2`,
    [space, location],
  );
  if (asNumber(totals[0]?.n) >= MAX_PEOPLE) throw new ValidationError("名簿は2000人までです");
  const id = newId("p");
  const orderRows = await sql<{ next: unknown }>(
    `select coalesce(max(sort_order), 0) + 1 as next from people where space = $1 and location = $2`,
    [space, location],
  );
  await sql(
    `insert into people (space, location, id, kind, number, name, active, sample, sort_order)
     values ($1, $2, $3, $4, $5, $6, true, false, $7)`,
    [space, location, id, input.kind, input.number, name, asNumber(orderRows[0]?.next) || 1],
  );
  const warning = await duplicateWarning(space, location, id, input.kind, input.number);
  const person: PersonRow = {
    id,
    kind: input.kind,
    number: input.number,
    name,
    active: true,
    sample: false,
    sortOrder: asNumber(orderRows[0]?.next) || 1,
    duty: input.kind === "staff" ? emptyWeekDuty() : undefined,
  };
  return warning ? { person, warning } : { person };
}

export async function updatePerson(
  space: DataSpace,
  location: LocationId,
  id: string,
  input: { name?: string; number?: number | null; active?: boolean; duty?: unknown },
): Promise<{ person: PersonRow; warning?: string }> {
  const current = await sql<PersonDb>(
    `select id, kind, number, name, active, sample, sort_order
     from people where space = $1 and location = $2 and id = $3`,
    [space, location, id],
  );
  if (current.length === 0) throw new ValidationError("該当する人が見つかりません");
  const row = mapPerson(current[0]);
  const name = input.name != null ? cleanName(input.name) : row.name;
  if (!name) throw new ValidationError("名前を入力してください");
  const number = input.number !== undefined ? input.number : row.number;
  if (row.kind === "user" && number == null && input.active !== false) {
    throw new ValidationError("利用者の番号を入力してください");
  }
  const active = input.active ?? row.active;
  const updated = await sql<PersonDb>(
    `update people set name = $1, number = $2, active = $3, updated_at = now()
     where space = $4 and location = $5 and id = $6
     returning id, kind, number, name, active, sample, sort_order`,
    [name, number, active, space, location, id],
  );
  let duty = row.kind === "staff" ? (await loadStaffDuties(space, location)).get(id) ?? emptyWeekDuty() : undefined;
  if (input.duty !== undefined) {
    if (row.kind !== "staff") throw new ValidationError("職員の勤務時間だけ保存できます");
    const previous = duty ?? emptyWeekDuty();
    duty = normalizeWeekDuty(input.duty);
    for (const weekday of DUTY_WEEKDAYS) {
      const next = duty[weekday];
      const prior = previous[weekday];
      if (next.status === prior.status && next.start === prior.start && next.end === prior.end && prior.slots) {
        next.slots = prior.slots;
      } else {
        delete next.slots;
      }
    }
    await saveStaffDuty(sql, space, location, id, duty);
  }
  const person = attachDuty(mapPerson(updated[0]), duty ? new Map([[id, duty]]) : new Map());
  const warning = person.active ? await duplicateWarning(space, location, id, person.kind, person.number) : undefined;
  return warning ? { person, warning } : { person };
}

async function duplicateWarning(
  space: DataSpace,
  location: LocationId,
  id: string,
  kind: "user" | "staff",
  number: number | null,
): Promise<string | undefined> {
  if (kind !== "user" || number == null) return undefined;
  const rows = await sql(
    `select id from people
     where space = $1 and location = $2 and kind = 'user' and number = $3 and id <> $4 and active = true`,
    [space, location, number, id],
  );
  return rows.length > 0 ? `番号 ${number} の人がほかにもいます` : undefined;
}

export async function importPeople(
  space: DataSpace,
  location: LocationId,
  kind: "user" | "staff",
  mode: "append" | "replace",
  text: string,
): Promise<{ inserted: number; updated: number; deactivated: number; warnings: string[] }> {
  const parsed = parseRosterText(text);
  if (parsed.people.length === 0) throw new ValidationError("取り込める名前がありません");
  if (!allowBurst(`import:${space}:${location}:${kind}`, 10, 60_000)) {
    throw new ValidationError("取り込みが続いています。少し待ってからもう一度お試しください");
  }
  return withTransaction(async (query) => {
    const existing = (
      await query<PersonDb>(
        `select id, kind, number, name, active, sample, sort_order from people where space = $1 and location = $2 and kind = $3`,
        [space, location, kind],
      )
    ).map(mapPerson);
    const touched = new Set<string>();
    let inserted = 0;
    let updated = 0;
    let order = existing.reduce((max, person) => Math.max(max, person.sortOrder), 0);
    const totals = await query<{ n: unknown }>(
      `select count(*)::int as n from people where space = $1 and location = $2`,
      [space, location],
    );
    const adding = parsed.people.filter((person) => {
      const match =
        person.number != null
          ? existing.find((row) => row.number === person.number)
          : existing.find((row) => row.name === person.name);
      return !match;
    }).length;
    if (asNumber(totals[0]?.n) + adding > MAX_PEOPLE) throw new ValidationError("名簿は2000人までです");
    for (const person of parsed.people) {
      const match =
        person.number != null
          ? existing.find((row) => row.number === person.number)
          : existing.find((row) => row.name === person.name);
      if (match) {
        await query(
          `update people set name = $1, number = $2, active = true, sample = false, updated_at = now()
           where space = $3 and location = $4 and id = $5`,
          [person.name, person.number, space, location, match.id],
        );
        match.name = person.name;
        match.number = person.number;
        match.active = true;
        touched.add(match.id);
        updated += 1;
      } else {
        order += 1;
        const id = newId("p");
        await query(
          `insert into people (space, location, id, kind, number, name, active, sample, sort_order)
           values ($1, $2, $3, $4, $5, $6, true, false, $7)`,
          [space, location, id, kind, person.number, person.name, order],
        );
        existing.push({
          id,
          kind,
          number: person.number,
          name: person.name,
          active: true,
          sample: false,
          sortOrder: order,
        });
        touched.add(id);
        inserted += 1;
      }
    }
    let deactivated = 0;
    if (mode === "replace") {
      for (const row of existing) {
        if (!row.active || touched.has(row.id)) continue;
        await query(
          `update people set active = false, updated_at = now() where space = $1 and location = $2 and id = $3`,
          [space, location, row.id],
        );
        row.active = false;
        deactivated += 1;
      }
    }
    return { inserted, updated, deactivated, warnings: parsed.warnings };
  });
}

export async function listDays(
  space: DataSpace,
  location: LocationId,
): Promise<{ day: string; updatedAt: string; sample: boolean }[]> {
  await ensureReady(space);
  const rows = await sql<{ day: string; updated_at: string; sample: unknown }>(
    `select to_char(day, 'YYYY-MM-DD') as day,
            to_char(updated_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD HH24:MI') as updated_at,
            data->>'sample' as sample
     from day_records where space = $1 and location = $2
     order by day desc
     limit 400`,
    [space, location],
  );
  return rows.map((row) => ({
    day: row.day,
    updatedAt: row.updated_at,
    sample: row.sample === "true" || row.sample === true,
  }));
}

export async function getDay(space: DataSpace, location: LocationId, date: string): Promise<{
  date: string;
  version: number;
  sample: boolean;
  slots: Record<string, unknown>;
  temporary: string[];
  dailyDuties?: DailyDuties;
  extraSeatNotice?: string;
  updatedAt: string | null;
}> {
  if (!isIsoDate(date)) throw new ValidationError("日付が正しくありません");
  const { settings } = await loadSettings(space, location);
  const rows = await sql<{ data: unknown; version: unknown; updated_at: string | null }>(
    `select data, version, to_char(updated_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD HH24:MI') as updated_at
     from day_records where space = $1 and location = $2 and day = $3::date`,
    [space, location, date],
  );
  if (rows.length === 0) return { date, version: 0, sample: false, slots: {}, temporary: [], updatedAt: null };
  const data = asRecord(rows[0].data);
  const storedSlots = readDaySlots(data, asNumber(rows[0].version));
  const previousRetired =
    data.retiredExtraSeats && typeof data.retiredExtraSeats === "object"
      ? (data.retiredExtraSeats as Record<string, Record<string, unknown>>)
      : {};
  const recovered = recoverRemovedSeatPlacements(storedSlots, settings.tables, previousRetired);
  let version = asNumber(rows[0].version);
  if (recovered.changed) {
    const payload = JSON.stringify({
      ...data,
      slots: recovered.slots,
      retiredExtraSeats: recovered.retiredExtraSeats,
    });
    const saved = await sql<{ version: unknown }>(
      `update day_records set data = $1::jsonb, version = version + 1, updated_at = now()
       where space = $2 and location = $3 and day = $4::date and version = $5
       returning version`,
      [payload, space, location, date, version],
    );
    if (saved.length > 0) version = asNumber(saved[0].version);
  }
  return {
    date,
    version,
    sample: data.sample === true,
    slots: recovered.slots,
    dailyDuties: data.dailyDuties as DailyDuties | undefined,
    temporary: Array.isArray(data.temporary) ? validateTemporary(data.temporary) : [],
    extraSeatNotice: extraSeatNotice(recovered.moves) || undefined,
    updatedAt: rows[0].updated_at,
  };
}

export async function saveDay(
  space: DataSpace,
  location: LocationId,
  date: string,
  slotsInput: unknown,
  version: number,
  force: boolean,
  temporaryInput?: unknown,
  dailyDutiesInput?: unknown,
): Promise<{ version: number } | { conflict: true }> {
  if (!isIsoDate(date)) throw new ValidationError("日付が正しくありません");
  const { settings } = await loadSettings(space, location);
  const existing = await sql<{ version: unknown; data: unknown }>(
    `select version, data from day_records where space = $1 and location = $2 and day = $3::date`,
    [space, location, date],
  );
  const data = asRecord(existing[0]?.data);
  const sample = data.sample === true;
  const savedVersion = asNumber(existing[0]?.version);
  const storedSlots = readDaySlots(data, savedVersion);
  const previousRetired =
    data.retiredExtraSeats && typeof data.retiredExtraSeats === "object"
      ? (data.retiredExtraSeats as Record<string, Record<string, unknown>>)
      : {};
  const recoveredStored = recoverRemovedSeatPlacements(storedSlots, settings.tables, previousRetired);
  const previous = existing.length ? materializeSlots(recoveredStored.slots, settings) : undefined;
  const roster = await listPeople(space, location);
  const staff = roster
    .filter((person) => person.kind === "staff")
    .map((person) => ({ id: person.id, name: person.name, number: person.number, kind: "staff" as const }));
  const incoming = keepRecoveredPeople(
    slotsInput && typeof slotsInput === "object" ? (slotsInput as Record<string, unknown>) : {},
    recoveredStored,
  );
  const slots = validateSlots(incoming, settings, previous, staff);
  const allowed = new Set(roster.filter((person) => person.kind === "user" && person.active).map((person) => person.id));
  const temporary = validateTemporary(temporaryInput === undefined ? data.temporary ?? [] : temporaryInput, allowed);
  const priorDuties = resolveDailyDuties({
    sample, version: savedVersion, slots: storedSlots, dailyDuties: data.dailyDuties as DailyDuties | undefined,
  }, settings, roster);
  const dailyDuties = validateDailyDuties(dailyDutiesInput, priorDuties, settings, roster);
  const retired = data.retired ?? retiredFields(storedSlots);
  const retiredExtraSeats = recoveredStored.retiredExtraSeats;
  const payload = JSON.stringify({
    sample,
    slots,
    temporary,
    dailyDuties,
    retired,
    ...(Object.keys(retiredExtraSeats).length > 0 ? { retiredExtraSeats } : {}),
  });
  if (existing.length === 0) {
    if (!allowBurst(`day:${space}:${location}`, 30, 60_000)) {
      throw new ValidationError("新しい日付の保存が続いています。少し待ってからもう一度お試しください");
    }
    try {
      const inserted = await sql<{ version: unknown }>(
        `insert into day_records (space, location, day, data, version)
         select $1, $2, $3::date, $4::jsonb, 1
         where (select count(*) from day_records where space = $1 and location = $2) < $5
         returning version`,
        [space, location, date, payload, MAX_DAY_RECORDS],
      );
      if (inserted.length > 0) return { version: asNumber(inserted[0].version) };
      const raced = await sql<{ version: unknown }>(
        `select version from day_records where space = $1 and location = $2 and day = $3::date`,
        [space, location, date],
      );
      if (raced.length === 0) throw new ValidationError("保存できる日数の上限に達しました");
      if (!force) return { conflict: true };
    } catch (error) {
      if (!isUnique(error) || !force) {
        if (isUnique(error)) return { conflict: true };
        throw error;
      }
    }
  }
  const rows = await sql<{ version: unknown }>(
    `update day_records set data = $1::jsonb, version = version + 1, updated_at = now()
     where space = $2 and location = $3 and day = $4::date and ($5::boolean or version = $6)
     returning version`,
    [payload, space, location, date, force, version],
  );
  if (rows.length === 0) return { conflict: true };
  return { version: asNumber(rows[0].version) };
}

export async function dismissDemo(space: DataSpace, location: LocationId): Promise<void> {
  await sql(
    `update app_settings set data = jsonb_set(data, '{demo}', 'false'::jsonb), version = version + 1, updated_at = now()
     where space = $1 and location = $2`,
    [space, location],
  );
}

export async function wipeDemo(space: DataSpace, location: LocationId): Promise<void> {
  await withTransaction(async (query: Query) => {
    await query(`delete from people where space = $1 and location = $2 and sample = true`, [space, location]);
    await query(`delete from day_records where space = $1 and location = $2 and data->>'sample' = 'true'`, [
      space,
      location,
    ]);
    await query(
      `update app_settings set data = jsonb_set(data, '{demo}', 'false'::jsonb), version = version + 1, updated_at = now()
       where space = $1 and location = $2`,
      [space, location],
    );
  });
}

export async function loadSchedule(
  space: DataSpace,
  location: LocationId,
): Promise<{ schedule: ScheduleData; version: number }> {
  await ensureReady(space);
  const rows = await sql<{ data: unknown; version: unknown }>(
    `select data, version from weekly_schedules where space = $1 and location = $2`,
    [space, location],
  );
  if (rows.length === 0) return { schedule: emptySchedule(), version: 0 };
  const { settings } = await loadSettings(space, location);
  const people = await listPeople(space, location);
  const allowed = new Set(people.filter((person) => person.kind === "user" && person.active).map((person) => person.id));
  return {
    schedule: normalizeSchedule(rows[0].data, settings.slots.map((slot) => slot.id), allowed),
    version: asNumber(rows[0].version),
  };
}

export async function saveSchedule(
  space: DataSpace,
  location: LocationId,
  input: unknown,
  version: number,
  force: boolean,
): Promise<{ version: number } | { conflict: true }> {
  const { settings } = await loadSettings(space, location);
  const people = await listPeople(space, location);
  const allowed = new Set(people.filter((person) => person.kind === "user" && person.active).map((person) => person.id));
  const schedule = normalizeSchedule(input, settings.slots.map((slot) => slot.id), allowed);
  const payload = JSON.stringify(schedule);
  const rows = await sql<{ version: unknown }>(
    `update weekly_schedules set data = $1::jsonb, version = version + 1, updated_at = now()
     where space = $2 and location = $3 and ($4::boolean or version = $5)
     returning version`,
    [payload, space, location, force, version],
  );
  if (rows.length > 0) return { version: asNumber(rows[0].version) };
  if (version !== 0 && !force) return { conflict: true };
  const inserted = await sql<{ version: unknown }>(
    `insert into weekly_schedules (space, location, data, version) values ($1, $2, $3::jsonb, 1)
     on conflict (space, location) do update set data = excluded.data, version = weekly_schedules.version + 1, updated_at = now()
     returning version`,
    [space, location, payload],
  );
  return { version: asNumber(inserted[0]?.version) };
}

export async function loadStaffSchedule(
  space: DataSpace,
  location: LocationId,
): Promise<{ schedule: ScheduleData }> {
  await ensureReady(space);
  const { settings } = await loadSettings(space, location);
  const people = await listPeople(space, location);
  return { schedule: scheduleFromStaff(people, settings.slots) };
}

export async function saveStaffSchedule(
  space: DataSpace,
  location: LocationId,
  input: unknown,
): Promise<{ schedule: ScheduleData }> {
  const { settings } = await loadSettings(space, location);
  const people = await listPeople(space, location);
  const allowed = new Set(people.filter((person) => person.kind === "staff" && person.active).map((person) => person.id));
  const schedule = normalizeSchedule(input, settings.slots.map((slot) => slot.id), allowed);
  const changed = applyStaffSchedule(people, schedule, settings.slots);
  if (changed.size > 0) {
    await withTransaction(async (query) => {
      for (const [personId, duty] of changed) {
        await saveStaffDuty(query, space, location, personId, duty);
      }
    });
  }
  return loadStaffSchedule(space, location);
}

export async function applySheetImport(
  space: DataSpace,
  location: LocationId,
  payload: SheetPayload,
): Promise<{ users: number; staff: number; weekdays: number; staffDuties: number }> {
  if (!allowBurst(`sheet:${space}:${location}`, 20, 60_000)) {
    throw new ValidationError("取り込みが続いています。少し待ってからもう一度お試しください");
  }
  if (payload.kind === "staff-duty" || (payload.users.length === 0 && (payload.staffDuties?.length ?? 0) > 0)) {
    const staffDuties = payload.staffDuties ?? [];
    if (staffDuties.length === 0) throw new ValidationError("取り込める職員勤務がありません");
    const staff = await applyStaffDutyImport(space, location, staffDuties);
    return { users: 0, staff, weekdays: 0, staffDuties: staffDuties.length };
  }
  if (payload.users.length === 0 || payload.users.length > 500) {
    throw new ValidationError("取り込める利用者がありません");
  }
  const { settings } = await loadSettings(space, location);
  const slotIds = new Set(settings.slots.map((slot) => slot.id));
  return withTransaction(async (query) => {
    const existing = (
      await query<PersonDb>(
        `select id, kind, number, name, active, sample, sort_order from people where space = $1 and location = $2`,
        [space, location],
      )
    ).map(mapPerson);
    const totals = await query<{ n: unknown }>(
      `select count(*)::int as n from people where space = $1 and location = $2`,
      [space, location],
    );
    const userRows = existing.filter((person) => person.kind === "user");
    const adding = payload.users.filter((user) => !userRows.some((row) => row.number === user.number)).length;
    if (asNumber(totals[0]?.n) + adding > MAX_PEOPLE) throw new ValidationError("名簿は2000人までです");
    let order = existing.reduce((max, person) => Math.max(max, person.sortOrder), 0);
    const numberToId = new Map<number, string>();
    for (const user of payload.users) {
      const name = cleanName(user.name);
      if (!name || !Number.isInteger(user.number) || user.number < 1 || user.number > 9999) continue;
      const match = userRows.find((row) => row.number === user.number);
      if (match) {
        await query(
          `update people set name = $1, number = $2, active = true, sample = false, updated_at = now()
           where space = $3 and location = $4 and id = $5`,
          [name, user.number, space, location, match.id],
        );
        numberToId.set(user.number, match.id);
      } else {
        order += 1;
        const id = newId("p");
        await query(
          `insert into people (space, location, id, kind, number, name, active, sample, sort_order)
           values ($1, $2, $3, 'user', $4, $5, true, false, $6)`,
          [space, location, id, user.number, name, order],
        );
        numberToId.set(user.number, id);
        userRows.push({
          id,
          kind: "user",
          number: user.number,
          name,
          active: true,
          sample: false,
          sortOrder: order,
        });
      }
    }
    for (const row of userRows) {
      if (!row.active || numberToId.has(row.number ?? -1)) continue;
      if (row.number != null && numberToId.has(row.number)) continue;
      await query(
        `update people set active = false, updated_at = now() where space = $1 and location = $2 and id = $3`,
        [space, location, row.id],
      );
    }
    let staffCount = 0;
    if (payload.replaceStaff) {
      const staffRows = existing.filter((person) => person.kind === "staff");
      const kept = new Set<string>();
      for (const raw of payload.staff) {
        const name = cleanName(raw);
        if (!name) continue;
        const match = staffRows.find((row) => row.name === name);
        if (match) {
          await query(
            `update people set name = $1, active = true, sample = false, updated_at = now()
             where space = $2 and location = $3 and id = $4`,
            [name, space, location, match.id],
          );
          kept.add(match.id);
        } else {
          order += 1;
          const id = newId("p");
          await query(
            `insert into people (space, location, id, kind, number, name, active, sample, sort_order)
             values ($1, $2, $3, 'staff', null, $4, true, false, $5)`,
            [space, location, id, name, order],
          );
          kept.add(id);
        }
        staffCount += 1;
      }
      for (const row of staffRows) {
        if (!row.active || kept.has(row.id)) continue;
        await query(
          `update people set active = false, updated_at = now() where space = $1 and location = $2 and id = $3`,
          [space, location, row.id],
        );
      }
    }
    const current = await query<{ data: unknown }>(
      `select data from weekly_schedules where space = $1 and location = $2`,
      [space, location],
    );
    const schedule = normalizeSchedule(
      current[0]?.data ?? emptySchedule(),
      settings.slots.map((slot) => slot.id),
      new Set(numberToId.values()),
    );
    for (const [weekday, slots] of Object.entries(payload.schedule)) {
      if (!["1", "2", "3", "4", "5"].includes(weekday)) continue;
      const next: Record<string, string[]> = {};
      for (const slot of settings.slots) {
        const numbers = Array.isArray(slots[slot.id]) ? slots[slot.id] : [];
        const ids: string[] = [];
        if (!slotIds.has(slot.id)) continue;
        for (const number of numbers) {
          const id = numberToId.get(number);
          if (!id || ids.includes(id)) continue;
          ids.push(id);
        }
        next[slot.id] = ids;
      }
      schedule.days[weekday] = next;
    }
    await query(
      `insert into weekly_schedules (space, location, data, version) values ($1, $2, $3::jsonb, 1)
       on conflict (space, location) do update
       set data = excluded.data, version = weekly_schedules.version + 1, updated_at = now()`,
      [space, location, JSON.stringify(schedule)],
    );
    let dutyCount = 0;
    if (payload.staffDuties && payload.staffDuties.length > 0) {
      dutyCount = await applyStaffDuties(query, space, location, payload.staffDuties, order);
    }
    return {
      users: numberToId.size,
      staff: staffCount || dutyCount,
      weekdays: Object.keys(payload.schedule).length,
      staffDuties: dutyCount,
    };
  });
}

async function applyStaffDutyImport(
  space: DataSpace,
  location: LocationId,
  staffDuties: StaffDutyImport[],
): Promise<number> {
  return withTransaction(async (query) => {
    const existing = (
      await query<PersonDb>(
        `select id, kind, number, name, active, sample, sort_order from people where space = $1 and location = $2`,
        [space, location],
      )
    ).map(mapPerson);
    const order = existing.reduce((max, person) => Math.max(max, person.sortOrder), 0);
    return applyStaffDuties(query, space, location, staffDuties, order);
  });
}

async function applyStaffDuties(
  query: Query,
  space: DataSpace,
  location: LocationId,
  staffDuties: StaffDutyImport[],
  startOrder: number,
): Promise<number> {
  const existing = (
    await query<PersonDb>(
      `select id, kind, number, name, active, sample, sort_order from people where space = $1 and location = $2 and kind = 'staff'`,
      [space, location],
    )
  ).map(mapPerson);
  const totals = await query<{ n: unknown }>(
    `select count(*)::int as n from people where space = $1 and location = $2`,
    [space, location],
  );
  const adding = staffDuties.filter((item) => !findStaffByName(existing, item.name)).length;
  if (asNumber(totals[0]?.n) + adding > MAX_PEOPLE) throw new ValidationError("名簿は2000人までです");
  let order = startOrder;
  let saved = 0;
  for (const item of staffDuties) {
    const name = cleanName(item.name);
    if (!name) continue;
    let match = findStaffByName(existing, name);
    if (match) {
      await query(
        `update people set name = $1, active = true, sample = false, updated_at = now()
         where space = $2 and location = $3 and id = $4`,
        [name, space, location, match.id],
      );
      match.name = name;
      match.active = true;
    } else {
      order += 1;
      const id = newId("p");
      await query(
        `insert into people (space, location, id, kind, number, name, active, sample, sort_order)
         values ($1, $2, $3, 'staff', null, $4, true, false, $5)`,
        [space, location, id, name, order],
      );
      match = {
        id,
        kind: "staff",
        number: null,
        name,
        active: true,
        sample: false,
        sortOrder: order,
      };
      existing.push(match);
    }
    await saveStaffDuty(query, space, location, match.id, item.days);
    saved += 1;
  }
  return saved;
}

function findStaffByName(staff: PersonRow[], name: string): PersonRow | undefined {
  return staff.find((row) => row.active && row.name === name) ?? staff.find((row) => row.name === name);
}

async function loadStaffDuties(space: DataSpace, location: LocationId): Promise<Map<string, StaffWeekDuty>> {
  const rows = await sql<{
    person_id: string;
    weekday: unknown;
    status: string;
    start_time: string;
    end_time: string;
    slot_ids: string;
  }>(
    `select person_id, weekday, status, start_time, end_time, slot_ids
     from staff_duties where space = $1 and location = $2`,
    [space, location],
  );
  const duties = new Map<string, StaffWeekDuty>();
  for (const row of rows) {
    const weekday = String(asNumber(row.weekday));
    if (!DUTY_WEEKDAYS.includes(weekday as (typeof DUTY_WEEKDAYS)[number])) continue;
    const duty = duties.get(row.person_id) ?? emptyWeekDuty();
    const slots = decodeDutySlots(row.slot_ids);
    duty[weekday as (typeof DUTY_WEEKDAYS)[number]] = {
      status: row.status ?? "",
      start: row.start_time ?? "",
      end: row.end_time ?? "",
      ...(slots ? { slots } : {}),
    };
    duties.set(row.person_id, duty);
  }
  return duties;
}

async function saveStaffDuty(
  query: Query,
  space: DataSpace,
  location: LocationId,
  personId: string,
  duty: StaffWeekDuty,
): Promise<void> {
  const normalized = normalizeWeekDuty(duty);
  for (const weekday of DUTY_WEEKDAYS) {
    const day = normalized[weekday];
    await query(
      `insert into staff_duties (space, location, person_id, weekday, status, start_time, end_time, slot_ids, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, now())
       on conflict (space, location, person_id, weekday) do update
       set status = excluded.status, start_time = excluded.start_time, end_time = excluded.end_time,
           slot_ids = excluded.slot_ids, updated_at = now()`,
      [space, location, personId, Number(weekday), day.status, day.start, day.end, encodeDutySlots(day.slots)],
    );
  }
}

function attachDuty(person: PersonRow, duties: Map<string, StaffWeekDuty>): PersonRow {
  if (person.kind !== "staff") return person;
  return { ...person, duty: duties.get(person.id) ?? emptyWeekDuty() };
}

function isUnique(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
