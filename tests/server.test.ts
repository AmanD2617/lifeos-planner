import assert from 'node:assert/strict';
import test from 'node:test';
import { bearerToken, ownerIdFor, sameOrigin } from '../lib/server/access';
import { parseWrite } from '../lib/server/body';
import { maxBodyBytes, planSchema, snapshotSchema } from '../lib/server/validation';

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  role: 'authenticated', aud: 'authenticated',
  email: 'owner@example.test', email_confirmed_at: '2026-11-27T12:00:00Z',
  app_metadata: { provider: 'google' },
};

test('owner needs a confirmed Google account, authenticated audience and exact email', () => {
  assert.equal(ownerIdFor(user, user.email.toUpperCase()), user.id);
  for (const changes of [
    { id: 'bad' }, { email: 'another@example.test' }, { is_anonymous: true },
    { email_confirmed_at: null }, { email_confirmed_at: 'invalid' },
    { role: 'anon' }, { aud: 'other' },
    { app_metadata: { provider: 'email' }, user_metadata: { provider: 'google' } },
  ]) {
    assert.equal(ownerIdFor({ ...user, ...changes }, user.email), null);
  }
  assert.equal(ownerIdFor(user, ''), null);
});

const origin = 'https://planner.example.test';
test('reject ambiguous credentials and require a configured exact origin', () => {
  assert.equal(bearerToken('bearer example'), 'example');
  for (const header of [null, '', 'Basic abc', 'Bearer ', 'Bearer a, Bearer b']) {
    assert.equal(bearerToken(header), undefined);
  }
  assert.ok(sameOrigin(origin, origin + '/'));
  for (const candidate of [null, 'null', origin + '.invalid', origin + ':8443', 'http://planner.example.test']) {
    assert.equal(sameOrigin(candidate, origin), false);
  }
  for (const config of [undefined, 'invalid', origin + '/path', 'file:///app']) {
    assert.equal(sameOrigin(origin, config), false);
  }
});

const job = {
  company: 'Example', role: 'Engineer', stage: 'Applied', channel: 'On-campus',
  applied: '2026-11-21', next: '', note: '',
};
const day = { 0: true, 9: false, memo: '📚', mode: 'Light', pages: '7' };
const data = { jobs: [job], days: { '2026-11-21': day } };

test('preserve task values, dates and Unicode while stripping legacy flags', () => {
  assert.deepEqual(planSchema.parse({ ...data, legacyFlag: true }), data);
  assert.ok(planSchema.safeParse({ ...data, jobs: [{ ...job, applied: '' }] }).success);
  assert.deepEqual(snapshotSchema.parse({ revision: 0, data }), { revision: 0, data });
});

test('reject pre-cutoff dates, impossible dates, invalid jobs and unsupported revisions', () => {
  for (const changes of [
    { applied: '2026-11-20' }, { applied: '2026-11-31' }, { next: '2027-02-29' },
    { stage: 'Unknown' }, { channel: 'Other' }, { company: '  ' }, { role: '' },
    { note: '\0' }, { note: '\uD800' }, { note: 'x'.repeat(16_001) },
  ]) {
    assert.equal(planSchema.safeParse({ ...data, jobs: [{ ...job, ...changes }] }).success, false);
  }
  for (const revision of [null, -1, 1.1, '0', 2_147_483_647]) {
    assert.equal(snapshotSchema.safeParse({ revision, data }).success, false);
  }
  assert.equal(snapshotSchema.safeParse({ revision: 1, data, ownerId: user.id }).success, false);
});

test('only calendar dates and boolean task indexes are accepted', () => {
  for (const value of [{ mode: 'Busy' }, { memo: 1 }, { pages: 1 }, { 0: 'true' },
    { '-1': true }, { '01': true }, { arbitrary: false }]) {
    assert.equal(planSchema.safeParse({ ...data, days: { '2026-11-21': value } }).success, false);
  }
  assert.equal(planSchema.safeParse({ ...data, days: { '2026-02-29': day } }).success, false);
});

test('bound JSON input even without Content-Length and reject malformed bodies', async () => {
  const parse = (body: string, type = 'application/json; charset=utf-8') =>
    parseWrite(new Request(origin, { method: 'PUT', headers: { 'Content-Type': type }, body }));
  const snapshot = { revision: 0, data };
  assert.deepEqual(await parse(JSON.stringify(snapshot)), { snapshot });
  assert.equal((await parse('{}', 'text/plain')).error, 415);
  assert.equal((await parse('{')).error, 400);
  assert.equal((await parse('{}')).error, 400);
  assert.equal((await parse(' '.repeat(maxBodyBytes + 1))).error, 413);
});
