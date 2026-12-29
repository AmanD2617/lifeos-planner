import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GET as getAuthConfig } from '../app/api/auth/config/route';
import { ApiError, PlanSync, parseRetryAfter, planRequest, type View } from '../lib/client';
import { cutoff, type Plan, type Snapshot } from '../lib/contract';
import { ownerIdFor, plannerAccessDecision, plannerAccount } from '../lib/server/access';
import { assertRlsRoleSafe } from '../lib/server/planner';
import {
  PREAUTH_IP_LIMIT_MULTIPLIER,
  checkRateLimit,
  createMemoryRateLimiter,
  parseRateLimitConfig,
} from '../lib/server/ratelimit';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OWNER_EMAIL = 'owner@example.test';
const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const VISITOR_ID = '22222222-2222-4222-8222-222222222222';

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function makeUser(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: VISITOR_ID,
    email: 'guest@example.test',
    email_confirmed_at: '2026-12-01T12:00:00Z',
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: { provider: 'google' },
    ...overrides,
  };
}

function makePlan(memo: string): Plan {
  return { jobs: [], days: { [cutoff]: { memo } } };
}

test('plannerAccessDecision handles Google primary, linked identities, email gating, spoofing, and denials', () => {
  const ownerGoogle = makeUser({ id: OWNER_ID, email: OWNER_EMAIL.toUpperCase() });
  const guestGoogle = makeUser();

  assert.deepEqual(plannerAccessDecision(ownerGoogle, OWNER_EMAIL), {
    ok: true,
    ownerId: OWNER_ID,
    legacy: true,
  });
  assert.deepEqual(plannerAccessDecision(guestGoogle, OWNER_EMAIL), {
    ok: false,
    code: 'single_user_only',
  });
  assert.deepEqual(plannerAccessDecision(guestGoogle, OWNER_EMAIL, 'true'), {
    ok: true,
    ownerId: VISITOR_ID,
    legacy: false,
  });
  assert.deepEqual(plannerAccessDecision(ownerGoogle, OWNER_EMAIL, 'true'), {
    ok: true,
    ownerId: OWNER_ID,
    legacy: true,
  });

  // Email-first user who later linked Google is admitted even when EMAIL_AUTH is unset.
  const linkedGuest = makeUser({
    app_metadata: { provider: 'email', providers: ['email', 'google'] },
  });
  assert.deepEqual(plannerAccessDecision(linkedGuest, OWNER_EMAIL, 'true'), {
    ok: true,
    ownerId: VISITOR_ID,
    legacy: false,
  });
  assert.deepEqual(plannerAccount(linkedGuest, OWNER_EMAIL, 'true'), {
    ownerId: VISITOR_ID,
    legacy: false,
  });
  assert.deepEqual(plannerAccessDecision(linkedGuest, OWNER_EMAIL), {
    ok: false,
    code: 'single_user_only',
  });
  const linkedOwner = makeUser({
    id: OWNER_ID,
    email: OWNER_EMAIL,
    app_metadata: { provider: 'email', providers: ['email', 'google'] },
  });
  assert.deepEqual(plannerAccessDecision(linkedOwner, OWNER_EMAIL), {
    ok: true,
    ownerId: OWNER_ID,
    legacy: true,
  });

  // Email-only users require explicit EMAIL_AUTH === 'true'.
  for (const appMetadata of [
    { provider: 'email', providers: ['email'] },
    { provider: 'email' },
  ]) {
    const emailOnly = makeUser({ app_metadata: appMetadata });
    for (const flag of [undefined, 'false', '1', 'True', ' true ']) {
      assert.deepEqual(plannerAccessDecision(emailOnly, OWNER_EMAIL, 'true', flag), {
        ok: false,
        code: 'provider_disabled',
      });
    }
    assert.deepEqual(plannerAccessDecision(emailOnly, OWNER_EMAIL, 'true', 'true'), {
      ok: true,
      ownerId: VISITOR_ID,
      legacy: false,
    });
    assert.deepEqual(plannerAccessDecision(emailOnly, OWNER_EMAIL, undefined, 'true'), {
      ok: false,
      code: 'single_user_only',
    });
  }

  // Never trust user_metadata to spoof Google identity or owner email.
  const spoofedProvider = makeUser({
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { provider: 'google', providers: ['google'], email: OWNER_EMAIL },
  });
  assert.deepEqual(plannerAccessDecision(spoofedProvider, OWNER_EMAIL, 'true'), {
    ok: false,
    code: 'provider_disabled',
  });
  assert.equal(plannerAccount(spoofedProvider, OWNER_EMAIL, 'true'), null);

  // Malformed, unconfirmed, anonymous, unknown provider, or blank ownerEmail return access_denied.
  const deniedCases: Array<unknown> = [
    null,
    undefined,
    'not-a-user',
    makeUser({ id: 'not-a-uuid' }),
    makeUser({ aud: 'anon' }),
    makeUser({ role: 'anon' }),
    makeUser({ is_anonymous: true }),
    makeUser({ email: '' }),
    makeUser({ email_confirmed_at: null }),
    makeUser({ email_confirmed_at: 'not-a-date' }),
    makeUser({ app_metadata: { provider: 'github' } }),
    makeUser({ app_metadata: { provider: 'phone' } }),
    makeUser({ app_metadata: { providers: ['github'] } }),
    makeUser({ app_metadata: {} }),
  ];
  for (const invalidUser of deniedCases) {
    assert.deepEqual(plannerAccessDecision(invalidUser, OWNER_EMAIL, 'true', 'true'), {
      ok: false,
      code: 'access_denied',
    });
    assert.equal(plannerAccount(invalidUser, OWNER_EMAIL, 'true', 'true'), null);
  }
  assert.deepEqual(plannerAccessDecision(ownerGoogle, '   ', 'true', 'true'), {
    ok: false,
    code: 'access_denied',
  });

  // Backward compatibility of plannerAccount and ownerIdFor.
  assert.deepEqual(plannerAccount(ownerGoogle, OWNER_EMAIL), { ownerId: OWNER_ID, legacy: true });
  assert.equal(plannerAccount(guestGoogle, OWNER_EMAIL), null);
  assert.equal(ownerIdFor(ownerGoogle, OWNER_EMAIL), OWNER_ID);
  assert.equal(ownerIdFor(guestGoogle, OWNER_EMAIL), null);
});

