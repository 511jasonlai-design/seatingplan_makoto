import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { defaultSettings } from "./defaults";
import { parseWorkbook } from "./sheet-parse";
import { allowedSheetHost, spreadsheetIdFromUrl } from "./sheet-url";

test("spreadsheet url keeps only a google sheet id", () => {
  assert.equal(
    spreadsheetIdFromUrl("https://docs.google.com/spreadsheets/d/abcDEF1234567890_-/edit?gid=0#gid=0"),
    "abcDEF1234567890_-",
  );
  assert.equal(spreadsheetIdFromUrl("https://evil.example/spreadsheets/d/abcDEF1234567890_-/edit"), null);
  assert.equal(spreadsheetIdFromUrl("http://docs.google.com/spreadsheets/d/abcDEF1234567890_-/edit"), null);
  assert.equal(spreadsheetIdFromUrl("https://docs.google.com.evil.com/spreadsheets/d/abcDEF1234567890_-"), null);
  assert.equal(allowedSheetHost("docs.google.com"), true);
  assert.equal(allowedSheetHost("doc-0s-docs.googleusercontent.com"), true);
  assert.equal(allowedSheetHost("docs.google.com.evil.com"), false);
  assert.equal(allowedSheetHost("evilgoogleusercontent.com"), false);
});

test("workbook import reads headers by position and matches numbers", async () => {
  const workbook = new ExcelJS.Workbook();
  const members = workbook.addWorksheet("メンバーリスト");
  members.getCell("A1").value = "座號";
  members.getCell("B1").value = "姓名";
  members.getCell("D1").value = "職員姓名";
  members.getCell("A2").value = 1;
  members.getCell("B2").value = "1. 山田 太郎";
  members.getCell("D2").value = "青木\u3000直樹";
  members.getCell("A3").value = 2;
  members.getCell("B3").value = "2. 佐藤 花子";
  members.getCell("A4").value = 3;
  members.getCell("B4").value = "3. 鈴木 一郎";

  const monday = workbook.addWorksheet("月曜利用者出勤");
  monday.getCell("E2").value = "月0900-1000";
  monday.getCell("H2").value = "1000-1100";
  monday.getCell("E3").value = "1. 山田 太郎";
  monday.getCell("F3").value = "2. 佐藤 花子";
  monday.getCell("H4").value = "1. 山田 太郎";
  monday.getCell("A17").value = "月1300-1400";
  monday.getCell("F17").value = "1400-1500";
  monday.getCell("E18").value = "3. 鈴木 一郎";
  monday.getCell("F18").value = "9. 架空 次郎";

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const parsed = await parseWorkbook(buffer, defaultSettings().slots);
  assert.deepEqual(
    parsed.payload.users.map((user) => user.name),
    ["山田 太郎", "佐藤 花子", "鈴木 一郎"],
  );
  assert.deepEqual(parsed.payload.staff, ["青木 直樹"]);
  assert.equal(parsed.payload.replaceStaff, true);
  const mondayPlan = parsed.payload.schedule["1"];
  assert.deepEqual(mondayPlan.t0900, [1, 2]);
  assert.deepEqual(mondayPlan.t1000, [1]);
  assert.deepEqual(mondayPlan.t1300, [3]);
  assert.deepEqual(mondayPlan.t1400, []);
  assert.equal(mondayPlan.t1100, undefined);
  assert.equal(mondayPlan.t1530, undefined);
  const morning = parsed.preview.slots.find((slot) => slot.weekday === 1 && slot.slotId === "t0900");
  const late = parsed.preview.slots.find((slot) => slot.weekday === 1 && slot.slotId === "t1400");
  assert.equal(morning?.count, 2);
  assert.equal(late?.count, 0);
  assert.equal(late?.unmatched, 1);
  assert.equal(parsed.preview.slots.some((slot) => slot.slotId === "t1530"), false);
  assert.ok(parsed.preview.warnings.some((warning) => warning.includes("番号 9")));
  assert.equal(JSON.stringify(parsed).includes("架空"), false);
});
