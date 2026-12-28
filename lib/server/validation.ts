// This schema is also used by the browser's backup importer. Keep it pure.
import { z } from 'zod';
import { channels, cutoff, stages } from '../contract';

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

const day = z.object({
  memo: text(16_000).optional(),
  mode: z.enum(['Regular', 'Light']).optional(),
  pages: text(256).optional(),
}).catchall(z.boolean()).refine(value =>
  Object.keys(value).every(key =>
    ['memo', 'mode', 'pages'].includes(key) || /^(0|[1-9]\d{0,5})$/.test(key)
  )
);

// Legacy backups may include unrelated flags. Only retain actual planner fields.
export const planSchema = z.object({
  jobs: z.array(job),
  days: z.record(z.iso.date(), day),
});

export const snapshotSchema = z.strictObject({
  revision: z.int().min(0).max(2_147_483_646),
  data: planSchema,
});
