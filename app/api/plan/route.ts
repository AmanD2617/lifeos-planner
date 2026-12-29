import { createClient } from '@supabase/supabase-js';
import { bearerToken, plannerAccount, sameOrigin } from '@/lib/server/access';
import { parseWrite } from '@/lib/server/body';
import { readPlan, writePlan } from '@/lib/server/planner';

export const runtime = 'nodejs';

function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

async function handle(request: Request, write: boolean) {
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
        return reply({ error: 'Authentication unavailable' }, 503);
      }
      return reply({ error: 'Invalid session' }, 401);
    }
    const account = plannerAccount(data.user, owner, process.env.MULTI_USER, process.env.EMAIL_AUTH);
    if (!account) return reply({ error: 'Access denied' }, 403);
    const { ownerId, legacy } = account;
    if (!write) return reply({ ...await readPlan(ownerId), legacy });

    const parsed = await parseWrite(request);
    if (parsed.error) return reply({ error: 'Invalid plan request' }, parsed.error);
    const revision = await writePlan(ownerId, parsed.snapshot);
    return revision === null
      ? reply({ error: 'Plan changed. Reload before saving.' }, 409)
      : reply({ revision });
  } catch {
    return reply({ error: 'Planner unavailable' }, 503);
  }
}

export function GET(request: Request) {
  return handle(request, false);
}

export function PUT(request: Request) {
  return handle(request, true);
}
