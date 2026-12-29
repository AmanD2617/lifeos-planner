import { PrismaClient, type Prisma } from '@prisma/client';
import type { Snapshot } from '../contract';
import { planSchema } from './validation';

const cache = globalThis as typeof globalThis & { plannerDb?: PrismaClient };
const db = cache.plannerDb ??= new PrismaClient();

type RoleSafetyRow = { rolsuper: boolean; rolbypassrls: boolean };

let rlsRoleVerified = false;

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized === '::1' ||
    /^127(?:\.\d{1,3}){3}$/.test(normalized)
  );
}

function shouldEnforceRlsRole(env: Record<string, string | undefined>): boolean {
  if (env.NODE_ENV !== 'production') return false;
  if (env.MULTI_USER !== 'true') return false;
  if (env.ALLOW_UNRESTRICTED_DB_ROLE === 'true') return false;
  const rawOrigin = env.APP_ORIGIN?.trim();
  if (!rawOrigin) return false;
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== 'https:') return false;
    return !isLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

async function defaultQueryRole(): Promise<RoleSafetyRow | null> {
  const rows = (await db.$queryRaw`
    SELECT rolsuper, rolbypassrls
    FROM pg_roles
    WHERE rolname = current_user
  `) as RoleSafetyRow[];
  return Array.isArray(rows) ? (rows[0] ?? null) : null;
}

export async function assertRlsRoleSafe(options?: {
  env?: Record<string, string | undefined>;
  queryRole?: () => Promise<RoleSafetyRow | null | undefined>;
}): Promise<void> {
  const useCache = !options?.env && !options?.queryRole;
  if (useCache && rlsRoleVerified) return;

  const env = options?.env ?? process.env;
  if (!shouldEnforceRlsRole(env)) return;

  const queryRole = options?.queryRole ?? defaultQueryRole;
  const row = await queryRole();
  if (!row || typeof row.rolsuper !== 'boolean' || typeof row.rolbypassrls !== 'boolean') {
    throw new Error('Unable to verify database role RLS safety.');
  }
  if (row.rolsuper || row.rolbypassrls) {
    throw new Error('Unsafe database role: multi-user production requires a role without SUPERUSER or BYPASSRLS.');
  }

  if (useCache) {
    rlsRoleVerified = true;
  }
}

// Both the scope and the query must use the same pooled transaction.
// The transaction-local setting expires on commit or rollback.
async function asAccount<T>(ownerId: string, query: (tx: Prisma.TransactionClient) => Promise<T>) {
  await assertRlsRoleSafe();
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('lifeos.owner_id', ${ownerId}::text, true)`;
    return query(tx);
  });
}

export async function readPlan(ownerId: string): Promise<Snapshot> {
  const row = await asAccount(ownerId, tx => tx.planner.findUnique({
    where: { ownerId },
    select: { revision: true, data: true },
  }));
  return row
    ? { revision: row.revision, data: planSchema.parse(row.data) }
    : { revision: 0, data: { jobs: [], days: {} } };
}

export async function writePlan(ownerId: string, { revision, data }: Snapshot) {
  // The primary key resolves concurrent initial saves. Updates compare revisions.
  const result = await asAccount(ownerId, tx => revision === 0
    ? tx.planner.createMany({
        data: [{ ownerId, revision: 1, data }],
        skipDuplicates: true,
      })
    : tx.planner.updateMany({
        where: { ownerId, revision },
        data: { revision: { increment: 1 }, data },
      }));
  return result.count === 1 ? revision + 1 : null;
}
