export type RateLimitKind = 'read' | 'write';

export type RateLimitConfig = {
  maxReads: number;
  maxWrites: number;
  windowSec: number;
  maxBuckets: number;
  timeoutMs: number;
  upstashUrl?: string;
  upstashToken?: string;
};

export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
  backend: 'memory' | 'upstash' | 'fail-open';
};

export type RateLimitFetch = typeof fetch;

export const PREAUTH_IP_LIMIT_MULTIPLIER = 5;

const DEFAULT_MAX_READS = 120;
const DEFAULT_MAX_WRITES = 60;
const DEFAULT_WINDOW_SEC = 60;
const DEFAULT_MAX_BUCKETS = 10_000;
const DEFAULT_TIMEOUT_MS = 1_500;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseHttpUrl(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

export function parseRateLimitConfig(
  env: Record<string, string | undefined> = process.env,
): RateLimitConfig {
  const maxReads = parsePositiveInt(env.RATE_LIMIT_MAX_READS, DEFAULT_MAX_READS);
  const maxWrites = parsePositiveInt(env.RATE_LIMIT_MAX_WRITES, DEFAULT_MAX_WRITES);
  const windowSec = parsePositiveInt(env.RATE_LIMIT_WINDOW_SEC, DEFAULT_WINDOW_SEC);
  const rawUrl = parseHttpUrl(env.UPSTASH_REDIS_REST_URL);
  const rawToken = typeof env.UPSTASH_REDIS_REST_TOKEN === 'string'
    ? env.UPSTASH_REDIS_REST_TOKEN.trim()
    : '';
  const hasUpstash = Boolean(rawUrl && rawToken);

  return {
    maxReads,
    maxWrites,
    windowSec,
    maxBuckets: DEFAULT_MAX_BUCKETS,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    upstashUrl: hasUpstash ? rawUrl : undefined,
    upstashToken: hasUpstash ? rawToken : undefined,
  };
}

function firstForwardedValue(header: string | null): string | undefined {
  if (!header) return undefined;
  const first = header.split(',')[0]?.trim();
  return first || undefined;
}

export function clientIpFromRequest(request: Request): string {
  return (
    firstForwardedValue(request.headers.get('x-vercel-forwarded-for')) ??
    firstForwardedValue(request.headers.get('x-forwarded-for')) ??
    (request.headers.get('x-real-ip')?.trim() || undefined) ??
    'unknown'
  );
}

export function rateLimitKey(kind: RateLimitKind, identifier: string): string {
  return `lifeos:rl:${kind}:${identifier}`;
}

type BucketEntry = {
  count: number;
  resetAt: number;
};

export function createMemoryRateLimiter(options?: {
  maxBuckets?: number;
  now?: () => number;
}) {
  const maxBuckets =
    options?.maxBuckets !== undefined &&
    Number.isSafeInteger(options.maxBuckets) &&
    options.maxBuckets > 0
      ? options.maxBuckets
      : DEFAULT_MAX_BUCKETS;
  const now = options?.now ?? Date.now;
  const buckets = new Map<string, BucketEntry>();

  return {
    check(key: string, limit: number, windowSec: number): RateLimitDecision {
      const currentTime = now();
      const windowMs = windowSec * 1000;
      const existing = buckets.get(key);

      if (existing && existing.resetAt <= currentTime) {
        buckets.delete(key);
      }

      const active = buckets.get(key);
      if (!active) {
        if (buckets.size >= maxBuckets) {
          for (const [bucketKey, entry] of buckets) {
            if (entry.resetAt <= currentTime) {
              buckets.delete(bucketKey);
            }
          }
          if (buckets.size >= maxBuckets) {
            const oldestKey = buckets.keys().next().value;
            if (oldestKey !== undefined) {
              buckets.delete(oldestKey);
            }
          }
        }
        const resetAt = currentTime + windowMs;
        buckets.set(key, { count: 1, resetAt });
        const allowed = 1 <= limit;
        return {
          allowed,
          limit,
          remaining: Math.max(0, limit - 1),
          resetAt,
          retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil(windowMs / 1000)),
          backend: 'memory',
        };
      }

      active.count += 1;
      const allowed = active.count <= limit;
      const retryAfterSec = allowed
        ? 0
        : Math.max(1, Math.ceil((active.resetAt - currentTime) / 1000));

      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - active.count),
        resetAt: active.resetAt,
        retryAfterSec,
        backend: 'memory',
      };
    },
    clear(): void {
      buckets.clear();
    },
  };
}

const defaultMemoryLimiter = createMemoryRateLimiter();

export function resetMemoryRateLimiter(): void {
  defaultMemoryLimiter.clear();
}

export async function checkRateLimit(opts: {
  kind: RateLimitKind;
  identifier: string;
  env?: Record<string, string | undefined>;
  config?: RateLimitConfig;
  limitMultiplier?: number;
  fetchImpl?: RateLimitFetch;
  now?: () => number;
  limiter?: ReturnType<typeof createMemoryRateLimiter>;
}): Promise<RateLimitDecision> {
  const config = opts.config ?? parseRateLimitConfig(opts.env);
  const baseLimit = opts.kind === 'write' ? config.maxWrites : config.maxReads;
  const multiplier =
    opts.limitMultiplier !== undefined &&
    Number.isFinite(opts.limitMultiplier) &&
    opts.limitMultiplier >= 1
      ? Math.floor(opts.limitMultiplier)
      : 1;
  const limit = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, baseLimit * multiplier));
  const windowSec = config.windowSec;
  const key = rateLimitKey(opts.kind, opts.identifier);

  if (config.upstashUrl && config.upstashToken) {
    const nowMs = (opts.now ?? Date.now)();
    const failOpen = (): RateLimitDecision => ({
      allowed: true,
      limit,
      remaining: limit,
      resetAt: nowMs + windowSec * 1000,
      retryAfterSec: 0,
      backend: 'fail-open',
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const endpoint = `${config.upstashUrl.replace(/\/+$/, '')}/pipeline`;
      const response = await (opts.fetchImpl ?? fetch)(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.upstashToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', key],
          ['EXPIRE', key, windowSec, 'NX'],
          ['TTL', key],
        ]),
        signal: controller.signal,
        cache: 'no-store',
      });

      if (!response.ok) return failOpen();

      const body: unknown = await response.json();
      if (!Array.isArray(body) || body.length < 2) return failOpen();

      const incrEntry = body[0] as { result?: unknown; error?: unknown } | null;
      const ttlEntry = body[body.length - 1] as { result?: unknown; error?: unknown } | null;
      if (!incrEntry || typeof incrEntry !== 'object' || incrEntry.error) return failOpen();
      if (!ttlEntry || typeof ttlEntry !== 'object' || ttlEntry.error) return failOpen();

      const count = incrEntry.result;
      const ttlRaw = ttlEntry.result;
      if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return failOpen();
      if (typeof ttlRaw !== 'number' || !Number.isFinite(ttlRaw)) return failOpen();

      const ttlSec = ttlRaw > 0 ? Math.ceil(ttlRaw) : windowSec;
      const allowed = count <= limit;
      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - count),
        resetAt: nowMs + ttlSec * 1000,
        retryAfterSec: allowed ? 0 : Math.max(1, ttlSec),
        backend: 'upstash',
      };
    } catch {
      return failOpen();
    } finally {
      clearTimeout(timer);
    }
  }

  return (opts.limiter ?? defaultMemoryLimiter).check(key, limit, windowSec);
}
