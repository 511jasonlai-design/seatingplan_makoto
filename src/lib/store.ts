import { sql, withTransaction, type Query } from "./db";
import { isIsoDate } from "./dates";
import { allowBurst, MAX_DAY_RECORDS, MAX_PEOPLE } from "./limits";
import { asBool, asNumber, asRecord } from "./json";
import { newId } from "./people";
import { parseRosterText } from "./parse-roster";
import { ensureReady } from "./seed";
import type { DataSpace, PersonRow, Settings, SlotState } from "./types";
import { ValidationError, cleanName, validateSettings, validateSlots } from "./validate";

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

export async function loadSettings(space: DataSpace): Promise<{ settings: Settings; version: number }> {
  await ensureReady(space);
  const rows = await sql<{ data: unknown; version: unknown }>(
    `select data, version from app_settings where space = $1`,
    [space],
  );
  if (rows.length === 0) throw new ValidationError("設定がまだありません");
  const data = asRecord(rows[0].data);
  const settings = validateSettings(data);
  settings.demo = data.demo === true;
  return { settings, version: asNumber(rows[0].version) };
}

export async function saveSettings(
  space: DataSpace,
  input: unknown,
  version: number,
  force: boolean,
): Promise<{ version: number } | { conflict: true }> {
  const current = await loadSettings(space);
  const next = validateSettings(input);
  next.demo = current.settings.demo;
  const payload = JSON.stringify(next);
  const rows = await sql<{ version: unknown }>(
    `update app_settings set data = $1::jsonb, version = version + 1, updated_at = now()
     where space = $2 and ($3::boolean or version = $4)
     returning version`,
    [payload, space, force, version],
  );
  if (rows.length === 0) return { conflict: true };
  return { version: asNumber(rows[0].version) };
}

export async function listPeople(space: DataSpace): Promise<PersonRow[]> {
  await ensureReady(space);
  const rows = await sql<PersonDb>(
    `select id, kind, number, name, active, sample, sort_order
     from people where space = $1
     order by kind, number nulls last, sort_order, name`,
    [space],
  );
  return rows.map(mapPerson);
}

export async function createPerson(
  space: DataSpace,
  input: { kind: "user" | "staff"; name: string; number: number | null },
): Promise<{ person: PersonRow; warning?: string }> {
  const name = cleanName(input.name);
  if (!name) throw new ValidationError("名前を入力してください");
  if (input.kind === "user" && input.number == null) throw new ValidationError("利用者の番号を入力してください");
  const totals = await sql<{ n: unknown }>(`select count(*)::int as n from people where space = $1`, [space]);
  if (asNumber(totals[0]?.n) >= MAX_PEOPLE) throw new ValidationError("名簿は2000人までです");
  const id = newId("p");
  const orderRows = await sql<{ next: unknown }>(
    `select coalesce(max(sort_order), 0) + 1 as next from people where space = $1`,
    [space],
  );
  await sql(
    `insert into people (space, id, kind, number, name, active, sample, sort_order)
     values ($1, $2, $3, $4, $5, true, false, $6)`,
    [space, id, input.kind, input.number, name, asNumber(orderRows[0]?.next) || 1],
  );
  const warning = await duplicateWarning(space, id, input.kind, input.number);
  const person: PersonRow = {
    id,
    kind: input.kind,
    number: input.number,
    name,
    active: true,
    sample: false,
    sortOrder: asNumber(orderRows[0]?.next) || 1,
  };
  return warning ? { person, warning } : { person };
}

