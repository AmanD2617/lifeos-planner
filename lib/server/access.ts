import { z } from 'zod';

const allowedUser = z.object({
  id: z.uuid(),
  aud: z.literal('authenticated'),
  role: z.literal('authenticated'),
  email: z.email(),
  email_confirmed_at: z.iso.datetime({ offset: true }),
  app_metadata: z.object({ provider: z.enum(['google', 'email']) }),
  is_anonymous: z.literal(false).optional(),
});

// Accept only user data obtained from Supabase Auth's getUser(token).
export function plannerAccount(user: unknown, ownerEmail: string, multiUser?: string, emailAuth?: string) {
  const result = allowedUser.safeParse(user);
  if (!result.success || !ownerEmail.trim()) return null;
  if (result.data.app_metadata.provider === 'email' && emailAuth !== 'true') return null;
  const legacy = result.data.email.toLowerCase() === ownerEmail.trim().toLowerCase();
  if (!legacy && multiUser !== 'true') return null;
  // The configured email selects the original roadmap. It never selects a row.
  return { ownerId: result.data.id, legacy };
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
