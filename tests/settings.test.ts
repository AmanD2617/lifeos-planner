import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, PlanSync, type View } from '../lib/client';
import { cutoff, type Plan, type Snapshot } from '../lib/contract';
import { comparePlans } from '../lib/storage';
import {
  DEFAULT_REMINDER_PREFS,
  isReminderDue,
  parseReminderPrefs,
  reminderKey,
  reminderMinutes,
} from '../components/Reminders';

function samplePlan(memo: string): Plan {
  return {
    jobs: [],
    days: {
      [cutoff]: {
        memo,
        custom: [
          {
            id: '188d021e-b339-466b-a902-13adff13a310',
            title: 'Write tests',
            minutes: 30,
            done: false,
          },
        ],
      },
    },
  };
}

function fixture(request: ConstructorParameters<typeof PlanSync>[0]) {
  const history: View[] = [];
  const sync = new PlanSync(request, value => history.push(value), () => assert.fail('unexpected denied'));
  return { sync, latest: () => history.at(-1)! };
}

test('PlanSync.applyRestore commits valid restore and exposes unsaved state', async t => {
  const initial: Snapshot = { revision: 3, data: samplePlan('Current') };
  const incoming = samplePlan('Restored');
  const writes: Snapshot[] = [];
  const { sync, latest } = fixture(async write => {
    if (!write) return initial;
    writes.push(write);
    return { revision: write.revision + 1, data: write.data };
  });
  t.after(() => sync.stop());

  await sync.sync();
  assert.equal(latest().unsaved, false);
  const ok = await sync.applyRestore(incoming, initial.data);
  assert.equal(ok, true);
  assert.deepEqual(writes, [{ revision: 3, data: incoming }]);
  assert.deepEqual(latest().data, incoming);
  assert.equal(latest().status, 'Backup restored');
  assert.equal(latest().unsaved, false);
});

test('PlanSync.applyRestore rejects stale base without issuing a write', async t => {
  const initial: Snapshot = { revision: 1, data: samplePlan('Current') };
  const staleBase = samplePlan('Outdated copy');
  const incoming = samplePlan('Backup');
  const writes: Snapshot[] = [];
  const { sync, latest } = fixture(async write => {
    if (!write) return initial;
    writes.push(write);
    return { revision: write.revision + 1, data: write.data };
  });
  t.after(() => sync.stop());

  await sync.sync();
  const ok = await sync.applyRestore(incoming, staleBase);
  assert.equal(ok, false);
  assert.deepEqual(writes, []);
  assert.deepEqual(latest().data, initial.data);
});

test('PlanSync.applyRestore rejects restore when unsaved edits exist', async t => {
  const initial: Snapshot = { revision: 1, data: samplePlan('Current') };
  const incoming = samplePlan('Backup');
  const writes: Snapshot[] = [];
  const { sync, latest } = fixture(async write => {
    if (!write) return initial;
    writes.push(write);
    return { revision: write.revision + 1, data: write.data };
  });
  t.after(() => sync.stop());

  await sync.sync();
  sync.change(samplePlan('Unsaved edit'));
  assert.equal(latest().unsaved, true);
  const ok = await sync.applyRestore(incoming, initial.data);
  assert.equal(ok, false);
  assert.deepEqual(writes, []);
});

test('PlanSync.applyRestore rejects restore during conflict and handles 409', async t => {
  const initial: Snapshot = { revision: 1, data: samplePlan('Current') };
  const incoming = samplePlan('Backup');
  let failWrite = true;
  const { sync, latest } = fixture(async write => {
    if (!write) return initial;
    if (failWrite) throw new ApiError(409);
    return { revision: write.revision + 1, data: write.data };
  });
  t.after(() => sync.stop());

  await sync.sync();
  const first = await sync.applyRestore(incoming, initial.data);
  assert.equal(first, false);
  assert.equal(latest().conflict, true);

  failWrite = false;
  const second = await sync.applyRestore(incoming, initial.data);
  assert.equal(second, false);
});

