import { isValidCaptureTokenFormat } from '@/lib/capture';
import { bearerToken } from '@/lib/server/access';
import {
  CapturePayloadTooLargeError,
  captureJobForOwner,
  hashCaptureToken,
  parseCaptureBody,
  resolveCaptureOwner,
} from '@/lib/server/capture';
import { logPlanError, recordPlanMetrics } from '@/lib/server/metrics';
import {
  PREAUTH_IP_LIMIT_MULTIPLIER,
  checkRateLimit,
  clientIpFromRequest,
} from '@/lib/server/ratelimit';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const startedAt = performance.now();

  const reply = (body: unknown, status = 200, extraHeaders?: Record<string, string>) => {
    recordPlanMetrics({ method: 'POST', status, durationMs: performance.now() - startedAt });
    return Response.json(body, {
      status,
      headers: {
        'Cache-Control': 'private, no-store',
        ...extraHeaders,
      },
    });
  };

  const tooManyRequests = (retryAfterSec: number) =>
    reply(
      { error: 'Too many requests. Please wait a moment and try again.' },
      429,
      { 'Retry-After': String(Math.max(1, retryAfterSec)) },
    );

  const ip = clientIpFromRequest(request);
  const token = bearerToken(request.headers.get('authorization'));
  if (!token) {
    const ipDecision = await checkRateLimit({
      kind: 'write',
      identifier: `ip:${ip}`,
    });
    if (!ipDecision.allowed) return tooManyRequests(ipDecision.retryAfterSec);
    return reply({ error: 'Invalid capture token' }, 401);
  }

  if (ip !== 'unknown') {
    const preauthDecision = await checkRateLimit({
      kind: 'write',
      identifier: `ip-preauth:${ip}`,
      limitMultiplier: PREAUTH_IP_LIMIT_MULTIPLIER,
    });
    if (!preauthDecision.allowed) return tooManyRequests(preauthDecision.retryAfterSec);
  }

  if (!isValidCaptureTokenFormat(token)) {
    const ipDecision = await checkRateLimit({
      kind: 'write',
      identifier: `ip:${ip}`,
    });
    if (!ipDecision.allowed) return tooManyRequests(ipDecision.retryAfterSec);
    return reply({ error: 'Invalid capture token' }, 401);
  }

  const digest = hashCaptureToken(token);
  const tokenDecision = await checkRateLimit({
    kind: 'write',
    identifier: `capture:${digest}`,
  });
  if (!tokenDecision.allowed) return tooManyRequests(tokenDecision.retryAfterSec);

  try {
    const resolved = await resolveCaptureOwner(token);
    if (!resolved) {
      const ipDecision = await checkRateLimit({
        kind: 'write',
        identifier: `ip:${ip}`,
      });
      if (!ipDecision.allowed) return tooManyRequests(ipDecision.retryAfterSec);
      return reply({ error: 'Invalid capture token' }, 401);
    }
    if (!resolved.legacy && process.env.MULTI_USER !== 'true') {
      return reply({ error: 'Access denied', code: 'single_user_only' }, 403);
    }

    const parsed = await parseCaptureBody(request);
    if ('error' in parsed) {
      const message =
        parsed.error === 415
          ? 'Content-Type must be application/json'
          : parsed.error === 413
            ? 'Capture payload too large'
            : 'Invalid capture request';
      return reply({ error: message }, parsed.error);
    }

    const result = await captureJobForOwner(resolved.ownerId, parsed.job);
    if (result === null) {
      return reply({ error: 'Plan changed. Retry capture.' }, 409);
    }
    return reply(result, 200);
  } catch (err) {
    if (err instanceof CapturePayloadTooLargeError) {
      return reply({ error: 'Plan storage limit exceeded' }, 413);
    }
    logPlanError({ method: 'POST', stage: 'capture_job', status: 503, error: err });
    return reply({ error: 'Capture unavailable' }, 503);
  }
}