test('GET /api/auth/config returns exact non-PII capability booleans with private no-store header', async () => {
  const prevEmail = process.env.EMAIL_AUTH;
  const prevMulti = process.env.MULTI_USER;
  const prevOwner = process.env.OWNER_EMAIL;

  try {
    process.env.OWNER_EMAIL = 'secret-owner@example.test';
    const cases: Array<{
      emailAuth: string | undefined;
      multiUser: string | undefined;
      expected: { emailAuth: boolean; multiUser: boolean };
    }> = [
      { emailAuth: undefined, multiUser: undefined, expected: { emailAuth: false, multiUser: false } },
      { emailAuth: 'true', multiUser: undefined, expected: { emailAuth: true, multiUser: false } },
      { emailAuth: undefined, multiUser: 'true', expected: { emailAuth: false, multiUser: true } },
      { emailAuth: 'true', multiUser: 'true', expected: { emailAuth: true, multiUser: true } },
      { emailAuth: 'True', multiUser: '1', expected: { emailAuth: false, multiUser: false } },
    ];

    for (const c of cases) {
      if (c.emailAuth === undefined) delete process.env.EMAIL_AUTH;
      else process.env.EMAIL_AUTH = c.emailAuth;
      if (c.multiUser === undefined) delete process.env.MULTI_USER;
      else process.env.MULTI_USER = c.multiUser;

      const response = await getAuthConfig();
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      const raw = await response.text();
      assert.equal(raw.includes('secret-owner@example.test'), false);
      const body = JSON.parse(raw) as Record<string, unknown>;
      assert.deepEqual(Object.keys(body).sort(), ['emailAuth', 'multiUser']);
      assert.deepEqual(body, c.expected);
    }
  } finally {
    if (prevEmail === undefined) delete process.env.EMAIL_AUTH;
    else process.env.EMAIL_AUTH = prevEmail;
    if (prevMulti === undefined) delete process.env.MULTI_USER;
    else process.env.MULTI_USER = prevMulti;
    if (prevOwner === undefined) delete process.env.OWNER_EMAIL;
    else process.env.OWNER_EMAIL = prevOwner;
  }
});

