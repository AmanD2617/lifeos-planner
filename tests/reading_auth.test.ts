import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readBackup } from '../lib/client';
import {
  cutoff,
  readingKinds,
  readingStatuses,
  type Plan,
  type ReadingItem,
} from '../lib/contract';
import {
  changeReading,
  filterReadings,
  isSafeReadingUrl,
  readingChanged,
  readingLimit,
  readingProgress,
  readingStats,
} from '../lib/reading';
import { plannerAccount } from '../lib/server/access';
import { planSchema } from '../lib/server/validation';
import { usage } from '../lib/storage';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const LEGACY_GREEN_HEXES = [
  '#0c3330',
  '#103f3c',
  '#115c52',
  '#133c37',
  '#14332f',
  '#16332f',
  '#0b3937',
];

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';
const ID_4 = '44444444-4444-4444-8444-444444444444';
const ID_5 = '55555555-5555-4555-8555-555555555555';

function makeUuid(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function makeReading(overrides: Partial<ReadingItem> = {}): ReadingItem {
  return {
    id: ID_1,
    title: 'Designing Data-Intensive Applications',
    kind: 'Book',
    status: 'Reading',
    author: 'Martin Kleppmann',
    url: 'https://example.com/ddia',
    pagesDone: 50,
    totalPages: 100,
    targetDate: '2027-02-01',
    note: 'Focus on replication chapters',
    updatedAt: '2026-12-29T10:00:00.000Z',
    ...overrides,
  };
}

function basePlan(readings?: ReadingItem[]): Plan {
  const plan: Plan = {
    jobs: [],
    days: {
      [cutoff]: { memo: 'Baseline day' },
    },
  };
  if (readings !== undefined) {
    plan.readings = readings;
  }
  return plan;
}

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractFunctionBody(source: string, signature: string): string {
  const start = source.indexOf(signature);
  assert.ok(start !== -1, `Expected to find ${signature}`);
  const openBrace = source.indexOf('{', start);
  assert.ok(openBrace !== -1, `Expected opening brace for ${signature}`);
  let depth = 0;
  for (let i = openBrace; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(openBrace + 1, i);
    }
  }
  assert.fail(`Unbalanced braces in ${signature}`);
}

test('reading contract constants and limit match expected values', () => {
  assert.deepEqual(readingKinds, ['Book', 'Blog', 'Article', 'Paper', 'Other']);
  assert.deepEqual(readingStatuses, ['To read', 'Reading', 'Finished']);
  assert.equal(readingLimit, 200);
});

test('isSafeReadingUrl accepts http/https URLs and rejects unsafe or malformed values', () => {
  assert.equal(isSafeReadingUrl('https://example.com/post'), true);
  assert.equal(isSafeReadingUrl('http://localhost:3000/docs'), true);

  assert.equal(isSafeReadingUrl('javascript:alert(1)'), false);
  assert.equal(isSafeReadingUrl('data:text/html,hi'), false);
  assert.equal(isSafeReadingUrl('vbscript:x'), false);
  assert.equal(isSafeReadingUrl('file:///etc/passwd'), false);
  assert.equal(isSafeReadingUrl(''), false);
  assert.equal(isSafeReadingUrl('   '), false);
  assert.equal(isSafeReadingUrl('https://example.com/a\nb'), false);
  assert.equal(isSafeReadingUrl('https://example.com/a\u0000b'), false);
  assert.equal(isSafeReadingUrl('https://example.com/' + 'a'.repeat(2040)), false);
});

test('readingProgress computes percentages, clamps to 100, and returns null without totalPages', () => {
  assert.equal(readingProgress(makeReading({ pagesDone: 50, totalPages: 100 })), 50);
  assert.equal(readingProgress(makeReading({ pagesDone: undefined, totalPages: 100 })), 0);
  assert.equal(readingProgress(makeReading({ pagesDone: 140, totalPages: 100 })), 100);
  assert.equal(readingProgress(makeReading({ pagesDone: 20, totalPages: undefined })), null);
  assert.equal(readingProgress(makeReading({ pagesDone: 0, totalPages: 0 })), null);
});

