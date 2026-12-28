import { z } from 'zod';

const ownerSchema = z.object({
  id: z.uuid(),
  aud: z.literal('authenticated'),
  role: z.literal('authenticated'),
  email: z.email(),
  email_confirmed_at: z.iso.datetime({ offset: true }),
  app_metadata: z.object({ provider: z.literal('google') }),
  is_anonymous: z.literal(false).optional(),
});

// Accept only user data obtained from Supabase Auth's getUser(token).
export function ownerIdFor(user: unknown, ownerEmail: string) {
  const result = ownerSchema.safeParse(user);
  return result.success && result.data.email.toLowerCase() === ownerEmail.trim().toLowerCase()
    ? result.data.id
    : null;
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
