import type { Plan, ReadingItem, ReadingKind, ReadingStatus } from './contract';

export const readingLimit = 200;

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export function isSafeReadingUrl(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  if (CONTROL_CHARS.test(raw)) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function readingProgress(item: ReadingItem): number | null {
  if (item.totalPages === undefined || !Number.isFinite(item.totalPages) || item.totalPages <= 0) {
    return null;
  }
  const done = item.pagesDone ?? 0;
  if (!Number.isFinite(done)) return null;
  return Math.min(100, Math.max(0, Math.round((done / item.totalPages) * 100)));
}

export function readingDailyPace(item: ReadingItem, today: string): number | null {
  if (
    item.status === 'Finished' ||
    !item.targetDate ||
    item.totalPages === undefined ||
    !Number.isFinite(item.totalPages) ||
    item.totalPages <= 0 ||
    item.targetDate < today
  ) {
    return null;
  }
  const remaining = Math.max(0, item.totalPages - (item.pagesDone ?? 0));
  if (remaining === 0) return 0;
  const targetMs = Date.parse(`${item.targetDate}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return null;
  const daysLeft = Math.round((targetMs - todayMs) / 86_400_000) + 1;
  if (daysLeft < 1) return null;
  return Math.ceil(remaining / daysLeft);
}

export function readingStats(items?: ReadingItem[]): {
  total: number;
  toRead: number;
  reading: number;
  finished: number;
} {
  const list = items ?? [];
  let toRead = 0;
  let reading = 0;
  let finished = 0;
  for (const item of list) {
    if (item.status === 'To read') toRead++;
    else if (item.status === 'Reading') reading++;
    else if (item.status === 'Finished') finished++;
  }
  return { total: list.length, toRead, reading, finished };
}

export function filterReadings(
  items: ReadingItem[],
  filters: {
    kind?: ReadingKind | 'All' | '';
    status?: ReadingStatus | 'All' | '';
    query?: string;
  },
): ReadingItem[] {
  const query = filters.query?.trim().toLowerCase() ?? '';
  return items.filter(item => {
    if (filters.kind && filters.kind !== 'All' && item.kind !== filters.kind) return false;
    if (filters.status && filters.status !== 'All' && item.status !== filters.status) return false;
    if (!query) return true;
    return [item.title, item.author ?? '', item.note ?? '', item.kind].some(value =>
      value.toLowerCase().includes(query),
    );
  });
}

export function readingChanged(plan: Plan, original?: ReadingItem): boolean {
  if (!original) return false;
  const targetId = original.id.toLowerCase();
  const current = (plan.readings ?? []).find(item => item.id.toLowerCase() === targetId);
  if (!current) return true;
  return (
    current.id !== original.id ||
    current.title !== original.title ||
    current.kind !== original.kind ||
    current.status !== original.status ||
    current.author !== original.author ||
    current.url !== original.url ||
    current.pagesDone !== original.pagesDone ||
    current.totalPages !== original.totalPages ||
    current.targetDate !== original.targetDate ||
    current.note !== original.note ||
    current.updatedAt !== original.updatedAt
  );
}

export function changeReading(
  plan: Plan,
  original: ReadingItem | undefined,
  next: ReadingItem | null,
): Plan | null {
  if (readingChanged(plan, original) || (!original && !next)) return null;
  const current = plan.readings ?? [];

  if (!next) {
    const targetId = original!.id.toLowerCase();
    const updated = current.filter(item => item.id.toLowerCase() !== targetId);
    if (updated.length === 0) {
      const rest = { ...plan };
      delete rest.readings;
      return rest;
    }
    return { ...plan, readings: updated };
  }

  const nextId = next.id.toLowerCase();
  if (!original) {
    if (current.length >= readingLimit) return null;
    if (current.some(item => item.id.toLowerCase() === nextId)) return null;
    return { ...plan, readings: [...current, next] };
  }

  const targetId = original.id.toLowerCase();
  if (current.some(item => item.id.toLowerCase() !== targetId && item.id.toLowerCase() === nextId)) {
    return null;
  }
  return {
    ...plan,
    readings: current.map(item => (item.id.toLowerCase() === targetId ? next : item)),
  };
}
