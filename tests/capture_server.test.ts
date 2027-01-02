import assert from 'node:assert/strict';
import test from 'node:test';
import { POST as capturePost } from '../app/api/capture/route';
import {
  DELETE as captureTokenDelete,
  GET as captureTokenGet,
  POST as captureTokenPost,
} from '../app/api/capture/token/route';
import {
  CAPTURE_MAX_BODY_BYTES,
  CAPTURE_TOKEN_PREFIX,
  isValidCaptureTokenFormat,
} from '../lib/capture';
import { channels, stages } from '../lib/contract';
import {
  generateCaptureToken,
  hashCaptureToken,
  parseCaptureBody,
} from '../lib/server/capture';
import { resetMemoryRateLimiter } from '../lib/server/ratelimit';

const ORIGIN = 'https://planner.example.test';

function makeJsonRequest(
  body: string | ReadableStream<Uint8Array>,
  options?: { contentType?: string; contentLength?: string },
): Request {
  const headers = new Headers();
  headers.set('Content-Type', options?.contentType ?? 'application/json; charset=utf-8');
  if (options?.contentLength !== undefined) {
    headers.set('Content-Length', options.contentLength);
  }
  const init: RequestInit & { duplex?: 'half' } = {
    method: 'POST',
    headers,
    body,
  };
  if (typeof body !== 'string') {
    init.duplex = 'half';
  }
  return new Request(`${ORIGIN}/api/capture`, init);
}

test('generateCaptureToken produces unique prefixed high-entropy tokens and hashCaptureToken is deterministic sha256 hex', () => {
  const a = generateCaptureToken();
  const b = generateCaptureToken();

  assert.notEqual(a, b);
  assert.ok(a.startsWith(CAPTURE_TOKEN_PREFIX));
  assert.ok(b.startsWith(CAPTURE_TOKEN_PREFIX));
  assert.equal(isValidCaptureTokenFormat(a), true);
  assert.equal(isValidCaptureTokenFormat(b), true);
  // 32 random bytes base64url-encoded => 43 characters
  assert.equal(a.slice(CAPTURE_TOKEN_PREFIX.length).length, 43);

  const hashA1 = hashCaptureToken(a);
  const hashA2 = hashCaptureToken(a);
  const hashB = hashCaptureToken(b);

  assert.equal(hashA1, hashA2);
  assert.notEqual(hashA1, hashB);
  assert.match(hashA1, /^[0-9a-f]{64}$/);
  assert.notEqual(hashA1, a);
  assert.equal(hashA1.includes(a), false);
});

test('parseCaptureBody accepts valid payloads across all 7 stages and 3 channels', async () => {
  for (const stage of stages) {
    for (const channel of channels) {
      const req = makeJsonRequest(
        JSON.stringify({
          company: '  Acme Corp  ',
          role: '  Software Engineer  ',
          stage,
          channel,
          applied: '2027-01-02',
          next: '2027-01-12',
          note: '  Initial screen  ',
        }),
      );
      const parsed = await parseCaptureBody(req);
      assert.deepEqual(parsed, {
        job: {
          company: 'Acme Corp',
          role: 'Software Engineer',
          stage,
          channel,
          applied: '2027-01-02',
          next: '2027-01-12',
          note: 'Initial screen',
        },
      });
    }
  }
});

test('parseCaptureBody rejects wrong content-type (415), oversize header/chunked body (413), and malformed payloads (400)', async () => {
  assert.deepEqual(
    await parseCaptureBody(makeJsonRequest('{}', { contentType: 'text/plain' })),
    { error: 415 },
  );

  // Content-Length header over limit
  assert.deepEqual(
    await parseCaptureBody(
      makeJsonRequest('{}', { contentLength: String(CAPTURE_MAX_BODY_BYTES + 1) }),
    ),
    { error: 413 },
  );

  // Chunked stream over limit without Content-Length
  const encoder = new TextEncoder();
  const oversizeStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(' '.repeat(CAPTURE_MAX_BODY_BYTES)));
      controller.enqueue(encoder.encode('x'));
      controller.close();
    },
  });
  assert.deepEqual(await parseCaptureBody(makeJsonRequest(oversizeStream)), { error: 413 });

  // Invalid UTF-8 stream
  const badUtf8 = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([0xff, 0xfe, 0xfd]));
      controller.close();
    },
  });
  assert.deepEqual(await parseCaptureBody(makeJsonRequest(badUtf8)), { error: 400 });

  // Malformed JSON
  assert.deepEqual(await parseCaptureBody(makeJsonRequest('{')), { error: 400 });

  // Unknown field rejected by strict schema
  assert.deepEqual(
    await parseCaptureBody(
      makeJsonRequest(JSON.stringify({ company: 'Acme', role: 'SWE', ownerId: 'spoof' })),
    ),
    { error: 400 },
  );

  // Invalid stage
  assert.deepEqual(
    await parseCaptureBody(
      makeJsonRequest(JSON.stringify({ company: 'Acme', role: 'SWE', stage: 'Unknown' })),
    ),
    { error: 400 },
  );

  // Pre-cutoff applied date
  assert.deepEqual(
    await parseCaptureBody(
      makeJsonRequest(JSON.stringify({ company: 'Acme', role: 'SWE', applied: '2026-11-20' })),
    ),
    { error: 400 },
  );
});

