import { metric } from '@vercel/functions';

export type PlanMethod = 'GET' | 'PUT' | 'POST' | 'DELETE';

export type PlanOutcome =
  | 'ok'
  | 'unauthenticated'
  | 'forbidden'
  | 'rate_limited'
  | 'bad_request'
  | 'conflict'
  | 'unavailable'
  | 'error';

export type MetricEmitter = (name: string, value: number, tags?: Record<string, string>) => void;

const SAFE_ERROR_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const SAFE_ERROR_CODE = /^[A-Za-z0-9_.-]{1,40}$/;

export function outcomeFromStatus(status: number): PlanOutcome {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'rate_limited';
  if (status === 400 || status === 413 || status === 415) return 'bad_request';
  if (status === 409) return 'conflict';
  if (status === 503) return 'unavailable';
  return 'error';
}

export function recordPlanMetrics(opts: {
  method: PlanMethod;
  status: number;
  durationMs: number;
  emit?: MetricEmitter;
}): { outcome: PlanOutcome; tags: { method: PlanMethod; outcome: PlanOutcome } } {
  const outcome = outcomeFromStatus(opts.status);
  const tags = { method: opts.method, outcome };
  const safeDuration = Number.isFinite(opts.durationMs) ? Math.max(0, opts.durationMs) : 0;
  const emit = opts.emit ?? metric;

  try {
    emit('lifeos.plan.request', 1, tags);
    emit('lifeos.plan.duration_ms', safeDuration, tags);
  } catch {
    // Telemetry must never break API responses.
  }

  return { outcome, tags };
}

export function logPlanError(opts: {
  method: PlanMethod;
  stage: string;
  status: number;
  error: unknown;
  write?: (line: string) => void;
}): string {
  let errorName = 'UnknownError';
  let errorCode: string | undefined;

  if (opts.error instanceof Error) {
    errorName = SAFE_ERROR_NAME.test(opts.error.name) ? opts.error.name : 'Error';
  }
  if (opts.error && typeof opts.error === 'object') {
    const candidateName = (opts.error as { name?: unknown }).name;
    if (typeof candidateName === 'string' && SAFE_ERROR_NAME.test(candidateName)) {
      errorName = candidateName;
    }
    const candidateCode = (opts.error as { code?: unknown }).code;
    if (typeof candidateCode === 'string' && SAFE_ERROR_CODE.test(candidateCode)) {
      errorCode = candidateCode;
    } else if (typeof candidateCode === 'number' && Number.isFinite(candidateCode)) {
      errorCode = String(candidateCode);
    }
  }

  const payload: Record<string, string | number> = {
    level: 'error',
    event: 'lifeos.plan.error',
    timestamp: new Date().toISOString(),
    method: opts.method,
    stage: opts.stage,
    status: opts.status,
    errorName,
  };
  if (errorCode !== undefined) {
    payload.errorCode = errorCode;
  }

  const line = JSON.stringify(payload);
  try {
    (opts.write ?? console.error)(line);
  } catch {
    // Logging must never break API responses.
  }
  return line;
}