test('PREAUTH_IP_LIMIT_MULTIPLIER scales pre-auth IP guard without changing base limits', async () => {
  assert.equal(PREAUTH_IP_LIMIT_MULTIPLIER, 5);
  const config = parseRateLimitConfig({
    RATE_LIMIT_MAX_READS: '2',
    RATE_LIMIT_MAX_WRITES: '1',
    RATE_LIMIT_WINDOW_SEC: '60',
  });
  const limiter = createMemoryRateLimiter({ now: () => 1_000_000 });

  for (let i = 0; i < 10; i++) {
    const decision = await checkRateLimit({
      kind: 'read',
      identifier: 'ip-preauth:1.2.3.4',
      config,
      limitMultiplier: PREAUTH_IP_LIMIT_MULTIPLIER,
      limiter,
    });
    assert.equal(decision.allowed, true, `Expected pre-auth read #${i + 1} to be allowed`);
    assert.equal(decision.limit, 10);
  }
  const blockedPreauth = await checkRateLimit({
    kind: 'read',
    identifier: 'ip-preauth:1.2.3.4',
    config,
    limitMultiplier: PREAUTH_IP_LIMIT_MULTIPLIER,
    limiter,
  });
  assert.equal(blockedPreauth.allowed, false);
  assert.equal(blockedPreauth.remaining, 0);
  assert.ok(blockedPreauth.retryAfterSec >= 1);

  // Base per-user limit stays exact 1x maxReads.
  const firstUserRead = await checkRateLimit({ kind: 'read', identifier: `user:${VISITOR_ID}`, config, limiter });
  const secondUserRead = await checkRateLimit({ kind: 'read', identifier: `user:${VISITOR_ID}`, config, limiter });
  const thirdUserRead = await checkRateLimit({ kind: 'read', identifier: `user:${VISITOR_ID}`, config, limiter });
  assert.equal(firstUserRead.allowed, true);
  assert.equal(secondUserRead.allowed, true);
  assert.equal(thirdUserRead.allowed, false);

  const routeSource = readRepoFile('app/api/plan/route.ts');
  assert.match(routeSource, /\bplannerAccessDecision\b/);
  assert.match(routeSource, /['"]origin_denied['"]/);
  assert.match(routeSource, /\bcode\s*:\s*decision\.code\b/);
  assert.match(routeSource, /ip-preauth:/);
  assert.match(routeSource, /\bPREAUTH_IP_LIMIT_MULTIPLIER\b/);
  assert.match(routeSource, /!==\s*['"]unknown['"]/);
  assert.match(routeSource, /user:\$\{ownerId\}/);
  assert.match(routeSource, /ip:\$\{[^}]+\}/);
  assert.doesNotMatch(routeSource, /\$queryRawUnsafe|\$executeRawUnsafe/);
});

test('assertRlsRoleSafe skips dev/loopback/override and fails closed in multi-user production', async () => {
  const skipEnvs: Array<Record<string, string | undefined>> = [
    { NODE_ENV: 'development', MULTI_USER: 'true', APP_ORIGIN: 'https://lifeos-planner-aman.vercel.app' },
    { NODE_ENV: 'test', MULTI_USER: 'true', APP_ORIGIN: 'https://lifeos-planner-aman.vercel.app' },
    { NODE_ENV: 'production', MULTI_USER: 'false', APP_ORIGIN: 'https://lifeos-planner-aman.vercel.app' },
    { NODE_ENV: 'production', MULTI_USER: undefined, APP_ORIGIN: 'https://lifeos-planner-aman.vercel.app' },
    {
      NODE_ENV: 'production',
      MULTI_USER: 'true',
      ALLOW_UNRESTRICTED_DB_ROLE: 'true',
      APP_ORIGIN: 'https://lifeos-planner-aman.vercel.app',
    },
    { NODE_ENV: 'production', MULTI_USER: 'true', APP_ORIGIN: 'http://127.0.0.1:35497' },
    { NODE_ENV: 'production', MULTI_USER: 'true', APP_ORIGIN: 'https://localhost:3000' },
    { NODE_ENV: 'production', MULTI_USER: 'true', APP_ORIGIN: 'https://[::1]:3000' },
    { NODE_ENV: 'production', MULTI_USER: 'true', APP_ORIGIN: 'http://app.localhost:3000' },
  ];

  for (const env of skipEnvs) {
    let called = false;
    await assertRlsRoleSafe({
      env,
      queryRole: async () => {
        called = true;
        return { rolsuper: true, rolbypassrls: true };
      },
    });
    assert.equal(called, false, `Expected queryRole to be skipped for env ${JSON.stringify(env)}`);
  }

  const prodEnv = {
    NODE_ENV: 'production',
    MULTI_USER: 'true',
    APP_ORIGIN: 'https://lifeos-planner-aman.vercel.app',
  };

  let checked = false;
  await assertRlsRoleSafe({
    env: prodEnv,
    queryRole: async () => {
      checked = true;
      return { rolsuper: false, rolbypassrls: false };
    },
  });
  assert.equal(checked, true);

  for (const unsafeRow of [
    { rolsuper: true, rolbypassrls: false },
    { rolsuper: false, rolbypassrls: true },
    { rolsuper: true, rolbypassrls: true },
    null,
    undefined,
  ]) {
    await assert.rejects(
      () => assertRlsRoleSafe({ env: prodEnv, queryRole: async () => unsafeRow }),
      `Expected assertRlsRoleSafe to reject for row ${JSON.stringify(unsafeRow)}`,
    );
  }

  await assert.rejects(() =>
    assertRlsRoleSafe({
      env: prodEnv,
      queryRole: async () => {
        throw new Error('pg_roles lookup failed');
      },
    }),
  );

  const plannerSource = readRepoFile('lib/server/planner.ts');
  assert.match(plannerSource, /\$queryRaw`/);
  assert.match(plannerSource, /\bpg_roles\b/);
  assert.doesNotMatch(plannerSource, /\$queryRawUnsafe|\$executeRawUnsafe/);
  const asAccountIndex = plannerSource.indexOf('async function asAccount');
  assert.ok(asAccountIndex >= 0, 'Expected async function asAccount in lib/server/planner.ts');
  const asAccountSlice = plannerSource.slice(asAccountIndex);
  assert.match(asAccountSlice, /\bassertRlsRoleSafe\s*\(/);
});

test('ApiError, parseRetryAfter, and planRequest preserve compatibility and parse Retry-After/code', async t => {
  const legacyErr = new ApiError(403);
  assert.equal(legacyErr.status, 403);
  assert.equal(legacyErr.code, undefined);
  assert.equal(legacyErr.retryAfterSec, undefined);
  assert.ok(legacyErr instanceof Error);

  const richErr = new ApiError(429, { code: 'rate_limited', retryAfterSec: 12 });
  assert.equal(richErr.status, 429);
  assert.equal(richErr.code, 'rate_limited');
  assert.equal(richErr.retryAfterSec, 12);

  const now = Date.UTC(2026, 11, 29, 12, 0, 0);
  assert.equal(parseRetryAfter('15', now), 15);
  assert.equal(parseRetryAfter('0', now), 1);
  assert.equal(parseRetryAfter('9999', now), 300);
  assert.equal(parseRetryAfter('-5', now), undefined);
  assert.equal(parseRetryAfter('abc', now), undefined);
  assert.equal(parseRetryAfter(null, now), undefined);
  assert.equal(parseRetryAfter(new Date(now + 20_000).toUTCString(), now), 20);
  assert.equal(parseRetryAfter(new Date(now - 5_000).toUTCString(), now), 1);

  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ error: 'Access denied', code: 'provider_disabled' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  const request = planRequest(async () => 'token', new AbortController().signal);
  await assert.rejects(
    () => request(),
    (error: unknown) =>
      error instanceof ApiError && error.status === 403 && error.code === 'provider_disabled',
  );
});

test('PlanSync pauses idle polling when hidden, flushes unsaved writes, passes 403 code, and backs off on 429', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const initial: Snapshot = { revision: 1, data: makePlan('Initial') };
  let calls = 0;
  let writes = 0;
  const views: View[] = [];
  const hidden = true;

  const sync = new PlanSync(
    async write => {
      calls += 1;
      if (write) {
        writes += 1;
        return { revision: write.revision + 1, data: write.data };
      }
      return initial;
    },
    view => views.push(view),
    () => assert.fail('Unexpected denial'),
    () => hidden,
  );
  t.after(() => sync.stop());

  const flushMicrotasks = () => new Promise<void>(resolve => setImmediate(resolve));

  await sync.sync();
  assert.equal(calls, 1);

  // Idle read polling must stay paused while tab is hidden.
  t.mock.timers.tick(30_000);
  await flushMicrotasks();
  assert.equal(calls, 1);

  // Pending unsaved edits MUST still flush promptly even while tab is hidden.
  sync.change(makePlan('Offline-ish edit'));
  t.mock.timers.tick(500);
  await flushMicrotasks();
  assert.equal(writes, 1);
  assert.equal(sync.unsaved, false);

  // 403 reason code is forwarded to denied callback.
  let deniedArgs: { status: number; code?: string } | undefined;
  const deniedSync = new PlanSync(
    async () => {
      throw new ApiError(403, { code: 'single_user_only' });
    },
    () => {},
    (status, code) => {
      deniedArgs = { status, code };
    },
  );
  t.after(() => deniedSync.stop());
  await deniedSync.sync();
  assert.deepEqual(deniedArgs, { status: 403, code: 'single_user_only' });

  // 429 Retry-After updates status without stopping permanently.
  let rateLimitedOnce = true;
  const retryViews: View[] = [];
  const retrySync = new PlanSync(
    async () => {
      if (rateLimitedOnce) {
        rateLimitedOnce = false;
        throw new ApiError(429, { retryAfterSec: 12 });
      }
      return initial;
    },
    view => retryViews.push(view),
    () => assert.fail('Unexpected denial'),
    () => false,
  );
  t.after(() => retrySync.stop());
  await retrySync.sync();
  const statusAfter429 = retryViews.at(-1)?.status ?? '';
  assert.ok(statusAfter429.length > 0);
  assert.match(statusAfter429, /12|limit|wait|retry/i);
  t.mock.timers.tick(12_100);
  await flushMicrotasks();
  assert.equal(retryViews.at(-1)?.status, 'Saved');
});

test('app/page.tsx gates email auth on /api/auth/config, handles 403 codes, OAuth errors, and visibilitychange', () => {
  const source = readRepoFile('app/page.tsx');

  assert.match(source, /\/api\/auth\/config/);
  assert.match(source, /cache\s*:\s*['"]no-store['"]/);
  assert.match(source, /emailAuth\b[^<\n]{0,20}&&\s*\(?\s*<EmailAuthSection/);
  assert.match(source, /\bsingle_user_only\b/);
  assert.match(source, /\bprovider_disabled\b/);
  assert.match(source, /location\.hash/);
  assert.match(source, /location\.search/);
  assert.match(source, /history\.replaceState/);
  assert.match(source, /addEventListener\(\s*['"]visibilitychange['"]/);
  assert.match(source, /removeEventListener\(\s*['"]visibilitychange['"]/);
});

test('next.config.mjs emits hardened security headers and docs cover OAuth, RLS guard, and config', async () => {
  type HeaderEntry = { key: string; value: string };
  type HeaderRule = { source: string; headers: HeaderEntry[] };
  type NextConfigModule = {
    default: {
      poweredByHeader?: boolean;
      experimental?: Record<string, unknown>;
      headers?: () => Promise<HeaderRule[]>;
    };
  };

  const configUrl = pathToFileURL(path.join(ROOT, 'next.config.mjs')).href;
  const loaded = (await import(configUrl)) as NextConfigModule;
  const config = loaded.default;
  assert.equal(config.poweredByHeader, false);
  assert.equal(typeof config.headers, 'function');

  const rules = await config.headers!();
  const rootRule = rules.find(rule => rule.source === '/(.*)');
  assert.ok(rootRule, 'Expected security header rule for /(.*)');
  const headerMap = new Map(rootRule.headers.map(h => [h.key.toLowerCase(), h.value]));

  assert.equal(headerMap.get('x-frame-options'), 'DENY');
  assert.equal(headerMap.get('x-content-type-options'), 'nosniff');
  assert.equal(headerMap.get('referrer-policy'), 'no-referrer');
  const permissions = headerMap.get('permissions-policy') ?? '';
  assert.ok(permissions.length > 0, 'Expected Permissions-Policy header');
  for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'browsing-topics']) {
    assert.ok(permissions.includes(`${feature}=()`), `Permissions-Policy must disable ${feature}`);
  }

  const csp = headerMap.get('content-security-policy') ?? '';
  for (const directive of [
    "frame-ancestors 'none'",
    "object-src 'none'",
    'https://*.supabase.co',
    'https://accounts.google.com',
  ]) {
    assert.ok(csp.includes(directive), `Content-Security-Policy must contain ${directive}`);
  }

  const readme = readRepoFile('README.md');
  const prismaReadme = readRepoFile('prisma/README.md');
  for (const token of [
    'client_user_mismatch',
    'External',
    '/api/auth/config',
    'lifeos_planner',
    'assertRlsRoleSafe',
    'Content-Security-Policy',
  ]) {
    assert.ok(readme.includes(token), `README.md must document ${token}`);
  }
  for (const token of ['lifeos_planner', 'assertRlsRoleSafe']) {
    assert.ok(prismaReadme.includes(token), `prisma/README.md must document ${token}`);
  }
});
