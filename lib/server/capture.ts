import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient, type Prisma } from '@prisma/client';
import {
  CAPTURE_MAX_BODY_BYTES,
  CAPTURE_TOKEN_PREFIX,
  captureJobSchema,
  isValidCaptureTokenFormat,
  mergeCapturedJob,
  type CaptureResult,
  type CaptureTokenCreated,
  type CaptureTokenStatus,
} from '../capture';
import type { Job, Snapshot } from '../contract';
import { assertRlsRoleSafe, readPlan, writePlan } from './planner';
import { maxBodyBytes, planSchema } from './validation';

const cache = globalThis as typeof globalThis & { plannerDb?: PrismaClient };
const db = cache.plannerDb ??= new PrismaClient();

const MAX_CONFLICT_RETRIES = 3;

export class CapturePayloadTooLargeError extends Error {
  constructor() {
    super('Captured job would exceed maximum plan size.');
    this.name = 'CapturePayloadTooLargeError';
  }
}

export function generateCaptureToken(): string {
  return `${CAPTURE_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

export function hashCaptureToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

async function asOwner<T>(ownerId: string, query: (tx: Prisma.TransactionClient) => Promise<T>) {
  await assertRlsRoleSafe();
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('lifeos.owner_id', ${ownerId}::text, true)`;
    return query(tx);
  });
}

export async function getCaptureTokenStatus(ownerId: string): Promise<CaptureTokenStatus> {
  const rows = await asOwner(ownerId, tx => tx.$queryRaw<{ createdAt: Date }[]>`
    SELECT "createdAt"
    FROM public."CaptureToken"
    WHERE "ownerId" = ${ownerId}::uuid
    LIMIT 1
  `);
  const row = rows[0];
  if (!row) return { configured: false, createdAt: null };
  return { configured: true, createdAt: row.createdAt.toISOString() };
}

export async function rotateCaptureToken(ownerId: string, legacy = false): Promise<CaptureTokenCreated> {
  const secret = generateCaptureToken();
  const digest = hashCaptureToken(secret);
  const rows = await asOwner(ownerId, tx => tx.$queryRaw<{ createdAt: Date }[]>`
    INSERT INTO public."CaptureToken" ("ownerId", "tokenHash", "legacy", "createdAt")
    VALUES (${ownerId}::uuid, ${digest}, ${legacy}, NOW())
    ON CONFLICT ("ownerId")
    DO UPDATE SET
      "tokenHash" = EXCLUDED."tokenHash",
      "legacy" = EXCLUDED."legacy",
      "createdAt" = EXCLUDED."createdAt"
    RETURNING "createdAt"
  `);
  const createdAt = rows[0]?.createdAt ?? new Date();
  return { token: secret, createdAt: createdAt.toISOString() };
}

export async function revokeCaptureToken(ownerId: string): Promise<boolean> {
  const count = await asOwner(ownerId, tx => tx.$executeRaw`
    DELETE FROM public."CaptureToken"
    WHERE "ownerId" = ${ownerId}::uuid
  `);
  return count > 0;
}

export type ResolvedCaptureAccount = {
  ownerId: string;
  legacy: boolean;
};

export async function resolveCaptureOwner(rawToken: string): Promise<ResolvedCaptureAccount | null> {
  if (!isValidCaptureTokenFormat(rawToken)) return null;
  const digest = hashCaptureToken(rawToken);
  await assertRlsRoleSafe();
  const rows = await db.$transaction(async tx => {
    await tx.$queryRaw`
      SELECT
        set_config('lifeos.owner_id', '', true),
        set_config('lifeos.capture_token_hash', ${digest}::text, true)
    `;
    return tx.$queryRaw<{ ownerId: string; legacy: boolean }[]>`
      SELECT "ownerId"::text AS "ownerId", "legacy"
      FROM public."CaptureToken"
      WHERE "tokenHash" = ${digest}
      LIMIT 1
    `;
  });
  const row = rows[0];
  return row ? { ownerId: row.ownerId, legacy: Boolean(row.legacy) } : null;
}

export type CapturePlanIo = {
  read: (ownerId: string) => Promise<Snapshot>;
  write: (ownerId: string, snapshot: Snapshot, scheduleAware: boolean) => Promise<number | null>;
};

export async function captureJobForOwner(
  ownerId: string,
  incoming: Job,
  io: CapturePlanIo = { read: readPlan, write: writePlan },
): Promise<CaptureResult | null> {
  for (let attempt = 0; attempt < MAX_CONFLICT_RETRIES; attempt += 1) {
    const snapshot = await io.read(ownerId);
    const merged = mergeCapturedJob(snapshot.data.jobs, incoming);
    const sanitizedJobs = merged.jobs.map(job => ({
      ...job,
      note: job.note.replace(/[\uD800-\uDFFF]/g, ''),
    }));
    const nextData = planSchema.parse({ ...snapshot.data, jobs: sanitizedJobs });
    if (Buffer.byteLength(JSON.stringify(nextData), 'utf8') > maxBodyBytes) {
      throw new CapturePayloadTooLargeError();
    }
    const revision = await io.write(
      ownerId,
      { revision: snapshot.revision, data: nextData },
      true,
    );
    if (revision !== null) {
      return {
        ok: true,
        action: merged.action,
        revision,
        job: merged.job,
      };
    }
  }
  return null;
}

export async function parseCaptureBody(
  request: Request,
): Promise<{ job: Job } | { error: 400 | 413 | 415 }> {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return { error: 415 };
  if (!request.body) return { error: 400 };
  if (Number(request.headers.get('content-length')) > CAPTURE_MAX_BODY_BYTES) {
    return { error: 413 };
  }

  // Bound chunked requests too. Do not assume Content-Length is available.
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let length = 0;
  let json = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > CAPTURE_MAX_BODY_BYTES) {
        await reader.cancel();
        return { error: 413 };
      }
      json += decoder.decode(value, { stream: true });
    }
    const parsed = captureJobSchema.safeParse(JSON.parse(json + decoder.decode()));
    if (parsed.success) return { job: parsed.data };
  } catch {
    // Invalid UTF-8, truncated input and malformed JSON are all bad requests.
  } finally {
    reader.releaseLock();
  }
  return { error: 400 };
}