test('readingStats and filterReadings summarize and filter reading items accurately', () => {
  const items: ReadingItem[] = [
    makeReading({ id: ID_1, title: 'Clean Architecture', kind: 'Book', status: 'To read', author: 'Robert Martin', note: 'SOLID recap' }),
    makeReading({ id: ID_2, title: 'React Server Components', kind: 'Blog', status: 'Reading', author: 'Dan Abramov', note: 'Streaming notes' }),
    makeReading({ id: ID_3, title: 'Attention Is All You Need', kind: 'Paper', status: 'Finished', author: 'Vaswani et al.', note: 'Transformers' }),
    makeReading({ id: ID_4, title: 'TypeScript Handbook', kind: 'Article', status: 'Reading', author: 'Microsoft', note: 'Narrowing deep dive' }),
  ];

  assert.deepEqual(readingStats([]), { total: 0, toRead: 0, reading: 0, finished: 0 });
  assert.deepEqual(readingStats(items), { total: 4, toRead: 1, reading: 2, finished: 1 });

  assert.deepEqual(filterReadings(items, { kind: 'Paper' }).map(r => r.id), [ID_3]);
  assert.deepEqual(filterReadings(items, { status: 'Reading' }).map(r => r.id), [ID_2, ID_4]);
  assert.deepEqual(filterReadings(items, { kind: 'All', status: 'All', query: '' }).length, 4);
  assert.deepEqual(filterReadings(items, { query: 'abramov' }).map(r => r.id), [ID_2]);
  assert.deepEqual(filterReadings(items, { query: 'NARROWING' }).map(r => r.id), [ID_4]);
  assert.deepEqual(filterReadings(items, { query: 'clean' }).map(r => r.id), [ID_1]);
  assert.deepEqual(filterReadings(items, { kind: 'Blog', status: 'Reading', query: 'streaming' }).map(r => r.id), [ID_2]);
  assert.deepEqual(filterReadings(items, { kind: 'Book', status: 'Finished' }), []);
});

test('readingChanged detects remote edits and deletions, and changeReading is immutable with stale/limit/duplicate guards', () => {
  const original = makeReading();
  const plan = basePlan([original]);

  assert.equal(readingChanged(plan, undefined), false);
  assert.equal(readingChanged(plan, original), false);
  assert.equal(readingChanged(basePlan([]), original), true);
  assert.equal(readingChanged(basePlan([{ ...original, title: 'Edited remotely' }]), original), true);
  assert.equal(readingChanged(basePlan([{ ...original, status: 'Finished' }]), original), true);

  // Immutable add
  const second = makeReading({ id: ID_2, title: 'A Second Read', kind: 'Blog', status: 'To read' });
  const afterAdd = changeReading(plan, undefined, second);
  assert.ok(afterAdd);
  assert.deepEqual(plan.readings, [original]);
  assert.deepEqual(afterAdd.readings, [original, second]);

  // Duplicate UUID differing only by case rejected
  const dupCase = makeReading({ id: ID_1.toUpperCase(), title: 'Duplicate ID' });
  assert.equal(changeReading(plan, undefined, dupCase), null);

  // Immutable update
  const updated: ReadingItem = { ...original, status: 'Finished', pagesDone: 100 };
  const afterUpdate = changeReading(plan, original, updated);
  assert.ok(afterUpdate);
  assert.equal(plan.readings?.[0].status, 'Reading');
  assert.equal(afterUpdate.readings?.[0].status, 'Finished');
  assert.equal(afterUpdate.readings?.[0].pagesDone, 100);

  // Stale edit and stale delete blocked
  const remotePlan = basePlan([{ ...original, note: 'Remote change' }]);
  assert.equal(changeReading(remotePlan, original, updated), null);
  assert.equal(changeReading(remotePlan, original, null), null);

  // Immutable delete
  const afterDelete = changeReading(afterAdd, second, null);
  assert.ok(afterDelete);
  assert.deepEqual(afterDelete.readings, [original]);
  assert.deepEqual(afterAdd.readings, [original, second]);

  // Enforce readingLimit = 200
  const fullReadings = Array.from({ length: readingLimit }, (_, i) =>
    makeReading({ id: makeUuid(i + 1), title: `Item ${i + 1}` }),
  );
  const fullPlan = basePlan(fullReadings);
  assert.equal(changeReading(fullPlan, undefined, makeReading({ id: makeUuid(readingLimit + 1), title: 'Overflow' })), null);
});

