import ExcelJS from "exceljs";
import { weekdayLabels } from "./dates";
import { asRecord } from "./json";
import type { SheetPayload, SheetPreview, SheetSlotPreview } from "./sheet-types";
import { ValidationError, cleanName } from "./validate";

type SlotInfo = { id: string; label: string };

const WEEK_CHAR: Record<string, number> = { 月: 1, 火: 2, 水: 3, 木: 4, 金: 5 };

export function sanitizeSheetPayload(input: unknown): SheetPayload {
  const record = asRecord(input);
  if (!Array.isArray(record.users)) throw new ValidationError("取り込み内容がありません");
  const users: { number: number; name: string }[] = [];
  const seen = new Set<number>();
  for (const item of record.users) {
    const row = asRecord(item);
    const number = Number(row.number);
    const name = cleanName(typeof row.name === "string" ? row.name : "");
    if (!Number.isInteger(number) || number < 1 || number > 9999 || !name || seen.has(number)) continue;
    seen.add(number);
    users.push({ number, name });
    if (users.length > 500) break;
  }
  const staff: string[] = [];
  if (Array.isArray(record.staff)) {
    for (const item of record.staff) {
      const name = cleanName(typeof item === "string" ? item : "");
      if (!name || staff.includes(name)) continue;
      staff.push(name);
      if (staff.length > 100) break;
    }
  }
  const schedule: Record<string, Record<string, number[]>> = {};
  const rawSchedule = asRecord(record.schedule);
  for (const key of ["1", "2", "3", "4", "5"]) {
    if (rawSchedule[key] == null) continue;
    const day = asRecord(rawSchedule[key]);
    const next: Record<string, number[]> = {};
    for (const [slotId, value] of Object.entries(day)) {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(slotId) || !Array.isArray(value)) continue;
      const numbers: number[] = [];
      for (const entry of value) {
        const number = Number(entry);
        if (!Number.isInteger(number) || !seen.has(number) || numbers.includes(number)) continue;
        numbers.push(number);
        if (numbers.length >= 300) break;
      }
      next[slotId] = numbers;
    }
    schedule[key] = next;
  }
  return { users, staff, replaceStaff: record.replaceStaff === true && staff.length > 0, schedule };
}

export async function parseWorkbook(buffer: Buffer, slots: SlotInfo[]): Promise<{ preview: SheetPreview; payload: SheetPayload }> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
  } catch {
    throw new ValidationError("表計算を読み取れませんでした");
  }
  const byRange = new Map<string, SlotInfo>();
  for (const slot of slots) {
    const range = normalizeRange(slot.label);
    if (range && !byRange.has(range)) byRange.set(range, slot);
  }
  const warnings: string[] = [];
  const member = workbook.worksheets.find((sheet) => sheet.name.includes("メンバー") || sheet.name.includes("名簿"));
  if (!member) throw new ValidationError("「メンバーリスト」のシートがありません");
  const users = readUsers(member, warnings);
  if (users.length === 0) throw new ValidationError("メンバーリストに利用者がありません");
  const staffRead = readStaff(member);
  const known = new Set(users.map((user) => user.number));
  const schedule: Record<string, Record<string, number[]>> = {};
  const counts = new Map<string, { count: number; unmatched: number }>();

  for (const sheet of workbook.worksheets) {
    const weekday = WEEK_CHAR[sheet.name.trim().charAt(0)];
    if (!weekday || (!sheet.name.includes("出勤") && !sheet.name.includes("利用者"))) continue;
    const found = readDaySheet(sheet, byRange, known, warnings);
    if (Object.keys(found.bySlot).length === 0) {
      const label = Object.entries(WEEK_CHAR).find(([, value]) => value === weekday)?.[0] ?? "";
      warnings.push(`${label}曜のシートに時間の見出しがありません`);
    }
    schedule[String(weekday)] = found.bySlot;
    for (const [slotId, stat] of found.stats) {
      counts.set(`${weekday}:${slotId}`, stat);
    }
  }

  const present = new Set(Object.keys(schedule).map(Number));
  for (const [ch, weekday] of Object.entries(WEEK_CHAR)) {
    if (!present.has(weekday)) warnings.push(`${ch}曜の出勤シートがありません`);
  }

  const previewSlots: SheetSlotPreview[] = [];
  for (const weekday of [1, 2, 3, 4, 5]) {
    const day = schedule[String(weekday)];
    if (!day) continue;
    for (const slot of slots) {
      if (!Object.prototype.hasOwnProperty.call(day, slot.id)) continue;
      const stat = counts.get(`${weekday}:${slot.id}`) ?? { count: day[slot.id]?.length ?? 0, unmatched: 0 };
      previewSlots.push({
        weekday,
        weekdayLabel: weekdayLabels[String(weekday)] ?? "",
        slotId: slot.id,
        label: slot.label,
        count: stat.count,
        unmatched: stat.unmatched,
      });
    }
  }

  return {
    preview: {
      users: users.length,
      staff: staffRead.names.length,
      slots: previewSlots,
      warnings: warnings.slice(0, 30),
    },
    payload: {
      users,
      staff: staffRead.names,
      replaceStaff: staffRead.replace,
      schedule,
    },
  };
}

