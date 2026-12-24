import { emptySlot, movePerson, seatKey, timedPerson } from "./slot-ops";
import type { PersonRef, Settings, SlotState, TimedPerson } from "./types";

export const sampleUserRows: { id: string; number: number; name: string }[] = [
  { id: "sample_u01", number: 1, name: "山田 太郎" },
  { id: "sample_u02", number: 2, name: "佐藤 花子" },
  { id: "sample_u03", number: 3, name: "鈴木 一郎" },
  { id: "sample_u04", number: 4, name: "高橋 美咲" },
  { id: "sample_u05", number: 5, name: "伊藤 健太" },
  { id: "sample_u06", number: 6, name: "中村 大輔" },
  { id: "sample_u07", number: 7, name: "小林 結衣" },
  { id: "sample_u08", number: 8, name: "吉田 陽菜" },
  { id: "sample_u09", number: 9, name: "近藤 蓮" },
  { id: "sample_u10", number: 10, name: "前田 さくら" },
  { id: "sample_u11", number: 11, name: "村上 翔太" },
  { id: "sample_u12", number: 12, name: "藤田 凛" },
  { id: "sample_u13", number: 13, name: "井上 葵" },
  { id: "sample_u14", number: 14, name: "木村 海斗" },
  { id: "sample_u15", number: 15, name: "林 結菜" },
  { id: "sample_u16", number: 16, name: "斎藤 蒼" },
];

export const sampleStaffRows: { id: string; name: string }[] = [
  { id: "sample_s01", name: "青木 直樹" },
  { id: "sample_s02", name: "石川 真由" },
  { id: "sample_s03", name: "上田 碧" },
  { id: "sample_s04", name: "小川 彩" },
  { id: "sample_s05", name: "川口 湊" },
  { id: "sample_s06", name: "橋本 圭" },
];

function user(number: number): PersonRef {
  const row = sampleUserRows.find((item) => item.number === number);
  if (!row) throw new Error("missing sample user");
  return { id: row.id, name: row.name, number: row.number, kind: "user" };
}

function staff(index: number): PersonRef {
  const row = sampleStaffRows[index];
  if (!row) throw new Error("missing sample staff");
  return { id: row.id, name: row.name, number: null, kind: "staff" };
}

function full(slot: SlotState, person: PersonRef): TimedPerson {
  return timedPerson(person, slot.quarterCount);
}

function put(slot: SlotState, tableId: string, seat: number, person: PersonRef | null) {
  slot.seats[seatKey(tableId, seat)] = person ? [full(slot, person)] : [];
}

function area(slot: SlotState, id: string) {
  const found = slot.areas.find((item) => item.id === id);
  if (!found) throw new Error(`missing area ${id}`);
  return found;
}

function note(slot: SlotState, id: string, value: string) {
  const found = slot.notes.find((item) => item.id === id);
  if (found) found.value = value;
}

// 見本も編集後は sample が残る。初回保存前の旧見本だけ、同じ企業の就労欄に揃える。
export function readDaySlots(data: Record<string, unknown>, version: number): Record<string, SlotState> {
  if (!data.slots || typeof data.slots !== "object") return {};
  const slots = data.slots as Record<string, SlotState>;
  if (data.sample !== true || version !== 1 || !Array.isArray(slots.t1000?.areas)) return slots;
  let mid = slots.t1000;
  for (const [company, id] of [["momo", "sample_u10"], ["sunray", "sample_u13"]]) {
    const person = mid.areas.find(a => a.id === `area-${company}-support`)?.people.find(p => p.id === id);
    if (person) mid = movePerson(mid, person, { type: "area-people", areaId: `area-${company}-work` });
  }
  return { ...slots, t1000: mid };
}

export function buildSampleSlots(settings: Settings): { today: Record<string, SlotState>; yesterday: Record<string, SlotState> } {
  const present = sampleUserRows.filter((item) => item.number !== 16).map((item) => user(item.number));
  const absent = [user(16)];
  const duty = [staff(0), staff(1), staff(2), staff(3)];

  const morning = emptySlot(settings, null);
  morning.attendance = present;
  morning.absent = absent;
  morning.staffOnDuty = duty;
  put(morning, "A", 1, user(1));
  put(morning, "A", 6, user(2));
  put(morning, "A", 2, user(3));
  put(morning, "A", 5, user(4));
  put(morning, "A", 4, user(5));
  put(morning, "B", 13, user(8));
  put(morning, "C", 9, user(9));
  put(morning, "C", 10, user(11));
  put(morning, "E", 19, user(12));
  const momo = area(morning, "area-momo-work");
  momo.people = [full(morning, user(13)), full(morning, user(14))];
  momo.tanto = "青木 直樹";
  momo.staff = [full(morning, staff(0))];
  area(morning, "area-sunray-work").people = [full(morning, user(10))];
  area(morning, "area-sunray-work").tanto = "石川 真由";
  morning.consultation = [full(morning, user(15))];
  note(morning, "note-support", "青木 直樹");
  note(morning, "note-transport", "8時台あり");
  morning.memo = "見本の配置です。氏名は架空です。実名は名簿画面から取り込んでください。";

  const mid = emptySlot(settings, morning);
  put(mid, "A", 1, user(2));
  put(mid, "A", 6, user(3));
  put(mid, "A", 2, user(4));
  put(mid, "B", 7, user(1));
  put(mid, "B", 8, user(5));
  put(mid, "D", 11, user(12));
  put(mid, "F", 21, user(6));
  const wilbee = area(mid, "area-a-farm-work");
  wilbee.name = "ウィルビー";
  wilbee.people = [full(mid, user(9)), full(mid, user(11))];
  wilbee.tanto = "上田 碧";
  area(mid, "area-momo-support").people = [full(mid, user(8))];
  area(mid, "area-momo-work").people = [full(mid, user(10))];
  area(mid, "area-sunray-work").people = [full(mid, user(13))];
  mid.consultation = [full(mid, user(15))];
  mid.absent = absent;
  mid.attendance = present;
  note(mid, "note-transport", "片道1名");
  note(mid, "note-support", "石川 真由");
  mid.memo = "作業場所の名前は、この時間だけ変えられます。";

  const yesterday = emptySlot(settings, null);
  yesterday.attendance = present.slice(0, 12);
  yesterday.absent = [user(13), user(14), user(15), user(16)];
  yesterday.staffOnDuty = [staff(0), staff(4), staff(5)];
  put(yesterday, "A", 1, user(1));
  put(yesterday, "A", 6, user(2));
  put(yesterday, "C", 9, user(3));
  put(yesterday, "C", 10, user(4));
  put(yesterday, "E", 19, user(5));
  area(yesterday, "area-tsurusaki").people = [full(yesterday, user(6)), full(yesterday, user(7))];
  area(yesterday, "area-tsurusaki").tanto = "橋本 圭";
  note(yesterday, "note-key", "小川 彩");
  yesterday.memo = "見本（前日）です。";

  return {
    today: { t0900: morning, t1000: mid },
    yesterday: { t0900: yesterday },
  };
}
