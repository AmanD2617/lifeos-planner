import { z } from 'zod';

const allowedUser = z.object({
  id: z.uuid(),
  aud: z.literal('authenticated'),
  role: z.literal('authenticated'),
  email: z.email(),
  email_confirmed_at: z.iso.datetime({ offset: true }),
  app_metadata: z.object({
    provider: z.string().optional(),
    providers: z.array(z.string()).optional(),
  }),
  is_anonymous: z.literal(false).optional(),
});

export type PlannerAccessDenyCode =
  | 'single_user_only'
  | 'provider_disabled'
  | 'origin_denied'
  | 'access_denied';

export type PlannerAccessDecision =
  | { ok: true; ownerId: string; legacy: boolean }
  | { ok: false; code: PlannerAccessDenyCode };

// Accept only user data obtained from Supabase Auth's getUser(token).
export function plannerAccessDecision(
  user: unknown,
  ownerEmail: string,
  multiUser?: string,
  emailAuth?: string,
): PlannerAccessDecision {
  const result = allowedUser.safeParse(user);
  if (!result.success || !ownerEmail.trim()) {
    return { ok: false, code: 'access_denied' };
  }

  const { provider, providers } = result.data.app_metadata;
  const verifiedProviders = new Set<string>();
  if (provider !== undefined) verifiedProviders.add(provider);
  if (providers !== undefined) {
    for (const entry of providers) verifiedProviders.add(entry);
  }

  const hasGoogle = verifiedProviders.has('google');
  const hasEmail = verifiedProviders.has('email');
  if (!hasGoogle) {
    if (hasEmail) {
      if (emailAuth !== 'true') return { ok: false, code: 'provider_disabled' };
    } else {
      return { ok: false, code: 'access_denied' };
    }
  }

  const legacy = result.data.email.toLowerCase() === ownerEmail.trim().toLowerCase();
  if (!legacy && multiUser !== 'true') {
    return { ok: false, code: 'single_user_only' };
  }
  // The configured email selects the original roadmap. It never selects a row.
  return { ok: true, ownerId: result.data.id, legacy };
}

export function plannerAccount(user: unknown, ownerEmail: string, multiUser?: string, emailAuth?: string) {
  const decision = plannerAccessDecision(user, ownerEmail, multiUser, emailAuth);
  return decision.ok ? { ownerId: decision.ownerId, legacy: decision.legacy } : null;
}

export function ownerIdFor(user: unknown, ownerEmail: string) {
  return plannerAccount(user, ownerEmail)?.ownerId ?? null;
}

export function sameOrigin(origin: string | null, configured: string | undefined) {
  if (!origin || !configured) return false;
  const url = URL.parse(configured);
  return !!url && ['http:', 'https:'].includes(url.protocol)
    && (configured === url.origin || configured === url.origin + '/')
    && origin === url.origin;
}

export function bearerToken(header: string | null) {
  return /^Bearer +([^\s,]+)$/i.exec(header ?? '')?.[1];
}