test('POST /api/capture returns 401 with private, no-store for missing or malformed bearer tokens', async () => {
  resetMemoryRateLimiter();
  const missing = await capturePost(
    new Request(`${ORIGIN}/api/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company: 'Acme', role: 'SWE' }),
    }),
  );
  assert.equal(missing.status, 401);
  assert.equal(missing.headers.get('Cache-Control'), 'private, no-store');
  const missingBody = await missing.json();

  const malformed = await capturePost(
    new Request(`${ORIGIN}/api/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: ['Bearer', 'invalid-capture-value'].join(' '),
      },
      body: JSON.stringify({ company: 'Acme', role: 'SWE' }),
    }),
  );
  assert.equal(malformed.status, 401);
  assert.equal(malformed.headers.get('Cache-Control'), 'private, no-store');
  const malformedBody = await malformed.json();

  // Do not leak why auth failed.
  assert.deepEqual(missingBody, malformedBody);
});

test('/api/capture/token enforces 401 on missing bearer and 403 on bad origin for POST and DELETE', async () => {
  resetMemoryRateLimiter();
  const prevOrigin = process.env.APP_ORIGIN;
  process.env.APP_ORIGIN = ORIGIN;
  try {
    for (const [fn, method] of [
      [captureTokenGet, 'GET'],
      [captureTokenPost, 'POST'],
      [captureTokenDelete, 'DELETE'],
    ] as const) {
      const res = await fn(new Request(`${ORIGIN}/api/capture/token`, { method }));
      assert.equal(res.status, 401);
      assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
    }

    for (const [fn, method] of [
      [captureTokenPost, 'POST'],
      [captureTokenDelete, 'DELETE'],
    ] as const) {
      const res = await fn(
        new Request(`${ORIGIN}/api/capture/token`, {
          method,
          headers: {
            Authorization: 'Bearer fake-session-token',
            Origin: 'https://evil.example.test',
          },
        }),
      );
      assert.equal(res.status, 403);
      assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
      assert.deepEqual(await res.json(), { error: 'Origin denied', code: 'origin_denied' });
    }
  } finally {
    if (prevOrigin === undefined) {
      delete process.env.APP_ORIGIN;
    } else {
      process.env.APP_ORIGIN = prevOrigin;
    }
  }
});

test('captureJobForOwner retries optimistic concurrency conflicts, returns null after 3 conflicts, and rejects >4 MiB plans', async () => {
  const { CapturePayloadTooLargeError, captureJobForOwner } = await import('../lib/server/capture');
  const incoming = {
    company: 'CloudKeeper',
    role: 'DevOps',
    stage: 'Processing' as const,
    channel: 'On-campus' as const,
    applied: '2027-01-02',
    next: '',
    note: '',
  };

  let attempts = 0;
  const succeeded = await captureJobForOwner('11111111-1111-4111-8111-111111111111', incoming, {
    read: async () => ({ revision: attempts + 1, data: { jobs: [], days: {} } }),
    write: async (_id, snap, aware) => {
      assert.equal(aware, true);
      attempts += 1;
      return attempts < 2 ? null : snap.revision + 1;
    },
  });
  assert.equal(attempts, 2);
  assert.equal(succeeded?.revision, 3);
  assert.equal(succeeded?.action, 'added');

  const exhausted = await captureJobForOwner('11111111-1111-4111-8111-111111111111', incoming, {
    read: async () => ({ revision: 1, data: { jobs: [], days: {} } }),
    write: async () => null,
  });
  assert.equal(exhausted, null);

  const hugeJobs = Array.from({ length: 270 }, (_, idx) => ({
    company: `Corp-${idx}`,
    role: 'Engineer',
    stage: 'Applied' as const,
    channel: 'Off-campus' as const,
    applied: '2027-01-02',
    next: '',
    note: 'n'.repeat(15_900),
  }));
  await assert.rejects(
    () =>
      captureJobForOwner('11111111-1111-4111-8111-111111111111', incoming, {
        read: async () => ({ revision: 1, data: { jobs: hugeJobs, days: {} } }),
        write: async () => 2,
      }),
    CapturePayloadTooLargeError,
  );
});

test('POST /api/capture returns 429 with Retry-After when rate limit is exceeded', async () => {
  resetMemoryRateLimiter();
  const prevLimit = process.env.RATE_LIMIT_MAX_WRITES;
  process.env.RATE_LIMIT_MAX_WRITES = '1';
  try {
    const first = await capturePost(
      new Request(`${ORIGIN}/api/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.77' },
        body: JSON.stringify({ company: 'Acme', role: 'SWE' }),
      }),
    );
    assert.equal(first.status, 401);

    const second = await capturePost(
      new Request(`${ORIGIN}/api/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.77' },
        body: JSON.stringify({ company: 'Acme', role: 'SWE' }),
      }),
    );
    assert.equal(second.status, 429);
    assert.ok(Number(second.headers.get('Retry-After')) >= 1);
  } finally {
    resetMemoryRateLimiter();
    if (prevLimit === undefined) delete process.env.RATE_LIMIT_MAX_WRITES;
    else process.env.RATE_LIMIT_MAX_WRITES = prevLimit;
  }
});
