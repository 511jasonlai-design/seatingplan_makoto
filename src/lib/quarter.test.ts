import {test} from "node:test";
import assert from "node:assert/strict";
import {boundaries,conflict,firstGap} from "./quarter";
const first={person:1,seat:1,start:0,end:2};
test("hour and last half-hour",()=>{
  assert.deepEqual(boundaries("10:00-11:00"),["10:00","10:15","10:30","10:45","11:00"]);
  assert.deepEqual(boundaries("15:00-15:30"),["15:00","15:15","15:30"]);
});
test("mid-hour move plus seat reuse",()=>{
  assert.equal(conflict([first,{person:1,seat:13,start:2,end:4},{person:2,seat:1,start:2,end:4}],4),"");
});
test("reject seat and person conflicts",()=>{
  assert.ok(conflict([first,{...first,person:3}],4));
  assert.ok(conflict([first,{...first,seat:3}],4));
  assert.ok(conflict([{...first,end:3}],2));
  assert.ok(conflict([{...first,start:2}],4));
});
test("gap ends at next booking",()=>{
  assert.deepEqual(firstGap([first,{...first,start:3,end:4}],1,4),{start:2,end:3});
});
