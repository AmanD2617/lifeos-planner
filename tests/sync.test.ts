import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { planRequest, readBackup, serializeBackup } from '../lib/client';
import { planSchema, snapshotSchema } from '../lib/server/validation';

const date = '2027-02-01';
const item = { id: randomUUID(), title: 'Review project', done: false, minutes: 30 };
const data = { jobs: [], days: { [date]: { custom: [item], memo: 'Hello', 1: true } } };
const snapshot = { revision: 1, data };

test('custom tasks survive backup alongside preset progress and notes', () => {
  assert.deepEqual(readBackup(serializeBackup(data)), data);
  assert.deepEqual(readBackup(JSON.stringify({ ...data, legacy: true })), data);
  const padded = { ...item, title: '  Review project  ' };
  assert.deepEqual(planSchema.parse({ jobs: [], days: { [date]: { custom: [padded] } } }).days[date].custom, [item]);
});

test('a day accepts 100 unique tasks and rejects malformed tasks', () => {
  const valid = (custom: unknown) => planSchema.safeParse({ jobs: [], days: { [date]: { custom } } }).success;
  const tasks = Array.from({ length: 100 }, () => ({ ...item, id: randomUUID() }));
  assert.ok(valid(tasks));
  assert.ok(valid([{ ...item, minutes: 1440, title: 'x'.repeat(200) }]));
  assert.ok(valid([{ ...item, minutes: 1, title: 'X' }]));
  assert.equal(valid([...tasks, item]), false);
  assert.equal(valid([item, item]), false);
  assert.equal(valid([item, { ...item, id: item.id.toUpperCase() }]), false);
  for (const change of [
    { id: 'invalid' }, { title: '   ' }, { title: 'a'.repeat(201) },
    { minutes: 0 }, { minutes: 1441 }, { minutes: 1.5 }, { minutes: '15' },
    { done: 1 }, { ownerId: randomUUID() }, { title: 'bad\0title' },
  ]) assert.equal(valid([{ ...item, ...change }]), false);
});

test('round-tripped template metadata is discarded and identity overrides are rejected', () => {
  assert.deepEqual(snapshotSchema.parse({ ...snapshot, legacy: true }), snapshot);
  assert.equal(snapshotSchema.safeParse({ ...snapshot, legacy: 'true' }).success, false);
  assert.equal(snapshotSchema.safeParse({ ...snapshot, ownerId: randomUUID() }).success, false);
});

test('only valid reads can select the account template and it defaults to blank', async t => {
  const templates: boolean[] = [];
  let reply: unknown = { ...snapshot, legacy: true };
  t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
  const request = planRequest(async () => 'fixture', new AbortController().signal, value => templates.push(value));
  assert.deepEqual(await request(), snapshot);
  reply = { revision: 2, legacy: false };
  await request(snapshot);
  await assert.rejects(request());
  reply = snapshot;
  await request();
  assert.deepEqual(templates, [true, false]);
});
