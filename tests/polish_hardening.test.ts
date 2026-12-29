import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { cutoff, type Plan, type ReadingItem } from '../lib/contract';
import {
  checkRateLimit,
  clientIpFromRequest,
  createMemoryRateLimiter,
  parseRateLimitConfig,
  rateLimitKey,
  resetMemoryRateLimiter,
} from '../lib/server/ratelimit';
import {
  logPlanError,
  outcomeFromStatus,
  recordPlanMetrics,
} from '../lib/server/metrics';
import { planSchema } from '../lib/server/validation';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ID_1 = '11111111-1111-4111-8111-111111111111';

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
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
  return {
    jobs: [],
    days: {
      [cutoff]: { memo: 'Baseline day' },
    },
    ...(readings !== undefined ? { readings } : {}),
  };
}

function parseSemver(raw: string): [number, number, number] {
  const match = raw.match(/(\d+)\.(\d+)\.(\d+)/);
  assert.ok(match, `Expected semver version string, got: ${raw}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isVersionAtLeast(raw: string, min: [number, number, number]): boolean {
  const [maj, minor, patch] = parseSemver(raw);
  if (maj !== min[0]) return maj > min[0];
  if (minor !== min[1]) return minor > min[1];
  return patch >= min[2];
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

type DecodedPng = {
  width: number;
  height: number;
  pixels: Uint8Array;
};

function decodePng(buffer: Buffer, label: string): DecodedPng {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buffer.length >= 33, `${label} must be large enough to be a valid PNG`);
  assert.equal(buffer.subarray(0, 8).equals(signature), true, `${label} must have valid PNG magic bytes`);

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks: Buffer[] = [];
  let seenIhdr = false;
  let seenIend = false;

  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    assert.ok(dataEnd + 4 <= buffer.length, `${label} truncated chunk ${type}`);
    const data = buffer.subarray(dataStart, dataEnd);

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data.readUInt8(8);
      colorType = data.readUInt8(9);
      const compression = data.readUInt8(10);
      const filter = data.readUInt8(11);
      interlace = data.readUInt8(12);
      assert.equal(compression, 0, `${label} must use zlib compression method 0`);
      assert.equal(filter, 0, `${label} must use adaptive filter method 0`);
      seenIhdr = true;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      seenIend = true;
      break;
    }
    offset = dataEnd + 4;
  }

  assert.equal(seenIhdr, true, `${label} missing IHDR chunk`);
  assert.equal(seenIend, true, `${label} missing IEND chunk`);
  assert.equal(bitDepth, 8, `${label} expected 8-bit PNG (got ${bitDepth})`);
  assert.equal(interlace, 0, `${label} expected non-interlaced PNG`);
  assert.ok(colorType === 2 || colorType === 6, `${label} expected RGB (2) or RGBA (6) PNG, got colorType ${colorType}`);

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  assert.equal(raw.length, height * (1 + stride), `${label} inflated scanline length mismatch`);

  const unfiltered = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filterType = raw[y * (1 + stride)];
    const rowStart = y * (1 + stride) + 1;
    const outStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[rowStart + x];
      const left = x >= bpp ? unfiltered[outStart + x - bpp] : 0;
      const up = y > 0 ? unfiltered[outStart - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? unfiltered[outStart - stride + x - bpp] : 0;
      let decoded: number;
      switch (filterType) {
        case 0:
          decoded = value;
          break;
        case 1:
          decoded = value + left;
          break;
        case 2:
          decoded = value + up;
          break;
        case 3:
          decoded = value + Math.floor((left + up) / 2);
          break;
        case 4:
          decoded = value + paethPredictor(left, up, upLeft);
          break;
        default:
          assert.fail(`${label} unsupported PNG filter type ${filterType}`);
      }
      unfiltered[outStart + x] = decoded & 0xff;
    }
  }

  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const src = i * bpp;
    const dst = i * 4;
    pixels[dst] = unfiltered[src];
    pixels[dst + 1] = unfiltered[src + 1];
    pixels[dst + 2] = unfiltered[src + 2];
    pixels[dst + 3] = bpp === 4 ? unfiltered[src + 3] : 255;
  }

  return { width, height, pixels };
}

function rgbDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

test('planSchema trims readingItem.url and continues rejecting unsafe or invalid URLs', () => {
  const parsed = planSchema.parse(
    basePlan([makeReading({ url: '  https://example.com/post  ' })]),
  );
  assert.equal(parsed.readings?.[0].url, 'https://example.com/post');

  const invalidUrls = [
    '   ',
    'https://example.com/a\nb',
    'https://example.com/a\u0000b',
    'javascript:alert(1)',
    'data:text/html,hi',
    'vbscript:x',
    'file:///etc/passwd',
    'https://example.com/' + 'a'.repeat(2040),
  ];

  for (const url of invalidUrls) {
    assert.equal(
      planSchema.safeParse(basePlan([makeReading({ url })])).success,
      false,
      `Expected planSchema to reject reading URL: ${JSON.stringify(url)}`,
    );
  }
});

test('components/Reading.tsx uses All types and All statuses for filter defaults', () => {
  const source = readRepoFile('components/Reading.tsx');

  assert.doesNotMatch(
    source,
    /<option\s+value=["']["']\s*>\s*All\s*<\/option>/,
    'components/Reading.tsx must not leave generic <option value="">All</option>',
  );

  const kindSelect = source.match(/<select[^>]*aria-label=["']Filter reading kind["'][^>]*>([\s\S]*?)<\/select>/);
  assert.ok(kindSelect, 'Expected select with aria-label="Filter reading kind"');
  assert.match(kindSelect[1], /<option\s+value=["']["']\s*>\s*All types\s*<\/option>/);

  const statusSelect = source.match(/<select[^>]*aria-label=["']Filter reading status["'][^>]*>([\s\S]*?)<\/select>/);
  assert.ok(statusSelect, 'Expected select with aria-label="Filter reading status"');
  assert.match(statusSelect[1], /<option\s+value=["']["']\s*>\s*All statuses\s*<\/option>/);
});

test('app/page.tsx handles PASSWORD_RECOVERY with validated updateUser modal while preserving existing flows', () => {
  const source = readRepoFile('app/page.tsx');

  assert.match(source, /import\s*\{[^}]*\bModal\b[^}]*\}\s*from\s*["']@\/components\/ui\/dialog["']/);
  assert.match(source, /onAuthStateChange\(/);
  assert.match(source, /["']PASSWORD_RECOVERY["']/);
  assert.match(source, /updateUser\(\s*\{\s*password\b/);
  assert.match(source, /<\s*8|length\s*<\s*8|minLength=\{8\}/);
  assert.match(source, /!==\s*confirm|confirm\s*!==|password\s*!==|!==\s*password/i);
  assert.match(source, /role=["']alert["']/);

  assert.ok(source.includes('Continue with Google'));
  assert.ok(source.includes('Forgot password?'));
  assert.ok(source.includes('Create account'));
  assert.ok(source.includes('Download draft'));
  assert.ok(source.includes('Sign out'));
  assert.ok(source.includes('Discard unsaved edits and sign out?'));
  assert.ok(source.includes('Discard local changes and load the latest cloud plan?'));
});

test('public/lifeos-192.png and public/lifeos-512.png match Obsidian/Amber/Terracotta palette with zero legacy green pixels', () => {
  const icons: Array<{ rel: string; size: number }> = [
    { rel: 'public/lifeos-192.png', size: 192 },
    { rel: 'public/lifeos-512.png', size: 512 },
  ];

  for (const { rel, size } of icons) {
    const filePath = path.join(ROOT, rel);
    assert.equal(fs.existsSync(filePath), true, `${rel} must exist`);
    const decoded = decodePng(fs.readFileSync(filePath), rel);
    assert.equal(decoded.width, size, `${rel} width must be ${size}`);
    assert.equal(decoded.height, size, `${rel} height must be ${size}`);

    let obsidianCount = 0;
    let amberCount = 0;
    let terracottaCount = 0;
    let legacyGreenCount = 0;

    for (let i = 0; i < decoded.pixels.length; i += 4) {
      const r = decoded.pixels[i];
      const g = decoded.pixels[i + 1];
      const b = decoded.pixels[i + 2];
      const a = decoded.pixels[i + 3];
      if (a < 16) continue;

      if (rgbDistance(r, g, b, 0x17, 0x1b, 0x24) <= 12) obsidianCount++;
      if (rgbDistance(r, g, b, 0xe5, 0xa2, 0x3c) <= 20) amberCount++;
      if (rgbDistance(r, g, b, 0xc2, 0x5e, 0x3a) <= 20) terracottaCount++;
      if (rgbDistance(r, g, b, 0x13, 0x3c, 0x37) <= 14) legacyGreenCount++;
    }

    assert.ok(obsidianCount > 0, `${rel} must contain Obsidian #171B24 pixels`);
    assert.ok(amberCount > 0, `${rel} must contain Amber #E5A23C pixels`);
    assert.ok(terracottaCount > 0, `${rel} must contain Terracotta #C25E3A pixels`);
    assert.equal(legacyGreenCount, 0, `${rel} must contain zero legacy dark-green #133c37 pixels`);
  }
});