function readUsers(sheet: ExcelJS.Worksheet, warnings: string[]): { number: number; name: string }[] {
  const header = findHeader(sheet);
  const numberCol = header.columns.number ?? 1;
  const nameCol = header.columns.name ?? 2;
  const start = header.row > 0 ? header.row + 1 : 2;
  const users: { number: number; name: string }[] = [];
  const seen = new Set<number>();
  let blanks = 0;
  for (let row = start; row <= Math.min(sheet.rowCount || start, start + 400); row += 1) {
    const numberCell = cellText(sheet.getRow(row).getCell(numberCol).value);
    const nameCell = cellText(sheet.getRow(row).getCell(nameCol).value);
    if (!numberCell && !nameCell) {
      blanks += 1;
      if (blanks >= 8) break;
      continue;
    }
    blanks = 0;
    const parsed = splitEntry(nameCell);
    const number = parseNumber(numberCell) ?? parsed.number;
    const name = cleanName(parsed.name || nameCell);
    if (number == null || !name) continue;
    if (seen.has(number)) {
      warnings.push(`番号 ${number} がメンバーリストで重複しているため、あとの行を使います`);
      const index = users.findIndex((user) => user.number === number);
      if (index >= 0) users.splice(index, 1);
    }
    seen.add(number);
    users.push({ number, name });
    if (users.length > 500) throw new ValidationError("利用者は500人までです");
  }
  users.sort((a, b) => a.number - b.number);
  return users;
}

function readStaff(sheet: ExcelJS.Worksheet): { names: string[]; replace: boolean } {
  const header = findHeader(sheet);
  if (header.columns.staff == null) return { names: [], replace: false };
  const start = header.row > 0 ? header.row + 1 : 2;
  const names: string[] = [];
  const seen = new Set<string>();
  let blanks = 0;
  for (let row = start; row <= Math.min(sheet.rowCount || start, start + 200); row += 1) {
    const raw = cellText(sheet.getRow(row).getCell(header.columns.staff).value).replace(/\u3000/g, " ");
    if (!raw.trim()) {
      blanks += 1;
      if (blanks >= 8 && names.length > 0) break;
      continue;
    }
    blanks = 0;
    const name = cleanName(splitEntry(raw).name || raw);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
    if (names.length > 100) break;
  }
  return { names, replace: names.length > 0 };
}

