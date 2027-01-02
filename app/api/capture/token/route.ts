import { createClient } from '@supabase/supabase-js';
import { bearerToken, plannerAccessDecision, sameOrigin } from '@/lib/server/access';
import {
  getCaptureTokenStatus,
  revokeCaptureToken,
  rotateCaptureToken,
} from '@/lib/server/capture';
import { logPlanError, recordPlanMetrics } from '@/lib/server/metrics';
import {
  PREAUTH_IP_LIMIT_MULTIPLIER,
  checkRateLimit,
  clientIpFromRequest,
  type RateLimitKind,
} from '@/lib/server/ratelimit';

export const runtime = 'nodejs';

type TokenMethod = 'GET' | 'POST' | 'DELETE';

async function handle(request: Request, method: TokenMethod) {
  const startedAt = performance.now();
  const kind: RateLimitKind = method === 'GET' ? 'read' : 'write';

  const reply = (body: unknown, status = 200, extraHeaders?: Record<string, string>) => {
    recordPlanMetrics({ method, status, durationMs: performance.now() - startedAt });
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
      kind,
      identifier: `ip:${ip}`,
    });
    if (!ipDecision.allowed) return tooManyRequests(ipDecision.retryAfterSec);
    return reply({ error: 'Sign in required' }, 401);
  }

  if (ip !== 'unknown') {
    const preauthDecision = await checkRateLimit({
      kind,
      identifier: `ip-preauth:${ip}`,
      limitMultiplier: PREAUTH_IP_LIMIT_MULTIPLIER,
    });
    if (!preauthDecision.allowed) return tooManyRequests(preauthDecision.retryAfterSec);
  }

  if (method !== 'GET' && !sameOrigin(request.headers.get('origin'), process.env.APP_ORIGIN)) {
    return reply({ error: 'Origin denied', code: 'origin_denied' }, 403);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const owner = process.env.OWNER_EMAIL;
  if (!url || !key || !owner?.trim()) return reply({ error: 'Unavailable' }, 503);

  try {
    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      if (error && (!error.status || error.status >= 500)) {
        logPlanError({ method, stage: 'capture_token_auth', status: 503, error });
        return reply({ error: 'Authentication unavailable' }, 503);
      }
      const ipDecision = await checkRateLimit({
        kind,
        identifier: `ip:${ip}`,
      });
      if (!ipDecision.allowed) return tooManyRequests(ipDecision.retryAfterSec);
      return reply({ error: 'Invalid session' }, 401);
    }

    const decision = plannerAccessDecision(
      data.user,
      owner,
      process.env.MULTI_USER,
      process.env.EMAIL_AUTH,
    );
    if (!decision.ok) return reply({ error: 'Access denied', code: decision.code }, 403);
    const { ownerId, legacy } = decision;

    const userDecision = await checkRateLimit({
      kind,
      identifier: `user:${ownerId}`,
    });
    if (!userDecision.allowed) return tooManyRequests(userDecision.retryAfterSec);

    if (method === 'GET') {
      return reply(await getCaptureTokenStatus(ownerId));
    }
    if (method === 'POST') {
      return reply(await rotateCaptureToken(ownerId, legacy));
    }
    await revokeCaptureToken(ownerId);
    return reply({ revoked: true });
  } catch (err) {
    const stage =
      method === 'GET'
        ? 'capture_token_status'
        : method === 'POST'
          ? 'capture_token_rotate'
          : 'capture_token_revoke';
    logPlanError({ method, stage, status: 503, error: err });
    return reply({ error: 'Capture token service unavailable' }, 503);
  }
}

export function GET(request: Request) {
  return handle(request, 'GET');
}

export function POST(request: Request) {
  return handle(request, 'POST');
}

export function DELETE(request: Request) {
  return handle(request, 'DELETE');
}
