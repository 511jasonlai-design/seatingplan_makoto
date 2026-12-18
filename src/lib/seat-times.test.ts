import test from "node:test";
import assert from "node:assert/strict";
import { defaultSettings } from "./defaults";
import { changeTime, seatRows } from "./seat-times";
import { boundaries } from "./quarter";
import { validateSlots } from "./validate";
import { emptySlot, materializeSlots, movePerson, setAttendance, unplacedAttendance, locationLabel } from "./slot-ops";

const settings = defaultSettings();
const people = ["a","b","c","d"].map(id => ({ id, name: id, number: null, kind: "user" as const }));
const base = setAttendance(emptySlot(settings), people);
const key = "A:1";
const times = people.map(({id},start) => ({ id, key, start, end: start+1 }));

test("同じ席を4人で使い、保存・再表示・出勤変更で維持する", () => {
  const { next, error } = changeTime(base,4,undefined,[...times].reverse());
  assert.equal(error, "");
  const stored = validateSlots(JSON.parse(JSON.stringify({t0900:next})),settings);
  const slot = materializeSlots(stored,settings).t0900;
  assert.deepEqual(seatRows(slot,key,4),times);
  assert.equal(unplacedAttendance(slot).length,0);
  assert.equal(setAttendance(slot,people.slice(1)).timed?.length,3);
  assert.deepEqual(changeTime(slot,4,times[1],[]).next.timed?.length,3);
  assert.equal(base.timed,undefined);
});

test("全時間から途中移動への変更と一部の解除、再配置", () => {
  const full = movePerson(base,people[0],{type:"seat",key});
  const old = seatRows(full,key,4)[0];
  const second = {id:"a",key:"B:7",start:1,end:4};
  const split = changeTime(full,4,old,[times[0],second]).next;
  assert.equal(split.seats[key],null);
  assert.equal(locationLabel(split,"a",settings.tables,boundaries("09:00-10:00")),"A卓 1 09:00〜09:15、B卓 7 09:15〜10:00");
  assert.deepEqual(changeTime(split,4,second,[]).next.timed,[times[0]]);
  assert.equal(movePerson(split,people[1],{type:"seat",key}),split);
  assert.equal(movePerson(split,people[0],{type:"pool"}).timed?.length,0);
  assert.equal(changeTime(changeTime(split,4,second,[]).next,4,times[0],[old]).next.seats[key]?.id,"a");
});

test("座席と人の重複、枠外、欠席、存在しない席を保存しない", () => {
  for (const row of [{...times[0],id:"b"},{...times[0],key:"B:7"},{...times[2],end:5},
    {...times[2],key:"X:1"},{...times[2],id:"unknown"},{...times[2],start:2.5}]) {
    assert.throws(() => validateSlots({t0900:{...base,timed:[times[0],row]}},settings));
  }
  const full = movePerson(base,people[0],{type:"seat",key});
  assert.throws(() => validateSlots({t0900:{...full,timed:[times[1]]}},settings));
  assert.throws(() => validateSlots({t0900:{...base,absent:[people[0]],timed:[times[0]]}},settings));
});

test("30分枠と時刻のない任意の枠", () => {
  assert.deepEqual(boundaries("15:00～15:30"),["15:00","15:15","15:30"]);
  assert.deepEqual(boundaries("午前"),[]);
  assert.throws(() => validateSlots({t1530:{...base,timed:times}},settings));
  assert.equal(validateSlots({t1530:{...base,timed:times.slice(0,2)}},settings).t1530.timed?.length,2);
});