test('planSchema validates readings strictly and preserves absence when omitted', () => {
  const allKinds: ReadingItem[] = [
    makeReading({ id: ID_1, kind: 'Book' }),
    makeReading({ id: ID_2, kind: 'Blog', pagesDone: undefined, totalPages: undefined }),
    makeReading({ id: ID_3, kind: 'Article', pagesDone: 0, totalPages: 10 }),
    makeReading({ id: ID_4, kind: 'Paper', status: 'Finished', pagesDone: 12, totalPages: 12 }),
    makeReading({ id: ID_5, kind: 'Other', url: undefined, author: undefined, note: undefined, targetDate: undefined }),
  ];

  const validWithReadings = planSchema.safeParse(basePlan(allKinds));
  assert.equal(validWithReadings.success, true);
  if (validWithReadings.success) {
    assert.equal(validWithReadings.data.readings?.length, 5);
  }

  const validWithoutReadings = planSchema.safeParse(basePlan());
  assert.equal(validWithoutReadings.success, true);
  if (validWithoutReadings.success) {
    assert.equal(Object.hasOwn(validWithoutReadings.data, 'readings'), false);
  }

  // >200 items
  const tooMany = Array.from({ length: readingLimit + 1 }, (_, i) =>
    makeReading({ id: makeUuid(i + 1), title: `Item ${i + 1}` }),
  );
  assert.equal(planSchema.safeParse(basePlan(tooMany)).success, false);

  // Duplicate UUID differing only by case
  assert.equal(
    planSchema.safeParse(
      basePlan([
        makeReading({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
        makeReading({ id: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA' }),
      ]),
    ).success,
    false,
  );

  // Invalid page counts, dates, null bytes, unsafe URLs
  const invalidItems: ReadingItem[] = [
    makeReading({ pagesDone: 101, totalPages: 100 }),
    makeReading({ pagesDone: -1, totalPages: 100 }),
    makeReading({ pagesDone: 0, totalPages: -5 }),
    makeReading({ pagesDone: 1.5, totalPages: 10 }),
    makeReading({ pagesDone: 1, totalPages: 10.5 }),
    makeReading({ targetDate: 'not-a-date' }),
    makeReading({ title: 'Bad\u0000Title' }),
    makeReading({ author: 'Bad\u0000Author' }),
    makeReading({ note: 'Bad\u0000Note' }),
    makeReading({ url: 'javascript:alert(1)' }),
    makeReading({ url: 'data:text/html,hi' }),
  ];

  for (const invalid of invalidItems) {
    assert.equal(
      planSchema.safeParse(basePlan([invalid])).success,
      false,
      `Expected schema to reject invalid reading: ${JSON.stringify(invalid)}`,
    );
  }
});

test('readBackup and usage handle optional readings cleanly', () => {
  const withReadings = basePlan([makeReading({ id: ID_1 }), makeReading({ id: ID_2, kind: 'Paper' })]);
  const parsedWith = readBackup(JSON.stringify({ ...withReadings, lifeosVersion: 1 }));
  assert.deepEqual(parsedWith.readings, withReadings.readings);
  assert.equal(usage(parsedWith).readings, 2);

  const withoutReadings = basePlan();
  const parsedWithout = readBackup(JSON.stringify({ ...withoutReadings, lifeosVersion: 1 }));
  assert.equal(Object.hasOwn(parsedWithout, 'readings'), false);
  assert.equal(usage(parsedWithout).readings, 0);
});

test('plannerAccount gates email + password auth behind explicit emailAuth === "true" and verification checks', () => {
  const owner = 'owner@example.test';
  const emailUser = {
    id: '33333333-3333-4333-8333-333333333333',
    email: 'reader@example.test',
    email_confirmed_at: '2026-11-27T12:00:00Z',
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: { provider: 'email' },
  };
  const ownerEmailUser = {
    ...emailUser,
    email: owner.toUpperCase(),
  };

  // Rejected when emailAuth is not strictly 'true'
  for (const flag of [undefined, 'false', '1', 'True', ' true ']) {
    assert.equal(plannerAccount(emailUser, owner, 'true', flag), null);
    assert.equal(plannerAccount(ownerEmailUser, owner, undefined, flag), null);
  }

  // Admitted in multi-user mode when emailAuth === 'true'
  assert.deepEqual(plannerAccount(emailUser, owner, 'true', 'true'), {
    ownerId: emailUser.id,
    legacy: false,
  });
  assert.deepEqual(plannerAccount(ownerEmailUser, owner, 'true', 'true'), {
    ownerId: ownerEmailUser.id,
    legacy: true,
  });

  // Single-user mode admits only matching OWNER_EMAIL
  assert.deepEqual(plannerAccount(ownerEmailUser, owner, undefined, 'true'), {
    ownerId: ownerEmailUser.id,
    legacy: true,
  });
  assert.equal(plannerAccount(emailUser, owner, undefined, 'true'), null);

  // Unconfirmed, invalid timestamp, or anonymous email users always rejected
  for (const changes of [
    { email_confirmed_at: null },
    { email_confirmed_at: 'invalid' },
    { is_anonymous: true },
  ]) {
    assert.equal(plannerAccount({ ...emailUser, ...changes }, owner, 'true', 'true'), null);
    assert.equal(plannerAccount({ ...ownerEmailUser, ...changes }, owner, undefined, 'true'), null);
  }
});

test('static polish checks: icon.svg palette, unused CSS removed, Focus reset, theme storage sync, InstallApp dismissed message', () => {
  // 1. app/icon.svg exists and has no legacy dark-green hexes
  const iconPath = path.join(ROOT, 'app', 'icon.svg');
  assert.equal(fs.existsSync(iconPath), true, 'app/icon.svg must exist');
  const iconSvg = fs.readFileSync(iconPath, 'utf8');
  for (const hex of LEGACY_GREEN_HEXES) {
    assert.doesNotMatch(
      iconSvg,
      new RegExp(escapeRegExp(hex), 'i'),
      `app/icon.svg must not contain legacy color ${hex}`,
    );
  }

  // 2. app/globals.css removes unused .sidebar nav button .nav-label rule
  const css = readRepoFile('app/globals.css');
  assert.equal(
    css.includes('.sidebar nav button .nav-label'),
    false,
    'app/globals.css must not contain unused .sidebar nav button .nav-label selector',
  );

  // 3. components/Focus.tsx clears ranking state inside applyOrder
  const focusSource = readRepoFile('components/Focus.tsx');
  const applyOrderBody = extractFunctionBody(focusSource, 'function applyOrder()');
  assert.match(
    applyOrderBody,
    /setRankingState\(\s*undefined\s*\)/,
    'applyOrder in components/Focus.tsx must call setRankingState(undefined)',
  );

  // 4. lib/theme.ts updates dataset.theme inside its storage listener
  const themeSource = readRepoFile('lib/theme.ts');
  const subscribeBody = extractFunctionBody(themeSource, 'function subscribeTheme(');
  assert.match(
    subscribeBody,
    /dataset\.theme/,
    'lib/theme.ts must update dataset.theme inside its storage listener',
  );

  // 5. components/InstallApp.tsx renders outcome === 'dismissed' outside the canPrompt block
  const installSource = readRepoFile('components/InstallApp.tsx');
  const canPromptStart = installSource.indexOf('{!installed && canPrompt && (');
  assert.ok(canPromptStart !== -1, 'Expected canPrompt block in components/InstallApp.tsx');
  let braceDepth = 0;
  let canPromptEnd = -1;
  for (let i = canPromptStart; i < installSource.length; i++) {
    if (installSource[i] === '{') braceDepth++;
    else if (installSource[i] === '}') {
      braceDepth--;
      if (braceDepth === 0) {
        canPromptEnd = i + 1;
        break;
      }
    }
  }
  assert.ok(canPromptEnd !== -1, 'Expected balanced braces for canPrompt block in components/InstallApp.tsx');
  const canPromptBlock = installSource.slice(canPromptStart, canPromptEnd);
  assert.equal(
    canPromptBlock.includes("outcome === 'dismissed'"),
    false,
    "outcome === 'dismissed' must not be nested inside the canPrompt block",
  );
  assert.equal(
    installSource.includes("outcome === 'dismissed'"),
    true,
    "components/InstallApp.tsx must still render outcome === 'dismissed'",
  );
});
