import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ApiError, PlanSync, planRequest, readBackup, serializeBackup, type View } from '../lib/client';
import type { Plan, Snapshot } from '../lib/contract';
import { inspectBackup, seal } from '../lib/storage';

const date = '2027-02-01';
const id = randomUUID();

function plan(title: string): Plan {
  return {
    jobs: [],
    days: { [date]: { 0: true, mode: 'Light', scheduleDone: [id] } },
    schedule: [
      { from: date, blocks: [{
        id, title, kind: 'focus', days: [1], start: '08:00', minutes: 45,
        light: { minutes: 20, order: 1, detail: 'Brief review' },
      }] },
      { from: '2027-03-01', blocks: [] },
    ],
  };
}

test('encrypted backups preserve schedule history, opt-outs and independent completion', async () => {
  const data = plan('Practice');
  const password = randomUUID();
  const file = new File([await seal(data, password)], 'plan.lifeos');
  assert.deepEqual(await inspectBackup(file, password), data);
  assert.throws(() => readBackup(JSON.stringify({ ...data, schedule: [{ from: date }] })));
});

test('schedule-aware writes retain all fields and use the capability header', async t => {
  const snapshot = { revision: 7, data: plan('Review') };
  t.mock.method(globalThis, 'fetch', async (_input: unknown, init: RequestInit) => {
    if (init.method === 'GET') return Response.json(snapshot);
    assert.equal(init.method, 'PUT');
    assert.equal(new Headers(init.headers).get('x-lifeos-schedule'), '1');
    assert.deepEqual(JSON.parse(String(init.body)), snapshot);
    return Response.json({ revision: 8 });
  });
  const request = planRequest(async () => 'fixture', new AbortController().signal);
  assert.deepEqual(await request(), snapshot);
  assert.deepEqual(await request(snapshot), { ...snapshot, revision: 8 });
});

test('an editor using a pre-poll render cannot write over a new cloud schedule', async t => {
  const initial = plan('Original');
  let remote = { revision: 4, data: initial };
  const writes: Snapshot[] = [];
  const history: View[] = [];
  const sync = new PlanSync(async write => {
    if (write) writes.push(write);
    return remote;
  }, view => history.push(view), () => assert.fail());
  t.after(() => sync.stop());
  await sync.sync();
  remote = { revision: 5, data: plan('Cloud') };
  await sync.sync();
  const local = plan('Local draft');
  sync.change(local, initial);
  await sync.sync();
  assert.equal(history.at(-1)?.conflict, true);
  assert.equal(history.at(-1)?.data, local);
  assert.equal(sync.unsaved, true);
  assert.deepEqual(writes, []);
  await sync.reload();
  assert.equal(history.at(-1)?.data, remote.data);
});

test('missing schedules require a deliberate restore against the current base', async t => {
  const current = plan('Existing');
  const olderBackup: Plan = { jobs: [], days: {} };
  const writes: Snapshot[] = [];
  const sync = new PlanSync(async write => {
    if (!write) return { revision: 4, data: current };
    writes.push(write);
    return { revision: 5, data: write.data };
  }, () => {}, () => assert.fail());
  t.after(() => sync.stop());
  await sync.sync();
  sync.change(olderBackup, current);
  await sync.sync();
  assert.equal(await sync.applyRestore(olderBackup, current), false);
  assert.deepEqual(writes, []);
  await sync.reload();
  assert.equal(await sync.applyRestore(olderBackup, current), true);
  assert.deepEqual(writes, [{ revision: 4, data: olderBackup }]);
});

test('session expiry during a save preserves the newest draft and stops all writes', async t => {
  const original = plan('Original');
  const first = plan('First draft');
  const latest = plan('Latest draft');
  const writes: Snapshot[] = [];
  const history: View[] = [];
  const denied: number[] = [];
  const sync = new PlanSync(async write => {
    if (!write) return { revision: 4, data: original };
    writes.push(write);
    throw new ApiError(401);
  }, view => history.push(view), status => denied.push(status));
  t.after(() => sync.stop());
  await sync.sync();
  sync.change(first, original);
  const saving = sync.sync();
  sync.change(latest, first);
  await saving;
  await sync.sync();
  assert.equal(sync.unsaved, true);
  assert.deepEqual(denied, [401]);
  assert.deepEqual(writes, [{ revision: 4, data: first }]);
  assert.deepEqual(readBackup(serializeBackup(history.at(-1)!.data!)), latest);
});