test('parseRateLimitConfig, clientIpFromRequest, and rateLimitKey behave safely', () => {
  const defaults = parseRateLimitConfig({});
  assert.equal(defaults.maxReads, 120);
  assert.equal(defaults.maxWrites, 60);
  assert.equal(defaults.windowSec, 60);
  assert.equal(Boolean(defaults.upstashUrl && defaults.upstashToken), false);

  const overrides = parseRateLimitConfig({
    RATE_LIMIT_MAX_READS: '200',
    RATE_LIMIT_MAX_WRITES: '80',
    RATE_LIMIT_WINDOW_SEC: '120',
    UPSTASH_REDIS_REST_URL: 'https://redis.example.com',
    UPSTASH_REDIS_REST_TOKEN: 'secret-token',
  });
  assert.equal(overrides.maxReads, 200);
  assert.equal(overrides.maxWrites, 80);
  assert.equal(overrides.windowSec, 120);
  assert.equal(overrides.upstashUrl, 'https://redis.example.com');
  assert.equal(overrides.upstashToken, 'secret-token');

  const invalid = parseRateLimitConfig({
    RATE_LIMIT_MAX_READS: '0',
    RATE_LIMIT_MAX_WRITES: '-5',
    RATE_LIMIT_WINDOW_SEC: 'NaN',
    UPSTASH_REDIS_REST_URL: 'ftp://not-http.example.com',
    UPSTASH_REDIS_REST_TOKEN: 'unused',
  });
  assert.equal(invalid.maxReads, 120);
  assert.equal(invalid.maxWrites, 60);
  assert.equal(invalid.windowSec, 60);
  assert.equal(invalid.upstashUrl, undefined);

  const blankCreds = parseRateLimitConfig({
    UPSTASH_REDIS_REST_URL: 'https://redis.example.com',
    UPSTASH_REDIS_REST_TOKEN: '   ',
  });
  assert.equal(blankCreds.upstashToken, undefined);

  assert.equal(
    clientIpFromRequest(new Request('http://localhost/api/plan', { headers: { 'x-vercel-forwarded-for': '203.0.113.10' } })),
    '203.0.113.10',
  );
  assert.equal(
    clientIpFromRequest(new Request('http://localhost/api/plan', { headers: { 'x-forwarded-for': ' 198.51.100.4 , 10.0.0.1' } })),
    '198.51.100.4',
  );
  assert.equal(
    clientIpFromRequest(new Request('http://localhost/api/plan', { headers: { 'x-real-ip': '192.0.2.7' } })),
    '192.0.2.7',
  );
  assert.equal(
    clientIpFromRequest(new Request('http://localhost/api/plan')),
    'unknown',
  );

  assert.notEqual(rateLimitKey('read', 'abc'), rateLimitKey('write', 'abc'));
  assert.notEqual(rateLimitKey('read', 'abc'), rateLimitKey('read', 'def'));
});

