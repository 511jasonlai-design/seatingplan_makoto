import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { defaultSettings } from "./defaults";
import { parseWorkbook, sanitizeSheetPayload } from "./sheet-parse";
import { emptyWeekDuty, hasRecordedDuty, normalizeDutyTime, normalizeWeekDuty } from "./staff-duty";

test("duty times accept excel numbers, clocks, and blanks", () => {
  assert.equal(normalizeDutyTime(""), "");
  assert.equal(normalizeDutyTime("9:00"), "09:00");
  assert.equal(normalizeDutyTime("09:30"), "09:30");
  assert.equal(normalizeDutyTime("９：１５"), "09:15");
  assert.equal(normalizeDutyTime(0.375), "09:00");
  assert.equal(normalizeDutyTime(new Date(Date.UTC(1899, 11, 30, 17, 0))), "17:00");
  assert.equal(normalizeDutyTime("not-a-time"), "");
});

test("missing duty data stays empty rather than failing", () => {
  assert.equal(hasRecordedDuty(undefined), false);
  assert.equal(hasRecordedDuty(emptyWeekDuty()), false);
  const duty = normalizeWeekDuty({ "1": { status: "出勤（正）", start: "9:00", end: "17:00" } });
  assert.equal(duty["1"].start, "09:00");
  assert.equal(duty["2"].status, "");
  assert.equal(hasRecordedDuty(duty), true);
});

test("staff duty workbook imports without a member list", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("職員勤務");
  sheet.getCell("A1").value = "職員勤務";
  sheet.getCell("A2").value =
    "通常は「出勤」のまま使用します。勤務時間に変更がある職員のみ、曜日ごとの開始・終了時刻を入力してください。開始・終了が空欄の場合は、その曜日の全時間帯で選択可能として扱います。";
  sheet.getCell("A3").value = "職員名";
  sheet.getCell("B3").value = "月曜日";
  sheet.getCell("E3").value = "火曜日";
  sheet.getCell("H3").value = "水曜日";
  sheet.getCell("K3").value = "木曜日";
  sheet.getCell("N3").value = "金曜日";
  const labels = ["勤務状況", "開始", "終了"];
  for (let day = 0; day < 5; day += 1) {
    for (let i = 0; i < 3; i += 1) {
      sheet.getRow(4).getCell(2 + day * 3 + i).value = labels[i];
    }
  }
  sheet.getCell("A5").value = "青木 直樹";
  sheet.getCell("B5").value = "出勤（正）";
  sheet.getCell("C5").value = "09:00";
  sheet.getCell("D5").value = "17:00";
  sheet.getCell("E5").value = "出勤（パ）";
  sheet.getCell("F5").value = 10 / 24;
  sheet.getCell("G5").value = 15 / 24;
  sheet.getCell("H5").value = "休み（パ）";
  sheet.getCell("K5").value = "出勤（外）";
  sheet.getCell("A6").value = "石川　真由";
  sheet.getCell("B6").value = "出勤（正）";

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const parsed = await parseWorkbook(buffer, defaultSettings().slots);
  assert.equal(parsed.payload.kind, "staff-duty");
  assert.equal(parsed.payload.users.length, 0);
  assert.equal(parsed.payload.replaceStaff, false);
  assert.deepEqual(parsed.payload.schedule, {});
  assert.equal(parsed.payload.staffDuties?.length, 2);
  const aoki = parsed.payload.staffDuties?.find((item) => item.name === "青木 直樹");
  const ishikawa = parsed.payload.staffDuties?.find((item) => item.name === "石川 真由");
  assert.equal(aoki?.days["1"].status, "出勤（正）");
  assert.equal(aoki?.days["1"].start, "09:00");
  assert.equal(aoki?.days["1"].end, "17:00");
  assert.equal(aoki?.days["2"].status, "出勤（パ）");
  assert.equal(aoki?.days["2"].start, "10:00");
  assert.equal(aoki?.days["2"].end, "15:00");
  assert.equal(aoki?.days["3"].status, "休み（パ）");
  assert.equal(aoki?.days["3"].start, "");
  assert.equal(aoki?.days["4"].status, "出勤（外）");
  assert.equal(aoki?.days["5"].status, "");
  assert.equal(ishikawa?.days["1"].status, "出勤（正）");
  assert.equal(parsed.preview.kind, "staff-duty");
  assert.equal(parsed.preview.users, 0);
  assert.equal(parsed.preview.staff, 2);
});

