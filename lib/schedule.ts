import { z } from 'zod';
import type { Day, Plan, ScheduleBlock, ScheduleRow, ScheduleVersion } from './contract';

const lightBreak = 10;
const maxEditions = 366;

function minutesAt(start: string) {
  const [hour, minute] = start.split(':').map(Number);
  return 60 * hour + minute;
}

function clock(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function forWeekday(blocks: ScheduleBlock[], weekday: number) {
  return blocks.filter(block => block.days.includes(weekday))
    .sort((a, b) => (a.start ?? '99:99').localeCompare(b.start ?? '99:99'));
}

function lightMinutes(block: ScheduleBlock) {
  return block.light?.minutes ?? block.minutes;
}

// Both the editor and the backup/API validators enforce the same limits.
const safeText = (max: number) => z.string().max(max)
  .refine(s => !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s), 'Remove invalid text characters.');
const blockSchema = z.strictObject({
  id: z.uuid().toLowerCase(),
  title: safeText(120).refine(s => !!s.trim(), 'Enter a title for every block.'),
  detail: safeText(1000).optional(),
  days: z.array(z.int().min(0).max(6)).min(1, 'Select at least one weekday.').max(7)
    .refine(days => new Set(days).size === days.length, 'Choose each weekday only once.'),
  kind: z.enum(['focus', 'routine', 'break', 'note']),
  start: z.iso.time({ precision: -1 }).optional(),
  minutes: z.int().min(0).max(1440),
  light: z.strictObject({
    minutes: z.int().positive().optional(),
    detail: safeText(1000).optional(),
    order: z.int().min(1).max(100).optional(),
  }).optional(),
});

function timingIssue(blocks: ScheduleBlock[]): string | null {
  if (new Set(blocks.map(b => b.id)).size !== blocks.length) return 'Each block needs a unique ID.';
  for (const b of blocks) {
    if (b.light && b.kind !== 'focus') return 'Only focus blocks can be included in Light.';
    if (b.kind === 'note') {
      if (b.start !== undefined || b.minutes !== 0) return 'Notes need no start time and zero minutes.';
    } else {
      if (!b.start || !b.minutes) return 'Enter a start time and positive duration for each timed block.';
      if (minutesAt(b.start) + b.minutes > 1440) return 'Finish each block by midnight.';
      if (lightMinutes(b) > b.minutes) return 'Light minutes cannot exceed Regular minutes.';
    }
  }
  for (let weekday = 0; weekday < 7; weekday++) {
    const rows = forWeekday(blocks, weekday);
    let end = 0;
    for (const b of rows) {
      if (!b.start) continue;
      const start = minutesAt(b.start);
      if (start < end) return 'Regular blocks overlap. Check the time for “' + b.title + '”.';
      end = start + b.minutes;
    }
    const light = rows.filter(b => b.light);
    if (!light.length) continue;
    const orders = light.flatMap(b => b.light?.order ?? []);
    if (new Set(orders).size !== orders.length) return 'Use distinct Light positions on each weekday.';
    const elapsed = light.reduce((sum, b) => sum + lightMinutes(b), light.length > 1 ? lightBreak : 0);
    if (elapsed > 180) return 'Keep Light within 180 minutes including the break.';
    if (minutesAt(light[0].start!) + elapsed > 1440) return 'Finish Light by midnight, including the break.';
  }
  return null;
}

const blocksSchema = z.array(blockSchema).max(100).superRefine((blocks, ctx) => {
  const message = timingIssue(blocks);
  if (message) ctx.addIssue({ code: 'custom', message });
});
const editionSchema = z.strictObject({ from: z.iso.date(), blocks: blocksSchema });
export const scheduleSchema = z.array(editionSchema).max(maxEditions).refine(
  editions => editions.every((edition, i) => !i || edition.from > editions[i - 1].from),
  'Schedule dates must be unique and in chronological order.',
);

export function scheduleIssue(blocks: ScheduleBlock[]): string | null {
  const result = blocksSchema.safeParse(blocks);
  return result.success ? null : result.error.issues[0].message;
}

export function saveSchedule(plan: Plan, from: string, blocks: ScheduleBlock[]): Plan {
  const edition = editionSchema.parse({ from, blocks });
  const schedule = (plan.schedule ?? []).filter(item => item.from !== from);
  if (schedule.length >= maxEditions) throw new RangeError('Schedule history is full.');
  schedule.push(edition);
  schedule.sort((a, b) => a.from.localeCompare(b.from));
  return { ...plan, schedule };
}

export function scheduleAt(plan: Plan, date: string): ScheduleVersion | undefined {
  const schedule = plan.schedule ?? [];
  for (let i = schedule.length - 1; i >= 0; i--) {
    if (schedule[i].from <= date) return schedule[i];
  }
}

function compact(blocks: ScheduleBlock[]): ScheduleBlock[] {
  const included = blocks.filter(b => b.light);
  if (!included.length) return [];
  // Anchor before moving explicitly numbered blocks. Unnumbered blocks keep
  // their relative order, even when the first Regular task moves to the end.
  let start = minutesAt(included[0].start!);
  const ordered = included.filter(b => !b.light?.order);
  const positioned = included.filter(b => b.light?.order)
    .sort((a, b) => a.light!.order! - b.light!.order!);
  for (const b of positioned) ordered.splice(b.light!.order! - 1, 0, b);

  const rows: ScheduleBlock[] = [];
  for (const [index, b] of ordered.entries()) {
    if (index === 1) {
      // Display-only break, deliberately outside the UUID completion namespace.
      rows.push({ id: 'light-break', title: 'Break', kind: 'break', days: b.days,
        start: clock(start), minutes: lightBreak });
      start += lightBreak;
    }
    const minutes = lightMinutes(b);
    rows.push({ ...b, start: clock(start), minutes, detail: b.light?.detail ?? b.detail });
    start += minutes;
  }
  return rows;
}

export function scheduleRows(plan: Plan, date: string, day: Day = plan.days[date] ?? {}): ScheduleRow[] {
  const edition = scheduleAt(plan, date);
  if (!edition) return [];
  const regular = forWeekday(edition.blocks, new Date(date + 'T12:00:00').getDay());
  const rows = day.mode === 'Light' ? compact(regular) : regular;
  const done = new Set(day.scheduleDone);
  return rows.map(b => ({ ...b, done: b.kind === 'focus' && done.has(b.id) }));
}
