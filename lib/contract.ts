export const stages = ['Applied','Processing','Assessment','Interview','Offer','Closed','Verify'] as const;
export const channels = ['On-campus','Off-campus','Unknown'] as const;
export const readingKinds = ['Book', 'Blog', 'Article', 'Paper', 'Other'] as const;
export const readingStatuses = ['To read', 'Reading', 'Finished'] as const;
export type ReadingKind = (typeof readingKinds)[number];
export type ReadingStatus = (typeof readingStatuses)[number];
export type ReadingItem = {
  id: string;
  title: string;
  kind: ReadingKind;
  status: ReadingStatus;
  author?: string;
  url?: string;
  pagesDone?: number;
  totalPages?: number;
  targetDate?: string;
  note?: string;
  updatedAt?: string;
};
export type Job = {company:string; role:string; stage:typeof stages[number]; channel:typeof channels[number]; applied:string; next:string; note:string};
export type PersonalTask = {id:string;title:string;minutes:number;done:boolean;completedAt?:string;priority?:number;deadline?:string;pinned?:boolean};
// A version is effective from its local calendar date until the next version.
// Days use Date.getDay() (Sunday = 0). Only focus blocks can opt in to Light.
export type ScheduleBlock = {
  id: string;
  title: string;
  detail?: string;
  days: number[];
  kind: 'focus' | 'routine' | 'break' | 'note';
  start?: string;
  minutes: number;
  light?: { order?: number; minutes?: number; detail?: string };
};
export type ScheduleVersion = { from: string; blocks: ScheduleBlock[] };
export type ScheduleRow = ScheduleBlock & { done: boolean };

export type Day = {scheduleDone?:string[];custom?:PersonalTask[];archivedDone?:number;archivedMinutes?:number;memo?:string;mode?:'Regular'|'Light';pages?:string; [task:number]:boolean};
export type Plan = {schedule?:ScheduleVersion[];jobs:Job[];days:Record<string,Day>;cleanup?:'keep'|'ask'|'auto';trash?:{date:string;task:PersonalTask;removedAt:string}[];readings?:ReadingItem[]};
export type Snapshot = {revision:number;data:Plan};
export type DashboardProps = {
 legacy:boolean; plan:Plan; change:(next:Plan)=>void; status:string; signOut:()=>void;
 download:()=>void; restore:(file:File)=>Promise<void>; email:string; authProvider?:string;
};
export const cutoff='2026-11-21';
export const endpoint='/api/plan';
// Bearer Supabase access token. GET returns Snapshot (empty plan at revision 0).
// PUT JSON Snapshot with same-origin Origin yields {revision:number}, stale 409.
// Dashboard is the default export of components/Dashboard.tsx.
// UI identifiers: data-testid=task-toggle (first checkbox), day-note (textarea),
// jobs-tab, new-job, company, role, save-job, backup-import (file), backup-export.
// Server validates plan data. Legacy backups can include unknown top-level flags.

