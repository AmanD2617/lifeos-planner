import assert from 'node:assert/strict';
import test from 'node:test';
import { plannerAccount } from '../lib/server/access';

const owner = 'owner@example.test';
const visitor = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'guest@example.test',
  email_confirmed_at: '2026-11-27T12:00:00Z',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: { provider: 'google' },
};

test('only explicit open mode admits a second verified Google account', () => {
  for (const mode of [undefined, 'false', '1', 'True', ' true ']) {
    assert.equal(plannerAccount(visitor, owner, mode), null);
  }
  assert.deepEqual(plannerAccount(visitor, owner, 'true'), { ownerId: visitor.id, legacy: false });
  assert.equal(plannerAccount(visitor, ' ', 'true'), null);
});

test('legacy roadmap depends on configured email while the row follows the verified UUID', () => {
  const user = { ...visitor, email: owner.toUpperCase() };
  for (const mode of [undefined, 'true']) {
    assert.deepEqual(plannerAccount(user, owner, mode), { ownerId: visitor.id, legacy: true });
  }
  const spoofed = { ...visitor, user_metadata: { email: owner, legacy: true, ownerId: 'other' } };
  assert.deepEqual(plannerAccount(spoofed, owner, 'true'), { ownerId: visitor.id, legacy: false });
});

test('open mode retains authentication and Google identity requirements', () => {
  for (const changes of [
    { id: 'invalid' }, { aud: 'anon' }, { role: 'anon' }, { is_anonymous: true },
    { email: '' }, { email_confirmed_at: null }, { email_confirmed_at: 'invalid' },
    { app_metadata: { provider: 'email' }, user_metadata: { provider: 'google' } },
  ]) {
    assert.equal(plannerAccount({ ...visitor, ...changes }, owner, 'true'), null);
  }
});