function readDaySheet(
  sheet: ExcelJS.Worksheet,
  byRange: Map<string, SlotInfo>,
  known: Set<number>,
  warnings: string[],
): { bySlot: Record<string, number[]>; stats: Map<string, { count: number; unmatched: number }> } {
  const headers: { row: number; col: number; slotId: string }[] = [];
  let maxRow = 1;
  let maxCol = 1;
  const unmatchedRanges = new Set<string>();
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber > 400) return;
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      if (colNumber > 40) return;
      maxRow = Math.max(maxRow, rowNumber);
      maxCol = Math.max(maxCol, colNumber);
      const range = normalizeRange(cellText(cell.value));
      if (!range) return;
      const slot = byRange.get(range);
      if (!slot) {
        if (!unmatchedRanges.has(range)) {
          unmatchedRanges.add(range);
          warnings.push(`時間 ${range} は設定の時間帯と一致しないため取り込みません`);
        }
        return;
      }
      headers.push({ row: rowNumber, col: colNumber, slotId: slot.id });
    });
  });

  const numbers = new Map<string, number[]>();
  const unmatched = new Map<string, number>();
  for (const header of headers) {
    const nextCol = headers
      .filter((item) => item.row === header.row && item.col > header.col)
      .reduce((min, item) => Math.min(min, item.col), maxCol + 1);
    const nextRow = headers
      .filter((item) => item.row > header.row)
      .reduce((min, item) => Math.min(min, item.row), maxRow + 1);
    const list = numbers.get(header.slotId) ?? [];
    let missed = unmatched.get(header.slotId) ?? 0;
    for (let row = header.row + 1; row < nextRow; row += 1) {
      for (let col = header.col; col < nextCol; col += 1) {
        const text = cellText(sheet.getRow(row).getCell(col).value);
        if (!text.trim() || normalizeRange(text)) continue;
        const entry = splitEntry(text);
        if (entry.number == null || !known.has(entry.number)) {
          missed += 1;
          if (entry.number != null && missed <= 8) {
            warnings.push(`番号 ${entry.number} はメンバーリストにないため出勤に入れていません`);
          }
          continue;
        }
        if (!list.includes(entry.number)) list.push(entry.number);
      }
    }
    numbers.set(header.slotId, list);
    unmatched.set(header.slotId, missed);
  }

  const bySlot: Record<string, number[]> = {};
  const stats = new Map<string, { count: number; unmatched: number }>();
  for (const [slotId, list] of numbers) {
    bySlot[slotId] = list;
    stats.set(slotId, { count: list.length, unmatched: unmatched.get(slotId) ?? 0 });
  }
  return { bySlot, stats };
}

function findHeader(sheet: ExcelJS.Worksheet): { row: number; columns: { number?: number; name?: number; staff?: number } } {
  const columns: { number?: number; name?: number; staff?: number } = {};
  let foundRow = 0;
  for (let row = 1; row <= Math.min(sheet.rowCount || 1, 8); row += 1) {
    const cells = new Map<number, string>();
    sheet.getRow(row).eachCell({ includeEmpty: false }, (cell, col) => {
      cells.set(col, cellText(cell.value));
    });
    for (const [col, text] of cells) {
      if (text.includes("職員")) columns.staff = col;
      else if (/座[號号席]|番号/.test(text)) columns.number = col;
      else if (/姓名|氏名|名前/.test(text) && columns.name == null) columns.name = col;
    }
    if (columns.number != null || columns.name != null) {
      foundRow = row;
      break;
    }
  }
  return { row: foundRow, columns };
}

function splitEntry(raw: string): { number: number | null; name: string } {
  const text = asciiDigits(raw).replace(/\u3000/g, " ").trim();
  const match = text.match(/^(\d{1,4})\s*[.．、]\s*(.+)$/);
  if (!match) return { number: null, name: text };
  return { number: Number(match[1]), name: match[2].trim() };
}

function parseNumber(raw: string): number | null {
  const match = asciiDigits(raw).trim().match(/^(\d{1,4})$/);
  if (!match) return null;
  const number = Number(match[1]);
  if (number < 1 || number > 9999) return null;
  return number;
}

function asciiDigits(text: string): string {
  return text.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

function normalizeRange(raw: string): string | null {
  const text = asciiDigits(raw)
    .replace(/\u3000/g, "")
    .replace(/\s+/g, "")
    .replace(/[：]/g, ":")
    .replace(/[〜～~－—–−]/g, "-");
  const match = text.match(/^(?:[月火水木金])?(\d{1,2}):?(\d{2})-(\d{1,2}):?(\d{2})$/);
  if (!match) return null;
  const hour1 = Number(match[1]);
  const minute1 = Number(match[2]);
  const hour2 = Number(match[3]);
  const minute2 = Number(match[4]);
  if (hour1 > 23 || hour2 > 23 || minute1 > 59 || minute2 > 59) return null;
  return `${pad(hour1)}:${pad(minute1)}-${pad(hour2)}:${pad(minute2)}`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return "";
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("");
    }
    if ("result" in value && value.result != null && typeof value.result !== "object") return String(value.result);
    if ("text" in value && value.text != null) return String(value.text);
  }
  return "";
}