test('comparePlans reports current vs incoming counts and cleanup downgrade', () => {
  const current = samplePlan('Now');
  const incoming: Plan = {
    jobs: [
      {
        company: 'Acme',
        role: 'Engineer',
        channel: 'Off-campus',
        stage: 'Applied',
        applied: cutoff,
        next: '',
        note: '',
      },
    ],
    days: {},
    cleanup: 'ask',
    trash: [
      {
        date: cutoff,
        task: { id: '188d021e-b339-466b-a902-13adff13a311', title: 'Old', minutes: 15, done: true },
        removedAt: '2026-12-29T00:00:00.000Z',
      },
    ],
  };

  const diff = comparePlans(current, incoming, true);
  assert.equal(diff.current.days, 1);
  assert.equal(diff.current.tasks, 1);
  assert.equal(diff.current.jobs, 0);
  assert.equal(diff.incoming.days, 0);
  assert.equal(diff.incoming.jobs, 1);
  assert.equal(diff.incoming.trash, 1);
  assert.equal(diff.cleanupDowngraded, true);
  assert.equal(comparePlans(current, incoming, false).cleanupDowngraded, false);
  assert.equal(comparePlans(current, { ...incoming, cleanup: 'auto' }).cleanupDowngraded, true);
});

test('parseReminderPrefs safely validates local preferences', () => {
  assert.deepEqual(parseReminderPrefs(null), DEFAULT_REMINDER_PREFS);
  assert.deepEqual(parseReminderPrefs('not json'), DEFAULT_REMINDER_PREFS);
  assert.deepEqual(parseReminderPrefs('[]'), DEFAULT_REMINDER_PREFS);
  assert.deepEqual(
    parseReminderPrefs(JSON.stringify({ enabled: true, time: '14:30', followUps: false, notifications: true })),
    { enabled: true, time: '14:30', followUps: false, notifications: true },
  );
  assert.deepEqual(
    parseReminderPrefs(JSON.stringify({ enabled: true, time: '25:99', followUps: 'yes' })),
    { enabled: true, time: '09:00', followUps: true, notifications: false },
  );
  assert.equal(reminderMinutes('08:15'), 495);
  assert.equal(reminderMinutes('invalid'), 540);
});

test('isReminderDue checks enabled flag, schedule time, dismissal, tasks and follow-ups', () => {
  const prefs = { enabled: true, time: '09:30', followUps: true, notifications: false };
  const today = '2026-12-29';
  const before = new Date(2026, 11, 29, 9, 29);
  const atTime = new Date(2026, 11, 29, 9, 30);

  assert.equal(isReminderDue({ ...prefs, enabled: false }, atTime, null, today, 2, 1), false);
  assert.equal(isReminderDue(prefs, before, null, today, 2, 1), false);
  assert.equal(isReminderDue(prefs, atTime, today, today, 2, 1), false);
  assert.equal(isReminderDue(prefs, atTime, '2026-12-28', today, 2, 0), true);
  assert.equal(isReminderDue(prefs, atTime, null, today, 0, 0), false);
  assert.equal(isReminderDue(prefs, atTime, null, today, 0, 2), true);
  assert.equal(isReminderDue({ ...prefs, followUps: false }, atTime, null, today, 0, 2), false);
});

test('reminderKey scopes device reminder storage per account', () => {
  assert.equal(reminderKey('lifeos-reminders', 'Owner@Example.Test '), 'lifeos-reminders:owner@example.test');
  assert.equal(reminderKey('lifeos-reminders', 'other@example.test'), 'lifeos-reminders:other@example.test');
  assert.equal(reminderKey('lifeos-reminders', ''), 'lifeos-reminders');
  assert.equal(reminderKey('lifeos-reminders'), 'lifeos-reminders');
});
