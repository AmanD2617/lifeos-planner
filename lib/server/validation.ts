// This schema is also used by the browser's backup importer. Keep it pure.
import { z } from 'zod';
import { channels, cutoff, readingKinds, readingStatuses, stages } from '../contract';
import { isSafeReadingUrl, readingLimit } from '../reading';
import { scheduleSchema } from '../schedule';

export const maxBodyBytes = 4 * 1024 * 1024;
const text = (limit: number) =>
  z.string().max(limit).refine(s => !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s));
const name = text(256).refine(s => s.trim().length > 0);
const optionalDate = z.union([z.literal(''), z.iso.date()]);

const job = z.strictObject({
  company: name,
  role: name,
  channel: z.enum(channels),
  stage: z.enum(stages),
  applied: optionalDate.refine(date => !date || date >= cutoff),
  next: optionalDate,
  note: text(16_000),
});

const personalTask = z.strictObject({
  id: z.uuid(),
  title: z.string().trim().pipe(text(200)).refine(value => value.length > 0),
  minutes: z.int().min(1).max(1440),
  done: z.boolean(),
  completedAt: z.iso.datetime({ offset: true }).optional(),
  priority: z.int().min(1).max(3).optional(),
  deadline: z.iso.date().optional(),
  pinned: z.boolean().optional(),
}).refine(task => task.done || task.completedAt === undefined);

const day = z.object({
  scheduleDone: z.array(z.uuid().toLowerCase()).refine(ids => new Set(ids).size === ids.length).optional(),
  custom: z.array(personalTask).max(100).refine(tasks =>
    new Set(tasks.map(task => task.id.toLowerCase())).size === tasks.length
  ).optional(),
  archivedDone: z.int().min(0).max(1_000_000).optional(),
  archivedMinutes: z.int().min(0).max(1_440_000_000).optional(),
  memo: text(16_000).optional(),
  mode: z.enum(['Regular', 'Light']).optional(),
  pages: text(256).optional(),
}).catchall(z.boolean()).refine(value =>
  Object.keys(value).every(key =>
    ['memo', 'mode', 'pages', 'custom', 'archivedDone', 'archivedMinutes', 'scheduleDone'].includes(key) || /^(0|[1-9]\d{0,5})$/.test(key)
  )
);

const readingItem = z.strictObject({
  id: z.uuid(),
  title: z.string().trim().pipe(text(200)).refine(value => value.length > 0),
  kind: z.enum(readingKinds),
  status: z.enum(readingStatuses),
  author: z.string().trim().pipe(text(160)).refine(value => value.length > 0).optional(),
  url: z.string().refine(s => !/[\u0000-\u001F\u007F]/.test(s)).trim().max(2048).refine(isSafeReadingUrl).optional(),
  pagesDone: z.int().min(0).max(100_000).optional(),
  totalPages: z.int().min(0).max(100_000).optional(),
  targetDate: z.iso.date().optional(),
  note: text(4000).optional(),
  updatedAt: z.iso.datetime({ offset: true }).optional(),
}).refine(item =>
  item.pagesDone === undefined || item.totalPages === undefined || item.pagesDone <= item.totalPages
);

// Legacy backups may include unrelated flags. Only retain actual planner fields.
export const planSchema = z.object({
  schedule: scheduleSchema.optional(),
  jobs: z.array(job),
  days: z.record(z.iso.date(), day),
  cleanup: z.enum(['keep','ask','auto']).optional(),
  trash: z.array(z.strictObject({
    date: z.iso.date(),
    task: personalTask.refine(task => task.done && !!task.completedAt),
    removedAt: z.iso.datetime({ offset: true }),
  })).optional(),
  readings: z.array(readingItem).max(readingLimit).refine(items =>
    new Set(items.map(item => item.id.toLowerCase())).size === items.length
  ).optional(),
});

export const snapshotSchema = z.strictObject({
  revision: z.int().min(0).max(2_147_483_646),
  data: planSchema,
  // A round-tripped GET may include template metadata. Never persist it from a write.
  legacy: z.boolean().optional(),
}).transform(({ revision, data }) => ({ revision, data }));
