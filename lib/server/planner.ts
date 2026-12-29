import { PrismaClient, type Prisma } from '@prisma/client';
import type { Snapshot } from '../contract';
import { planSchema } from './validation';

const cache = globalThis as typeof globalThis & { plannerDb?: PrismaClient };
const db = cache.plannerDb ??= new PrismaClient();

// Both the scope and the query must use the same pooled transaction.
// The transaction-local setting expires on commit or rollback.
async function asAccount<T>(ownerId: string, query: (tx: Prisma.TransactionClient) => Promise<T>) {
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
