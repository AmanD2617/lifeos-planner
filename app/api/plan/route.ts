import { createClient } from '@supabase/supabase-js';
import { bearerToken, plannerAccount, sameOrigin } from '@/lib/server/access';
import { parseWrite } from '@/lib/server/body';
import { logPlanError, recordPlanMetrics, type PlanMethod } from '@/lib/server/metrics';
import { readPlan, writePlan } from '@/lib/server/planner';
import { checkRateLimit, clientIpFromRequest, type RateLimitKind } from '@/lib/server/ratelimit';

export const runtime = 'nodejs';

async function handle(request: Request, write: boolean) {
  const startedAt = performance.now();
  const method: PlanMethod = write ? 'PUT' : 'GET';
  const kind: RateLimitKind = write ? 'write' : 'read';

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

  const ipDecision = await checkRateLimit({
    kind,
    identifier: `ip:${clientIpFromRequest(request)}`,
  });
  if (!ipDecision.allowed) return tooManyRequests(ipDecision.retryAfterSec);

  const token = bearerToken(request.headers.get('authorization'));
  if (!token) return reply({ error: 'Sign in required' }, 401);
  if (write && !sameOrigin(request.headers.get('origin'), process.env.APP_ORIGIN)) {
    return reply({ error: 'Origin denied' }, 403);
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
        logPlanError({ method, stage: 'auth', status: 503, error });
        return reply({ error: 'Authentication unavailable' }, 503);
      }
      return reply({ error: 'Invalid session' }, 401);
    }
    const account = plannerAccount(data.user, owner, process.env.MULTI_USER, process.env.EMAIL_AUTH);
    if (!account) return reply({ error: 'Access denied' }, 403);
    const { ownerId, legacy } = account;

    const userDecision = await checkRateLimit({
      kind,
      identifier: `user:${ownerId}`,
    });
    if (!userDecision.allowed) return tooManyRequests(userDecision.retryAfterSec);

    if (!write) return reply({ ...(await readPlan(ownerId)), legacy });

    const parsed = await parseWrite(request);
    if (parsed.error) return reply({ error: 'Invalid plan request' }, parsed.error);
    const revision = await writePlan(ownerId, parsed.snapshot);
    return revision === null
      ? reply({ error: 'Plan changed. Reload before saving.' }, 409)
      : reply({ revision });
  } catch (err) {
    logPlanError({ method, stage: write ? 'write_plan' : 'read_plan', status: 503, error: err });
    return reply({ error: 'Planner unavailable' }, 503);
  }
}

export function GET(request: Request) {
  return handle(request, false);
}

export function PUT(request: Request) {
  return handle(request, true);
}
