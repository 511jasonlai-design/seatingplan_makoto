import ExcelJS from "exceljs";
import { weekdayLabels } from "./dates";
import { asRecord } from "./json";
import {
  DUTY_WEEKDAYS,
  emptyWeekDuty,
  normalizeDutyStatus,
  normalizeDutyTime,
  sanitizeStaffDuties,
  type DutyWeekday,
  type StaffDutyImport,
  type StaffWeekDuty,
} from "./staff-duty";
import type { SheetDutyPreview, SheetPayload, SheetPreview, SheetSlotPreview } from "./sheet-types";
import { ValidationError, cleanName } from "./validate";

type SlotInfo = { id: string; label: string };

const WEEK_CHAR: Record<string, number> = { 月: 1, 火: 2, 水: 3, 木: 4, 金: 5 };

export function sanitizeSheetPayload(input: unknown): SheetPayload {
  const record = asRecord(input);
  const staffDuties = sanitizeStaffDuties(record.staffDuties);
  const staffDutyOnly = record.kind === "staff-duty" || (staffDuties.length > 0 && !Array.isArray(record.users));
  if (staffDutyOnly) {
    if (staffDuties.length === 0) throw new ValidationError("取り込める職員勤務がありません");
    return {
      kind: "staff-duty",
      users: [],
      staff: staffDuties.map((item) => item.name),
      replaceStaff: false,
      schedule: {},
      staffDuties,
    };
  }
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
  return {
    kind: "roster",
    users,
    staff,
    replaceStaff: record.replaceStaff === true && staff.length > 0,
    schedule,
    staffDuties: staffDuties.length > 0 ? staffDuties : undefined,
  };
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
  const dutySheet = workbook.worksheets.find((sheet) => sheet.name.includes("職員勤務"));
  const member = workbook.worksheets.find((sheet) => sheet.name.includes("メンバー") || sheet.name.includes("名簿"));
  if (!member && dutySheet) {
    return parseStaffDutyWorkbook(dutySheet, warnings);
  }
  if (!member) throw new ValidationError("「メンバーリスト」のシートがありません");
  const users = readUsers(member, warnings);
  if (users.length === 0) throw new ValidationError("メンバーリストに利用者がありません");
  const staffRead = readStaff(member);
  const staffDuties = dutySheet ? readStaffDuties(dutySheet, warnings) : [];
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
      kind: "roster",
      users: users.length,
      staff: staffRead.names.length || staffDuties.length,
      slots: previewSlots,
      staffDuties: staffDuties.length > 0 ? dutyPreview(staffDuties) : undefined,
      warnings: warnings.slice(0, 30),
    },
    payload: {
      kind: "roster",
      users,
      staff: staffRead.names,
      replaceStaff: staffRead.replace,
      schedule,
      staffDuties: staffDuties.length > 0 ? staffDuties : undefined,
    },
  };
}

function parseStaffDutyWorkbook(
  sheet: ExcelJS.Worksheet,
  warnings: string[],
): { preview: SheetPreview; payload: SheetPayload } {
  const staffDuties = readStaffDuties(sheet, warnings);
  if (staffDuties.length === 0) throw new ValidationError("職員勤務に職員がいません");
  return {
    preview: {
      kind: "staff-duty",
      users: 0,
      staff: staffDuties.length,
      slots: [],
      staffDuties: dutyPreview(staffDuties),
      warnings: warnings.slice(0, 30),
    },
    payload: {
      kind: "staff-duty",
      users: [],
      staff: staffDuties.map((item) => item.name),
      replaceStaff: false,
      schedule: {},
      staffDuties,
    },
  };
}

