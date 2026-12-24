import { sql, withTransaction } from "./db";
import { addIsoDays, todayTokyo } from "./dates";
import { defaultSettings } from "./defaults";
import { locations } from "./locations";
import { sampleStaffRows, sampleUserRows, buildSampleSlots } from "./sample";
import { emptySchedule } from "./schedule";
import type { DataSpace, ScheduleData } from "./types";

const pending = new Map<DataSpace, Promise<void>>();

export function ensureReady(space: DataSpace): Promise<void> {
  const existing = pending.get(space);
  if (existing) return existing;
  const job = seedSpace(space).catch((error: unknown) => {
    pending.delete(space);
    throw error;
  });
  pending.set(space, job);
  return job;
}

async function seedSpace(space: DataSpace): Promise<void> {
  const found = await sql<{ location: string }>(`select location from app_settings where space = $1`, [space]);
  if (found.length === 0) {
    try {
      await seedMatsumae(space);
    } catch (error) {
      if (!isUnique(error)) throw error;
    }
  }
  await ensureLocationCopies(space);
}

async function seedMatsumae(space: DataSpace): Promise<void> {
  const settings = defaultSettings();
  const slots = buildSampleSlots(settings);
  const today = todayTokyo();
  const yesterday = addIsoDays(today, -1);
  const schedule = sampleSchedule();
  await withTransaction(async (query) => {
    const again = await query(`select location from app_settings where space = $1 and location = 'matsumae'`, [space]);
    if (again.length > 0) return;
    await query(
      `insert into app_settings (space, location, data, version) values ($1, 'matsumae', $2::jsonb, 1)`,
      [space, JSON.stringify(settings)],
    );
    let order = 1;
    for (const person of sampleUserRows) {
      await query(
        `insert into people (space, location, id, kind, number, name, active, sample, sort_order)
         values ($1, 'matsumae', $2, 'user', $3, $4, true, true, $5)`,
        [space, person.id, person.number, person.name, order],
      );
      order += 1;
    }
    for (const person of sampleStaffRows) {
      await query(
        `insert into people (space, location, id, kind, number, name, active, sample, sort_order)
         values ($1, 'matsumae', $2, 'staff', null, $3, true, true, $4)`,
        [space, person.id, person.name, order],
      );
      order += 1;
    }
    await query(
      `insert into day_records (space, location, day, data, version) values ($1, 'matsumae', $2::date, $3::jsonb, 1)`,
      [space, today, JSON.stringify({ sample: true, slots: slots.today })],
    );
    await query(
      `insert into day_records (space, location, day, data, version) values ($1, 'matsumae', $2::date, $3::jsonb, 1)`,
      [space, yesterday, JSON.stringify({ sample: true, slots: slots.yesterday })],
    );
    await query(
      `insert into weekly_schedules (space, location, data, version) values ($1, 'matsumae', $2::jsonb, 1)
       on conflict (space, location) do nothing`,
      [space, JSON.stringify(schedule)],
    );
  });
}

async function ensureLocationCopies(space: DataSpace): Promise<void> {
  const rows = await sql<{ location: string; data: unknown }>(
    `select location, data from app_settings where space = $1`,
    [space],
  );
  const base = rows.find((row) => row.location === "matsumae") ?? rows[0];
  if (!base) return;
  for (const location of locations) {
    if (!rows.some((row) => row.location === location.id)) {
      const data = copyLayout(base.data);
      await sql(
        `insert into app_settings (space, location, data, version) values ($1, $2, $3::jsonb, 1)
         on conflict (space, location) do nothing`,
        [space, location.id, JSON.stringify(data)],
      );
    }
    const schedule = location.id === "matsumae" && isDemo(base.data) ? sampleSchedule() : emptySchedule();
    await sql(
      `insert into weekly_schedules (space, location, data, version) values ($1, $2, $3::jsonb, 1)
       on conflict (space, location) do nothing`,
      [space, location.id, JSON.stringify(schedule)],
    );
  }
}

function isDemo(data: unknown): boolean {
  const source = typeof data === "string" ? data : JSON.stringify(data ?? {});
  const record = JSON.parse(source) as { demo?: boolean };
  return record.demo === true;
}

function copyLayout(data: unknown): Record<string, unknown> {
  const source = typeof data === "string" ? data : JSON.stringify(data ?? {});
  const record = JSON.parse(source) as Record<string, unknown>;
  delete record.managerStaffId;
  record.demo = false;
  return record;
}

function sampleSchedule(): ScheduleData {
  const morning = sampleUserRows.slice(0, 8).map((person) => person.id);
  const later = sampleUserRows.slice(0, 4).map((person) => person.id);
  const days: ScheduleData["days"] = { "1": {}, "2": {}, "3": {}, "4": {}, "5": {} };
  for (const key of Object.keys(days)) {
    days[key] = { t0900: morning, t1000: later };
  }
  return { days };
}

function isUnique(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