test("staff duty payload sanitizes names and does not require users", () => {
  const payload = sanitizeSheetPayload({
    kind: "staff-duty",
    staffDuties: [
      { name: "青木 直樹", days: { "1": { status: "出勤（正）", start: "9:00", end: "17:00" } } },
      { name: "青木 直樹", days: { "1": { status: "休み（パ）" } } },
    ],
  });
  assert.equal(payload.kind, "staff-duty");
  assert.equal(payload.users.length, 0);
  assert.equal(payload.replaceStaff, false);
  assert.equal(payload.staffDuties?.length, 1);
  assert.equal(payload.staffDuties?.[0]?.days["1"].start, "09:00");
});

test("staff duty parser keeps 16 staff and ignores a merged footer note", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("職員勤務");
  sheet.getCell("A1").value = "職員勤務";
  sheet.getCell("A2").value =
    "通常は「出勤」のまま使用します。勤務時間に変更がある職員のみ、曜日ごとの開始・終了時刻を入力してください。開始・終了が空欄の場合は、その曜日の全時間帯で選択可能として扱います。";
  sheet.getCell("A4").value = "職員名";
  const days = ["月曜日", "火曜日", "水曜日", "木曜日", "金曜日"];
  for (let day = 0; day < days.length; day += 1) {
    const col = 2 + day * 3;
    sheet.getCell(4, col).value = days[day];
    sheet.getCell(5, col).value = "勤務状況";
    sheet.getCell(5, col + 1).value = "開始";
    sheet.getCell(5, col + 2).value = "終了";
  }
  const names = [
    "青木 直樹",
    "石川 真由",
    "上田 碧",
    "小川 彩",
    "川口 湊",
    "橋本 圭",
    "見本 職員07",
    "見本 職員08",
    "見本 職員09",
    "見本 職員10",
    "見本 職員11",
    "見本 職員12",
    "見本 職員13",
    "見本 職員14",
    "見本 職員15",
    "見本 職員16",
  ];
  names.forEach((name, index) => {
    const row = 6 + index;
    sheet.getCell(row, 1).value = name;
    sheet.getCell(row, 2).value = "出勤（正）";
    sheet.getCell(row, 3).value = "09:00";
    sheet.getCell(row, 4).value = "17:00";
    sheet.getCell(row, 5).value = index === 0 ? "出勤（パ）" : "出勤（正）";
    if (index === 0) {
      sheet.getCell(row, 6).value = "10:00";
      sheet.getCell(row, 7).value = "15:00";
    }
  });
  sheet.mergeCells("A23:P23");
  sheet.getCell("A23").value =
    "今後の予定表では、便の曜日・時刻とこの勤務情報を照合し、勤務中の職員だけを担当者プルダウンに表示する予定です。";

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const parsed = await parseWorkbook(buffer, defaultSettings().slots);
  assert.equal(parsed.payload.kind, "staff-duty");
  assert.equal(parsed.payload.staffDuties?.length, 16);
  assert.deepEqual(
    parsed.payload.staffDuties?.map((item) => item.name),
    names,
  );
  assert.equal(parsed.preview.staff, 16);
  const first = parsed.payload.staffDuties?.[0];
  assert.equal(first?.days["1"].status, "出勤（正）");
  assert.equal(first?.days["1"].start, "09:00");
  assert.equal(first?.days["1"].end, "17:00");
  assert.equal(first?.days["2"].status, "出勤（パ）");
  assert.equal(first?.days["2"].start, "10:00");
  assert.equal(first?.days["2"].end, "15:00");
  assert.equal(
    parsed.payload.staffDuties?.some((item) => item.name.includes("今後の予定表")),
    false,
  );
});

test("existing member list import still works", async () => {
  const workbook = new ExcelJS.Workbook();
  const members = workbook.addWorksheet("メンバーリスト");
  members.getCell("A1").value = "座號";
  members.getCell("B1").value = "姓名";
  members.getCell("D1").value = "職員姓名";
  members.getCell("A2").value = 1;
  members.getCell("B2").value = "1. 山田 太郎";
  members.getCell("D2").value = "青木 直樹";
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const parsed = await parseWorkbook(buffer, defaultSettings().slots);
  assert.equal(parsed.payload.kind, "roster");
  assert.deepEqual(
    parsed.payload.users.map((user) => user.name),
    ["山田 太郎"],
  );
  assert.deepEqual(parsed.payload.staff, ["青木 直樹"]);
});