export async function updatePerson(
  space: DataSpace,
  id: string,
  input: { name?: string; number?: number | null; active?: boolean },
): Promise<{ person: PersonRow; warning?: string }> {
  const current = await sql<PersonDb>(
    `select id, kind, number, name, active, sample, sort_order from people where space = $1 and id = $2`,
    [space, id],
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
     where space = $4 and id = $5
     returning id, kind, number, name, active, sample, sort_order`,
    [name, number, active, space, id],
  );
  const person = mapPerson(updated[0]);
  const warning = person.active ? await duplicateWarning(space, id, person.kind, person.number) : undefined;
  return warning ? { person, warning } : { person };
}

async function duplicateWarning(
  space: DataSpace,
  id: string,
  kind: "user" | "staff",
  number: number | null,
): Promise<string | undefined> {
  if (kind !== "user" || number == null) return undefined;
  const rows = await sql(
    `select id from people where space = $1 and kind = 'user' and number = $2 and id <> $3 and active = true`,
    [space, number, id],
  );
  return rows.length > 0 ? `番号 ${number} の人がほかにもいます` : undefined;
}

export async function importPeople(
  space: DataSpace,
  kind: "user" | "staff",
  mode: "append" | "replace",
  text: string,
): Promise<{ inserted: number; updated: number; deactivated: number; warnings: string[] }> {
  const parsed = parseRosterText(text);
  if (parsed.people.length === 0) throw new ValidationError("取り込める名前がありません");
  if (!allowBurst(`import:${space}:${kind}`, 10, 60_000)) {
    throw new ValidationError("取り込みが続いています。少し待ってからもう一度お試しください");
  }
  return withTransaction(async (query) => {
    const existing = (
      await query<PersonDb>(
        `select id, kind, number, name, active, sample, sort_order from people where space = $1 and kind = $2`,
        [space, kind],
      )
    ).map(mapPerson);
    const touched = new Set<string>();
    let inserted = 0;
    let updated = 0;
    let order = existing.reduce((max, person) => Math.max(max, person.sortOrder), 0);
    const totals = await query<{ n: unknown }>(`select count(*)::int as n from people where space = $1`, [space]);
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
          `update people set name = $1, number = $2, active = true, updated_at = now() where space = $3 and id = $4`,
          [person.name, person.number, space, match.id],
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
          `insert into people (space, id, kind, number, name, active, sample, sort_order)
           values ($1, $2, $3, $4, $5, true, false, $6)`,
          [space, id, kind, person.number, person.name, order],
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
        await query(`update people set active = false, updated_at = now() where space = $1 and id = $2`, [
          space,
          row.id,
        ]);
        row.active = false;
        deactivated += 1;
      }
    }
    return { inserted, updated, deactivated, warnings: parsed.warnings };
  });
}

export async function listDays(space: DataSpace): Promise<{ day: string; updatedAt: string; sample: boolean }[]> {
  await ensureReady(space);
  const rows = await sql<{ day: string; updated_at: string; sample: unknown }>(
    `select to_char(day, 'YYYY-MM-DD') as day,
            to_char(updated_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD HH24:MI') as updated_at,
            data->>'sample' as sample
     from day_records where space = $1
     order by day desc
     limit 400`,
    [space],
  );
  return rows.map((row) => ({
    day: row.day,
    updatedAt: row.updated_at,
    sample: row.sample === "true" || row.sample === true,
  }));
}

export async function getDay(space: DataSpace, date: string): Promise<{
  date: string;
  version: number;
  sample: boolean;
  slots: Record<string, unknown>;
  updatedAt: string | null;
}> {
  if (!isIsoDate(date)) throw new ValidationError("日付が正しくありません");
  await ensureReady(space);
  const rows = await sql<{ data: unknown; version: unknown; updated_at: string | null }>(
    `select data, version, to_char(updated_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD HH24:MI') as updated_at
     from day_records where space = $1 and day = $2::date`,
    [space, date],
  );
  if (rows.length === 0) return { date, version: 0, sample: false, slots: {}, updatedAt: null };
  const data = asRecord(rows[0].data);
  const slots = data.slots && typeof data.slots === "object" ? (data.slots as Record<string, unknown>) : {};
  return {
    date,
    version: asNumber(rows[0].version),
    sample: data.sample === true,
    slots,
    updatedAt: rows[0].updated_at,
  };
}

export async function saveDay(
  space: DataSpace,
  date: string,
  slotsInput: unknown,
  version: number,
  force: boolean,
): Promise<{ version: number } | { conflict: true }> {
  if (!isIsoDate(date)) throw new ValidationError("日付が正しくありません");
  const { settings } = await loadSettings(space);
  const slots: Record<string, SlotState> = validateSlots(slotsInput, settings);
  const existing = await sql<{ version: unknown; data: unknown }>(
    `select version, data from day_records where space = $1 and day = $2::date`,
    [space, date],
  );
  const sample = existing.length > 0 && asRecord(existing[0].data).sample === true;
  const payload = JSON.stringify({ sample, slots });
  if (existing.length === 0) {
    if (!allowBurst(`day:${space}`, 30, 60_000)) {
      throw new ValidationError("新しい日付の保存が続いています。少し待ってからもう一度お試しください");
    }
    try {
      const inserted = await sql<{ version: unknown }>(
        `insert into day_records (space, day, data, version)
         select $1, $2::date, $3::jsonb, 1
         where (select count(*) from day_records where space = $1) < $4
         returning version`,
        [space, date, payload, MAX_DAY_RECORDS],
      );
      if (inserted.length > 0) return { version: asNumber(inserted[0].version) };
      const raced = await sql<{ version: unknown }>(
        `select version from day_records where space = $1 and day = $2::date`,
        [space, date],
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
     where space = $2 and day = $3::date and ($4::boolean or version = $5)
     returning version`,
    [payload, space, date, force, version],
  );
  if (rows.length === 0) return { conflict: true };
  return { version: asNumber(rows[0].version) };
}

export async function dismissDemo(space: DataSpace): Promise<void> {
  await sql(
    `update app_settings set data = jsonb_set(data, '{demo}', 'false'::jsonb), version = version + 1, updated_at = now()
     where space = $1`,
    [space],
  );
}

export async function wipeDemo(space: DataSpace): Promise<void> {
  await withTransaction(async (query: Query) => {
    await query(`delete from people where space = $1 and sample = true`, [space]);
    await query(`delete from day_records where space = $1 and data->>'sample' = 'true'`, [space]);
    await query(
      `update app_settings set data = jsonb_set(data, '{demo}', 'false'::jsonb), version = version + 1, updated_at = now()
       where space = $1`,
      [space],
    );
  });
}

function isUnique(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
