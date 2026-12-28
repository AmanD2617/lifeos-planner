import { PrismaClient } from '@prisma/client';
import type { Snapshot } from '../contract';
import { planSchema } from './validation';

const cache = globalThis as typeof globalThis & { plannerDb?: PrismaClient };
const db = cache.plannerDb ??= new PrismaClient();

export async function readPlan(ownerId: string): Promise<Snapshot> {
  const row = await db.planner.findUnique({
    where: { ownerId },
    select: { revision: true, data: true },
  });
  return row
    ? { revision: row.revision, data: planSchema.parse(row.data) }
    : { revision: 0, data: { jobs: [], days: {} } };
}

export async function writePlan(ownerId: string, { revision, data }: Snapshot) {
  // Each branch executes one atomic statement. Concurrent initial saves race
  // on the primary key, later saves on the revision predicate.
  const result = revision === 0
    ? await db.planner.createMany({
        data: [{ ownerId, revision: 1, data }],
        skipDuplicates: true,
      })
    : await db.planner.updateMany({
        where: { ownerId, revision },
        data: { revision: { increment: 1 }, data },
      });
  return result.count === 1 ? revision + 1 : null;
}