function dutyPreview(staffDuties: StaffDutyImport[]): SheetDutyPreview[] {
  return staffDuties.map((item) => ({
    name: item.name,
    recorded: DUTY_WEEKDAYS.filter((weekday) => {
      const day = item.days[weekday];
      return Boolean(day.status || day.start || day.end);
    }).length,
  }));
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

type DutyColumns = { status: number; start: number; end: number };

function readStaffDuties(sheet: ExcelJS.Worksheet, warnings: string[]): StaffDutyImport[] {
  const header = findDutyHeader(sheet);
  if (header.nameCol == null) throw new ValidationError("職員勤務の見出し（職員名）がありません");
  const missing = DUTY_WEEKDAYS.filter((weekday) => header.days[weekday] == null);
  if (missing.length === DUTY_WEEKDAYS.length) {
    throw new ValidationError("職員勤務の曜日の列（勤務状況・開始・終了）がありません");
  }
  for (const weekday of missing) {
    warnings.push(`${weekdayLabels[weekday]}曜の勤務列がないため、その曜日は空欄として扱います`);
  }
  const duties: StaffDutyImport[] = [];
  const seen = new Set<string>();
  let blanks = 0;
  const start = header.row + 1;
  for (let row = start; row <= Math.min(sheet.rowCount || start, start + 200); row += 1) {
    const raw = cellText(sheet.getRow(row).getCell(header.nameCol).value).replace(/\u3000/g, " ");
    if (!raw.trim()) {
      // A blank row after the staff block ends the list, even if a later note follows.
      if (duties.length > 0) break;
      blanks += 1;
      if (blanks >= 8) break;
      continue;
    }
    blanks = 0;
    if (/職員名|氏名|名前/.test(raw) && duties.length === 0) continue;
    if (isDutyFooterRow(sheet, row, header, raw)) break;
    const name = cleanName(raw);
    if (!name) continue;
    if (seen.has(name)) {
      warnings.push(`${name} が職員勤務で重複しているため、あとの行を使います`);
      const index = duties.findIndex((item) => item.name === name);
      if (index >= 0) duties.splice(index, 1);
    }
    seen.add(name);
    const days = emptyWeekDuty();
    for (const weekday of DUTY_WEEKDAYS) {
      const cols = header.days[weekday];
      if (!cols) continue;
      days[weekday] = {
        status: normalizeDutyStatus(cellText(sheet.getRow(row).getCell(cols.status).value)),
        start: readDutyTime(sheet.getRow(row).getCell(cols.start).value, name, weekday, "開始", warnings),
        end: readDutyTime(sheet.getRow(row).getCell(cols.end).value, name, weekday, "終了", warnings),
      };
    }
    duties.push({ name, days });
    if (duties.length > 100) throw new ValidationError("職員は100人までです");
  }
  return duties;
}

function isDutyFooterRow(
  sheet: ExcelJS.Worksheet,
  row: number,
  header: { nameCol: number | null; days: Partial<Record<DutyWeekday, DutyColumns>> },
  raw: string,
): boolean {
  const nameCol = header.nameCol ?? 1;
  const cell = sheet.getRow(row).getCell(nameCol);
  if (cell.isMerged) {
    const merges = sheet.model.merges ?? [];
    const mergedAcross = merges.some((range) => {
      const match = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
      if (!match) return false;
      const startRow = Number(match[2]);
      const endRow = Number(match[4]);
      if (row < startRow || row > endRow) return false;
      return match[1] !== match[3];
    });
    if (mergedAcross) return true;
  }
  const text = raw.trim();
  if (text.length > 40) return true;
  if (/[。．]|今後|予定表|プルダウン|照合/.test(text)) return true;
  for (const weekday of DUTY_WEEKDAYS) {
    const cols = header.days[weekday];
    if (!cols) continue;
    const status = cellText(sheet.getRow(row).getCell(cols.status).value).replace(/\u3000/g, " ").trim();
    if (status && status === text) return true;
  }
  return false;
}

function readDutyTime(
  value: ExcelJS.CellValue,
  name: string,
  weekday: DutyWeekday,
  label: string,
  warnings: string[],
): string {
  if (value == null || value === "") return "";
  const parsed = excelDutyTime(value);
  if (parsed) return parsed;
  const raw = typeof value === "string" || typeof value === "number" ? String(value).trim() : cellText(value).trim();
  if (!raw) return "";
  warnings.push(`${name} の${weekdayLabels[weekday]}曜の${label}を時刻として読めませんでした`);
  return "";
}

function excelDutyTime(value: ExcelJS.CellValue): string {
  if (value == null || value === "") return "";
  if (typeof value === "number") return normalizeDutyTime(value);
  if (value instanceof Date) return normalizeDutyTime(value);
  if (typeof value === "string") return normalizeDutyTime(value);
  if (typeof value === "object") {
    if ("result" in value && value.result != null) return excelDutyTime(value.result as ExcelJS.CellValue);
    if ("text" in value && value.text != null) return normalizeDutyTime(String(value.text));
    if ("richText" in value && Array.isArray(value.richText)) {
      return normalizeDutyTime(value.richText.map((part) => part.text ?? "").join(""));
    }
  }
  return "";
}

function findDutyHeader(sheet: ExcelJS.Worksheet): {
  row: number;
  nameCol: number | null;
  days: Partial<Record<DutyWeekday, DutyColumns>>;
} {
  const maxRow = Math.min(sheet.rowCount || 1, 12);
  let nameCol: number | null = null;
  let headerRow = 0;
  const weekdayAt = new Map<number, DutyWeekday>();
  const labels: { row: number; col: number; text: string }[] = [];

  for (let row = 1; row <= maxRow; row += 1) {
    sheet.getRow(row).eachCell({ includeEmpty: false }, (cell, col) => {
      const text = cellText(cell.value).replace(/\u3000/g, "").replace(/\s+/g, "");
      if (!text) return;
      labels.push({ row, col, text });
      if (nameCol == null && /職員名|職員氏名|氏名|名前/.test(text) && !text.includes("勤務")) {
        nameCol = col;
        headerRow = Math.max(headerRow, row);
      }
      const weekday = weekdayFromHeader(text);
      if (weekday) weekdayAt.set(col, weekday);
    });
  }

  const days: Partial<Record<DutyWeekday, DutyColumns>> = {};
  const statusCols = labels.filter((item) => item.text.includes("勤務状況") || item.text === "状況");
  for (const status of statusCols) {
    const weekday = weekdayForColumn(status.col, weekdayAt, status.text);
    if (!weekday || days[weekday]) continue;
    const start = findNearby(labels, status.row, status.col, "開始");
    const end = findNearby(labels, status.row, status.col, "終了");
    days[weekday] = {
      status: status.col,
      start: start ?? status.col + 1,
      end: end ?? status.col + 2,
    };
    headerRow = Math.max(headerRow, status.row);
  }

  if (Object.keys(days).length === 0 && nameCol != null) {
    let col = nameCol + 1;
    for (const weekday of DUTY_WEEKDAYS) {
      days[weekday] = { status: col, start: col + 1, end: col + 2 };
      col += 3;
    }
    headerRow = Math.max(headerRow, 1);
  }

  return { row: headerRow || 1, nameCol, days };
}

function weekdayFromHeader(text: string): DutyWeekday | null {
  if (text.includes("月曜") || text === "月") return "1";
  if (text.includes("火曜") || text === "火") return "2";
  if (text.includes("水曜") || text === "水") return "3";
  if (text.includes("木曜") || text === "木") return "4";
  if (text.includes("金曜") || text === "金") return "5";
  return null;
}

function weekdayForColumn(col: number, weekdayAt: Map<number, DutyWeekday>, text: string): DutyWeekday | null {
  const fromText = weekdayFromHeader(text);
  if (fromText) return fromText;
  for (let cursor = col; cursor >= 1; cursor -= 1) {
    const found = weekdayAt.get(cursor);
    if (found) return found;
  }
  return null;
}

function findNearby(
  labels: { row: number; col: number; text: string }[],
  row: number,
  col: number,
  needle: string,
): number | null {
  const sameRow = labels.find((item) => item.row === row && item.col > col && item.col <= col + 3 && item.text.includes(needle));
  if (sameRow) return sameRow.col;
  const nextRow = labels.find((item) => item.row === row + 1 && item.col >= col && item.col <= col + 3 && item.text.includes(needle));
  return nextRow?.col ?? null;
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
