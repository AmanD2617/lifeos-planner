export const stages = ['Applied','Processing','Assessment','Interview','Offer','Closed','Verify'] as const;
export const channels = ['On-campus','Off-campus','Unknown'] as const;
export type Job = {company:string; role:string; stage:typeof stages[number]; channel:typeof channels[number]; applied:string; next:string; note:string};
export type PersonalTask = {id:string;title:string;minutes:number;done:boolean;completedAt?:string;priority?:number;deadline?:string;pinned?:boolean};
export type Day = {custom?:PersonalTask[];archivedDone?:number;archivedMinutes?:number;memo?:string;mode?:'Regular'|'Light';pages?:string; [task:number]:boolean};
export type Plan = {jobs:Job[];days:Record<string,Day>;cleanup?:'keep'|'ask'|'auto';trash?:{date:string;task:PersonalTask;removedAt:string}[]};
export type Snapshot = {revision:number;data:Plan};
export type DashboardProps = {
 legacy:boolean; plan:Plan; change:(next:Plan)=>void; status:string; signOut:()=>void;
 download:()=>void; restore:(file:File)=>Promise<void>; email:string;
};
export const cutoff='2026-11-21';
export const endpoint='/api/plan';
// Bearer Supabase access token. GET returns Snapshot (empty plan at revision 0).
// PUT JSON Snapshot with same-origin Origin yields {revision:number}, stale 409.
// Dashboard is the default export of components/Dashboard.tsx.
// UI identifiers: data-testid=task-toggle (first checkbox), day-note (textarea),
// jobs-tab, new-job, company, role, save-job, backup-import (file), backup-export.
// Server validates plan data. Legacy backups can include unknown top-level flags.

