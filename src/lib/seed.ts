import { sql, withTransaction } from "./db";
import { addIsoDays, todayTokyo } from "./dates";
import { defaultSettings } from "./defaults";
import { asNumber } from "./json";
import { buildSampleSlots, sampleStaffRows, sampleUserRows } from "./sample";
import type { DataSpace } from "./types";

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
  const found = await sql(`select version from app_settings where space = $1`, [space]);
  if (found.length > 0) return;
  const settings = defaultSettings();
  const slots = buildSampleSlots(settings);
  const today = todayTokyo();
  const yesterday = addIsoDays(today, -1);
  try {
    await withTransaction(async (query) => {
      const again = await query(`select version from app_settings where space = $1`, [space]);
      if (again.length > 0) return;
      await query(`insert into app_settings (space, data, version) values ($1, $2::jsonb, 1)`, [
        space,
        JSON.stringify(settings),
      ]);
      let order = 1;
      for (const person of sampleUserRows) {
        await query(
          `insert into people (space, id, kind, number, name, active, sample, sort_order)
           values ($1, $2, 'user', $3, $4, true, true, $5)`,
          [space, person.id, person.number, person.name, order],
        );
        order += 1;
      }
      for (const person of sampleStaffRows) {
        await query(
          `insert into people (space, id, kind, number, name, active, sample, sort_order)
           values ($1, $2, 'staff', null, $3, true, true, $4)`,
          [space, person.id, person.name, order],
        );
        order += 1;
      }
      await query(
        `insert into day_records (space, day, data, version) values ($1, $2::date, $3::jsonb, 1)`,
        [space, today, JSON.stringify({ sample: true, slots: slots.today })],
      );
      await query(
        `insert into day_records (space, day, data, version) values ($1, $2::date, $3::jsonb, 1)`,
        [space, yesterday, JSON.stringify({ sample: true, slots: slots.yesterday })],
      );
    });
  } catch (error) {
    if (!isUnique(error)) throw error;
    const after = await sql<{ version: unknown }>(`select version from app_settings where space = $1`, [space]);
    if (after.length === 0 || asNumber(after[0].version) < 1) throw error;
  }
}

function isUnique(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