test('createMemoryRateLimiter enforces fixed window, resets after expiry, and bounds buckets', () => {
  let nowMs = 1_000_000;
  const limiter = createMemoryRateLimiter({ maxBuckets: 2, now: () => nowMs });

  const first = limiter.check('read:ip:1', 2, 60);
  assert.equal(first.allowed, true);
  assert.equal(first.remaining, 1);
  assert.equal(first.backend, 'memory');

  const second = limiter.check('read:ip:1', 2, 60);
  assert.equal(second.allowed, true);
  assert.equal(second.remaining, 0);

  const blocked = limiter.check('read:ip:1', 2, 60);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(blocked.backend, 'memory');

  limiter.check('read:ip:2', 2, 60);
  limiter.check('read:ip:3', 2, 60);
  const afterEviction = limiter.check('read:ip:1', 2, 60);
  assert.equal(afterEviction.allowed, true);

  nowMs += 60_001;
  const afterWindow = limiter.check('read:ip:1', 2, 60);
  assert.equal(afterWindow.allowed, true);
  assert.equal(afterWindow.remaining, 1);

  resetMemoryRateLimiter();
});

test('checkRateLimit uses Upstash REST /pipeline when configured and fails open on errors', async () => {
  const config = parseRateLimitConfig({
    RATE_LIMIT_MAX_READS: '2',
    RATE_LIMIT_MAX_WRITES: '2',
    RATE_LIMIT_WINDOW_SEC: '60',
    UPSTASH_REDIS_REST_URL: 'https://upstash.example.test',
    UPSTASH_REDIS_REST_TOKEN: 'test-token',
  });

  let calledUrl = '';
  const allowedDecision = await checkRateLimit({
    kind: 'read',
    identifier: 'user-1',
    config,
    fetchImpl: async input => {
      calledUrl = String(input);
      return new Response(JSON.stringify([{ result: 2 }, { result: 60 }]), { status: 200 });
    },
  });
  assert.match(calledUrl, /\/pipeline$/);
  assert.equal(allowedDecision.allowed, true);
  assert.equal(allowedDecision.backend, 'upstash');
  assert.equal(allowedDecision.remaining, 0);

  const blockedDecision = await checkRateLimit({
    kind: 'read',
    identifier: 'user-1',
    config,
    fetchImpl: async () => new Response(JSON.stringify([{ result: 3 }, { result: 45 }]), { status: 200 }),
  });
  assert.equal(blockedDecision.allowed, false);
  assert.equal(blockedDecision.backend, 'upstash');
  assert.equal(blockedDecision.remaining, 0);
  assert.ok(blockedDecision.retryAfterSec >= 1);

  const rejectDecision = await checkRateLimit({
    kind: 'write',
    identifier: 'user-1',
    config,
    fetchImpl: async () => { throw new Error('network down'); },
  });
  assert.equal(rejectDecision.allowed, true);
  assert.equal(rejectDecision.backend, 'fail-open');

  const http500Decision = await checkRateLimit({
    kind: 'write',
    identifier: 'user-1',
    config,
    fetchImpl: async () => new Response('err', { status: 500 }),
  });
  assert.equal(http500Decision.allowed, true);
  assert.equal(http500Decision.backend, 'fail-open');

  const badJsonDecision = await checkRateLimit({
    kind: 'write',
    identifier: 'user-1',
    config,
    fetchImpl: async () => new Response('{not-json', { status: 200 }),
  });
  assert.equal(badJsonDecision.allowed, true);
  assert.equal(badJsonDecision.backend, 'fail-open');

  const timeoutDecision = await checkRateLimit({
    kind: 'read',
    identifier: 'user-1',
    config: { ...config, timeoutMs: 10 },
    fetchImpl: async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }),
  });
  assert.equal(timeoutDecision.allowed, true);
  assert.equal(timeoutDecision.backend, 'fail-open');
});

