import test from 'node:test';
import assert from 'node:assert/strict';
import type { Day, Plan, ScheduleBlock } from '../lib/contract';
import { completedMinutes, plannedMinutes, progress } from '../lib/planner';
import { saveSchedule, scheduleAt, scheduleIssue, scheduleRows } from '../lib/schedule';
import { planSchema } from '../lib/server/validation';

const date = '2028-02-29'; // Tuesday
const empty: Plan = { jobs: [], days: {} };
function block(n: number, overrides: Partial<ScheduleBlock> = {}): ScheduleBlock {
  return {
    id: 'abcfda69-49b8-4307-a708-' + String(n).padStart(12, '0'),
    days: [2], kind: 'focus', title: 'Block ' + n, start: (10 + n) + ':00',
    minutes: 60, light: { minutes: 30 }, ...overrides,
  };
}

test('Light reorders tasks without shifting the anchor or changing Regular', () => {
  const blocks = [block(2, {light: {order: 4, minutes: 5}}), block(1), block(3), block(0)];
  const plan = saveSchedule(empty, date, blocks);
  const light = scheduleRows(plan, date, {mode: 'Light'});
  assert.deepEqual(light.map(b => [b.start, b.title, b.minutes]), [
    ['10:00', 'Block 0', 30], ['10:30', 'Break', 10], ['10:40', 'Block 1', 30],
    ['11:10', 'Block 3', 30], ['11:40', 'Block 2', 5],
  ]);
  assert.deepEqual(scheduleRows(plan, date).map(b => b.start), ['10:00', '11:00', '12:00', '13:00']);
  const moved = saveSchedule(plan, date, [
    ...blocks.slice(0, 3), block(0, {light: {order: 2}}),
  ]);
  assert.deepEqual(scheduleRows(moved, date, {mode: 'Light'}).map(b => b.title),
    ['Block 1', 'Break', 'Block 0', 'Block 3', 'Block 2']);
  assert.equal(scheduleRows(moved, date, {mode: 'Light'})[0].start, '10:00');
});

test('dated tasks and archives count once, notes and breaks stay outside progress', () => {
  const note = block(2, {kind: 'note', minutes: 0, start: undefined, light: undefined});
  const rest = block(1, {kind: 'break', light: undefined});
  const day: Day = {
    archivedDone: 2, archivedMinutes: 18, 0: true,
    custom: [{title: 'Once', id: block(0).id, done: true, minutes: 7}],
    scheduleDone: [rest.id, note.id],
  };
  const plan = saveSchedule({...empty, days: {[date]: day}}, date, [note, rest, block(0)]);
  assert.deepEqual(scheduleRows(plan, date).map(r => r.kind), ['focus', 'break', 'note']);
  assert.deepEqual(progress(date, day, true, plan), {done: 3, total: 4, percent: 75});
  assert.equal(completedMinutes(date, day, true, plan), 25);
  assert.equal(plannedMinutes(date, day, true, plan), 85);
  assert.equal(plannedMinutes(date, {...day, mode: 'Light'}, false, plan), 55);
  assert.equal(scheduleRows(plan, date, {mode: 'Light'}).length, 1);
  assert.equal(completedMinutes(date, day, true), 55);
});

test('editions can be inserted before a future change without losing history or reassigning progress', () => {
  const original = block(0);
  const day: Day = {mode: 'Light', scheduleDone: [original.id], 0: true};
  const plan = saveSchedule({...empty, days: {[date]: day}}, date, [original]);
  original.days.length = 0;
  const paused = saveSchedule(plan, '2028-03-14', []);
  const revised = saveSchedule(paused, '2028-03-07', [block(1)]);
  assert.deepEqual(revised.schedule?.map(v => v.from), [date, '2028-03-07', '2028-03-14']);
  assert.equal(scheduleRows(revised, date)[0].done, true);
  assert.equal(scheduleAt(revised, '2028-02-28'), undefined);
  assert.equal(scheduleRows(revised, '2028-03-07', day)[0].done, false);
  assert.equal(progress('2028-03-14', day, true, revised).total, 0);
  assert.deepEqual(revised.days, plan.days);
  assert.deepEqual(plan.days[date], day);
});

test('editor and server reject ambiguous, oversized and out-of-range schedules', () => {
  const accepts = (blocks: ScheduleBlock[]) =>
    planSchema.safeParse({...empty, schedule: [{from: date, blocks}]}).success;
  const first = block(0, {light: {order: 1}});
  const late = block(1, {start: '23:00', minutes: 25, light: {}});
  const last = block(2, {start: '23:25', minutes: 35, light: {}});
  for (const blocks of [
    [first, block(1, {light: {order: 1}})], [block(0, {light: {order: 0}})],
    [block(0, {light: {order: 101}})], [block(0, {light: {order: 1.5}})],
    [late, last], [block(0, {days: []})], [block(0, {start: '01:00:00'})],
    [block(0, {start: '24:00'})], [block(0, {kind: 'note', minutes: 0, light: undefined})],
    [block(0, {title: 'a'.repeat(121)})], [block(0, {detail: '\0'})],
    [block(0, {light: {detail: 'a'.repeat(1001)}})],
    [first, block(1, {id: first.id.toUpperCase()})],
    Array.from({length: 101}, (_, i) => block(i, {kind: 'note', start: undefined, minutes: 0, light: undefined})),
  ]) {
    assert.ok(scheduleIssue(blocks));
    assert.equal(accepts(blocks), false);
  }
  assert.equal(scheduleIssue([late, {...last, light: {minutes: 25}}]), null);
  assert.ok(accepts([first, {...first, id: block(2).id, days: [1]}]));
  assert.ok(accepts([first, block(1, {light: {}}), block(2, {light: {minutes: 50}})]));
  assert.throws(() => saveSchedule(empty, '2027-02-29', []));
  const schedule = Array.from({length: 366}, (_, i) => ({from: (2000 + i) + '-01-01', blocks: []}));
  const full = {...empty, schedule};
  assert.ok(planSchema.safeParse(full).success);
  assert.throws(() => saveSchedule(full, date, []));
  assert.equal(saveSchedule(full, '2000-01-01', [first]).schedule?.length, 366);
  assert.equal(planSchema.safeParse({...full, schedule: schedule.slice().reverse()}).success, false);
});
