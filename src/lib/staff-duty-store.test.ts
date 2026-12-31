import assert from "node:assert/strict";
import test from "node:test";
import { emptyWeekDuty } from "./staff-duty";
import { applySheetImport, listPeople, loadSchedule, updatePerson } from "./store";

test("staff duty import stores times without wiping users or weekday attendance", async () => {
  const beforePeople = await listPeople("preview", "honmachi");
  const beforeUsers = beforePeople.filter((person) => person.kind === "user" && person.active);
  const beforeStaff = beforePeople.filter((person) => person.kind === "staff");
  for (const person of beforeStaff) {
    assert.ok(person.duty);
  }
  const beforeSchedule = await loadSchedule("preview", "honmachi");

  const duty = emptyWeekDuty();
  duty["1"] = { status: "出勤（正）", start: "09:00", end: "17:00" };
  duty["2"] = { status: "出勤（パ）", start: "10:00", end: "15:00" };
  duty["3"] = { status: "休み（パ）", start: "", end: "" };

  const result = await applySheetImport("preview", "honmachi", {
    kind: "staff-duty",
    users: [],
    staff: ["青木 直樹", "架空 職員"],
    replaceStaff: false,
    schedule: {},
    staffDuties: [
      { name: "青木 直樹", days: duty },
      { name: "架空 職員", days: duty },
    ],
  });
  assert.equal(result.users, 0);
  assert.equal(result.weekdays, 0);
  assert.equal(result.staffDuties, 2);

  const afterPeople = await listPeople("preview", "honmachi");
  const afterUsers = afterPeople.filter((person) => person.kind === "user" && person.active);
  assert.deepEqual(
    afterUsers.map((person) => person.id).sort(),
    beforeUsers.map((person) => person.id).sort(),
  );
  const afterSchedule = await loadSchedule("preview", "honmachi");
  assert.deepEqual(afterSchedule.schedule, beforeSchedule.schedule);

  const aoki = afterPeople.find((person) => person.kind === "staff" && person.name === "青木 直樹");
  const added = afterPeople.find((person) => person.kind === "staff" && person.name === "架空 職員");
  assert.equal(aoki?.duty?.["1"].start, "09:00");
  assert.equal(aoki?.duty?.["2"].status, "出勤（パ）");
  assert.equal(added?.duty?.["3"].status, "休み（パ）");

  if (!aoki) throw new Error("missing staff");
  const edited = emptyWeekDuty();
  edited["5"] = { status: "出勤（外）", start: "13:00", end: "16:00" };
  const updated = await updatePerson("preview", "honmachi", aoki.id, { duty: edited });
  assert.equal(updated.person.duty?.["5"].status, "出勤（外）");
  assert.equal(updated.person.duty?.["5"].end, "16:00");
  assert.equal(updated.person.duty?.["1"].status, "");
});

test("existing user roster import still replaces users and weekday attendance", async () => {
  const result = await applySheetImport("preview", "johoku", {
    kind: "roster",
    users: [
      { number: 1, name: "山田 太郎" },
      { number: 2, name: "佐藤 花子" },
    ],
    staff: ["青木 直樹"],
    replaceStaff: true,
    schedule: { "1": { t0900: [1] } },
  });
  assert.equal(result.users, 2);
  assert.equal(result.staff, 1);
  assert.equal(result.weekdays, 1);
  const people = await listPeople("preview", "johoku");
  assert.equal(people.filter((person) => person.kind === "user" && person.active).length, 2);
  const schedule = await loadSchedule("preview", "johoku");
  const yamada = people.find((person) => person.kind === "user" && person.number === 1);
  assert.ok(yamada);
  assert.deepEqual(schedule.schedule.days["1"]?.t0900, [yamada.id]);
});