test('@vercel/functions dependency and metrics/error logging emit bounded zero-PII telemetry', () => {
  const pkg = JSON.parse(readRepoFile('package.json')) as { dependencies?: Record<string, string> };
  const version = pkg.dependencies?.['@vercel/functions'];
  assert.ok(version, 'package.json must declare @vercel/functions in dependencies');
  assert.equal(isVersionAtLeast(version, [3, 9, 0]), true, `@vercel/functions must be >= 3.9.0 (got ${version})`);

  assert.equal(outcomeFromStatus(200), 'ok');
  assert.equal(outcomeFromStatus(401), 'unauthenticated');
  assert.equal(outcomeFromStatus(403), 'forbidden');
  assert.equal(outcomeFromStatus(429), 'rate_limited');
  assert.equal(outcomeFromStatus(400), 'bad_request');
  assert.equal(outcomeFromStatus(413), 'bad_request');
  assert.equal(outcomeFromStatus(415), 'bad_request');
  assert.equal(outcomeFromStatus(409), 'conflict');
  assert.equal(outcomeFromStatus(503), 'unavailable');
  assert.equal(outcomeFromStatus(500), 'error');

  const emitted: Array<{ name: string; value: number; tags: Record<string, string> }> = [];
  const res = recordPlanMetrics({
    method: 'PUT',
    status: 429,
    durationMs: 12.5,
    emit: (name, value, tags) => {
      emitted.push({ name, value, tags: { ...(tags ?? {}) } });
    },
  });
  assert.equal(res.outcome, 'rate_limited');
  assert.deepEqual(Object.keys(res.tags).sort(), ['method', 'outcome']);
  assert.equal(emitted.length, 2);
  const reqMetric = emitted.find(m => m.name === 'lifeos.plan.request');
  const durMetric = emitted.find(m => m.name === 'lifeos.plan.duration_ms');
  assert.ok(reqMetric && reqMetric.value === 1);
  assert.ok(durMetric && durMetric.value >= 0);
  assert.deepEqual(Object.keys(reqMetric.tags).sort(), ['method', 'outcome']);
  assert.deepEqual(Object.keys(durMetric.tags).sort(), ['method', 'outcome']);

  assert.doesNotThrow(() => {
    recordPlanMetrics({
      method: 'GET',
      status: 200,
      durationMs: -5,
      emit: () => { throw new Error('boom'); },
    });
  });

  const lines: string[] = [];
  const fakeAuthHeader = ['Bear', 'er ', 'header.', 'payload.', 'sig'].join('');
  const secretErr = new Error(`${fakeAuthHeader} user@example.com`);
  const raw = logPlanError({
    method: 'GET',
    stage: 'read_plan',
    status: 503,
    error: secretErr,
    write: line => lines.push(line),
  });
  assert.equal(lines.length, 1);
  assert.equal(raw.includes('\n'), false);
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  assert.equal(parsed.level, 'error');
  assert.equal(parsed.event, 'lifeos.plan.error');
  assert.equal(parsed.method, 'GET');
  assert.equal(parsed.stage, 'read_plan');
  assert.equal(parsed.status, 503);
  assert.equal(parsed.errorName, 'Error');
  assert.equal(raw.includes('payload.sig'), false);
  assert.equal(raw.includes('user@example.com'), false);
  assert.equal(raw.includes('Bearer'), false);
});

