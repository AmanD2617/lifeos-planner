import test from 'node:test';
import assert from 'node:assert/strict';
import type { Plan, ScheduleBlock } from '../lib/contract';
import { planSchema, snapshotSchema } from '../lib/server/validation';
import { plannedMinutes, progress, completedMinutes } from '../lib/planner';
import { scheduleAt, scheduleRows, saveSchedule } from '../lib/schedule';
import { readBackup, serializeBackup } from '../lib/client';

const monday = '2027-02-01';
const first: ScheduleBlock = {
  id: 'abcdef00-0000-4000-8000-000000000001',
  title: 'First', kind: 'focus', days: [1, 2], start: '08:30',
  minutes: 90, light: { minutes: 45, detail: 'Short practice' },
};
const second: ScheduleBlock = {
  ...first, id: 'abcdef00-0000-4000-8000-000000000002',
  title: 'Second', start: '11:00', minutes: 60, light: {},
};
const third: ScheduleBlock = {
  ...first, id: 'abcdef00-0000-4000-8000-000000000003',
  title: 'Third', start: '12:30', minutes: 30, light: undefined,
};
const routine: ScheduleBlock = {
  ...third, id: 'abcdef00-0000-4000-8000-000000000004',
  title: 'Routine', start: '07:00', kind: 'routine',
};
const weekend: ScheduleBlock = {
  ...first, id: 'abcdef00-0000-4000-8000-000000000005',
  title: 'Weekend', days: [0,6], light: {},
};
const empty: Plan = {jobs: [], days: {}};
const build = () => saveSchedule(empty, monday, [third, second, first, routine, weekend]);

test('effective dates preserve owner history and never populate unrelated workspaces', () => {
  const plan = build();
  assert.equal(empty.schedule, undefined);
  assert.equal(scheduleAt(plan,'2027-01-31'),undefined);
  assert.equal(plannedMinutes('2027-01-31',{},true,plan),plannedMinutes('2027-01-31',{},true));
  assert.equal(plannedMinutes('2027-01-31',{},false,plan),0);
  assert.equal(plannedMinutes(monday,{},false,empty),0);
  assert.equal(plannedMinutes(monday,{},true,plan),180);
  assert.equal(plannedMinutes(monday,{},false,plan),180);
  assert.equal(plannedMinutes('2027-02-03',{},true,plan),0);
  for(const date of ['2027-02-06','2027-02-07']) {
    assert.deepEqual(scheduleRows(plan,date).map(x=>x.title),['Weekend']);
    assert.equal(plannedMinutes(date,{mode:'Light'},true,plan),90);
  }
  const edited = saveSchedule(plan,'2027-02-08',[]);
  assert.equal(scheduleRows(edited,monday).length,4);
  assert.equal(plannedMinutes('2027-02-08',{},true,edited),0);
  assert.equal(scheduleRows(plan,'2027-02-08').length,4);
  assert.equal(saveSchedule(edited,'2027-02-08',[first]).schedule?.length,2);
});

test('Light reuses identity, compresses locally with one break, mode switch restores progress',()=>{
  const plan = build();
  const day = plan.days[monday] = {
    mode:'Light', 0:true, 1:true, scheduleDone:[second.id,third.id],
    custom:[{title:'Personal',id:'abcdef00-0000-4000-8000-000000000006',minutes:15,done:true}],
  } as Plan['days'][string];
  const rows = scheduleRows(plan,monday);
  assert.deepEqual(rows.map(r=>[r.kind,r.start,r.minutes]),[
    ['focus','08:30',45],['break','09:15',10],['focus','09:25',60],
  ]);
  assert.equal(rows[0].detail,'Short practice');
  assert.equal(rows[0].done,false);
  assert.equal(rows[2].id,second.id);
  assert.equal(rows[2].done,true);
  assert.equal(plannedMinutes(monday,day,true,plan),120);
  assert.equal(completedMinutes(monday,day,true,plan),75);
  assert.equal(progress(monday,day,true,plan).total,3);
  assert.equal(progress(monday,day,true,plan).done,2);
  day.mode='Regular';
  assert.equal(progress(monday,day,false,plan).done,3);
  assert.equal(progress(monday,day,false,plan).total,4);
  assert.equal(plannedMinutes(monday,day,false,plan),195);
  assert.equal(completedMinutes(monday,day,false,plan),105);
  assert.deepEqual(day.scheduleDone,[second.id,third.id]);
});

test('plan writes and backup reads retain private editions but reject unsafe input',()=>{
  const plan=build();
  plan.days[monday]={mode:'Light',scheduleDone:[first.id]};
  const data=JSON.parse(JSON.stringify(plan));
  assert.deepEqual(snapshotSchema.parse({revision:1,data}).data,data);
  assert.deepEqual(readBackup(serializeBackup(plan)),data);
  for(const block of [{...first,days:[7]}, {...first,days:[1,1]},
    {...first,minutes:0},{...first,start:'23:59'},{...first,title:'  '},
    {...first,id:'0'}, {...first,light:{minutes:91}},{...routine,light:{}},
    {...first,light:{minutes:0}}, {...first,ownerId:'not allowed'}]){
    assert.equal(planSchema.safeParse({...empty,schedule:[{from:monday,blocks:[block]}]}).success,false);
  }
  for(const blocks of [[first,first],[first,{...second,start:'09:00'}],
    [{...first,minutes:120,light:{}}, {...second,minutes:60,light:{}}]]){
    assert.equal(planSchema.safeParse({...empty,schedule:[{from:monday,blocks}]}).success,false);
  }
  assert.equal(planSchema.safeParse({...empty,schedule:[...data.schedule,...data.schedule]}).success,false);
  assert.equal(planSchema.safeParse({...plan,days:{[monday]:{scheduleDone:[first.id,first.id]}}}).success,false);
});