test('app/api/plan/route.ts wires ratelimit, 429 headers, recordPlanMetrics, and logPlanError', () => {
  const source = readRepoFile('app/api/plan/route.ts');

  assert.match(source, /@\/lib\/server\/ratelimit/);
  assert.match(source, /@\/lib\/server\/metrics/);
  assert.match(source, /429/);
  assert.match(source, /Retry-After/);
  assert.match(source, /Cache-Control['"]?\s*:\s*['"]private,\s*no-store['"]/);
  assert.match(source, /\brecordPlanMetrics\b/);
  assert.match(source, /\blogPlanError\b/);
});

test('.github/workflows/ci.yml and README.md cover CI gates, rate limiting, firewall, metrics, and honest disclosures', () => {
  const ci = readRepoFile('.github/workflows/ci.yml');
  assert.match(ci, /push:/);
  assert.match(ci, /main/);
  assert.match(ci, /pull_request:/);
  assert.match(ci, /contents:\s*read/);
  assert.match(ci, /cancel-in-progress:\s*true/);
  assert.match(ci, /node-version:\s*['"]?22['"]?/);
  assert.match(ci, /npm ci/);
  assert.match(ci, /prisma generate/);
  assert.match(ci, /npm run lint/);
  assert.match(ci, /npm run typecheck/);
  assert.match(ci, /semgrep/);
  assert.match(ci, /rules\.yml/);
  assert.match(ci, /npm test/);
  assert.match(ci, /npm run build/);
  assert.doesNotMatch(ci, /sk-[A-Za-z0-9_-]{20,}/);
  assert.doesNotMatch(ci, /eyJhbGci[A-Za-z0-9._-]{20,}/);

  const readme = readRepoFile('README.md');
  for (const token of [
    'RATE_LIMIT_MAX_READS',
    'RATE_LIMIT_MAX_WRITES',
    'RATE_LIMIT_WINDOW_SEC',
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'vercel firewall',
    'lifeos.plan.request',
    'lifeos.plan.duration_ms',
    'ci.yml',
  ]) {
    assert.ok(readme.includes(token), `README.md must document ${token}`);
  }
  assert.match(readme, /ML-KEM[\s\S]*not been verified and is not claimed/i);
});
