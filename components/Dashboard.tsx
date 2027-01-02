'use client';

import { useState } from 'react';
import {
  ArrowUpRight, Bell, BookOpen, BriefcaseBusiness, CalendarDays, CalendarRange,
  ChevronLeft, ChevronRight, Clock3, Cloud, CodeXml, Download, Dumbbell, Feather,
  GitBranch, Handshake, LayoutGrid, ListChecks, LogOut, MessagesSquare, Network,
  NotebookPen, Settings as SettingsIcon, Sparkles, SquareTerminal, Target,
} from 'lucide-react';
import type { DashboardProps, Day, PersonalTask, Plan, ScheduleRow } from '@/lib/contract';
import {
  books, completedMinutes, changeTask, dateKey, formatDate, pagePace, plannedMinutes, progress,
  reading, shift, stats, tasks, weekDays, weekIndex, weeks, type TaskSelection,
} from '@/lib/planner';
import { scheduleAt, scheduleRows } from '@/lib/schedule';
import ScheduleEditor from './ScheduleEditor';
import { usage } from '@/lib/storage';
import { CleanupNotice } from './Cleanup';
import { Connections } from './Connections';
import { AiWorkspace, Focus, type AiSessionConfig } from './Focus';
import { InstallAppButton } from './InstallApp';
import { Jobs } from './Jobs';
import { Landscape, Mark } from './Landscape';
import { ReadingCard } from './Reading';
import { ReminderBanner } from './Reminders';
import { Settings } from './Settings';
import { AddTask, TaskEditor, TaskRows, type TaskActions } from './TaskEditor';
import { Button } from './ui/button';

const tabs = [
  { label: 'Daily plan', shortLabel: 'Today', icon: LayoutGrid },
  { label: 'Weekly plan', shortLabel: 'Week', icon: CalendarRange },
  { label: 'Goals', shortLabel: 'Goals', icon: Target },
  { label: 'Jobs', shortLabel: 'Jobs', icon: BriefcaseBusiness },
  { label: 'AI', shortLabel: 'AI', icon: Sparkles },
  { label: 'Settings', shortLabel: 'Settings', icon: SettingsIcon },
];

const symbols = [
  BriefcaseBusiness, SquareTerminal, CodeXml, MessagesSquare, Network,
  GitBranch, Handshake, Dumbbell, BookOpen, Feather,
];

type CalendarProps = { legacy: boolean; date: string; today: string; pick: (key: string) => void; plan: Plan };

type ExtendedDashboardProps = DashboardProps & {
  conflict?: boolean;
  unsaved?: boolean;
  commitRestore?: (data: Plan, expectedBase: Plan) => Promise<boolean>;
};

function formatDuration(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function timeRange(start: string, minutes: number) {
  const [h, m] = start.split(':').map(Number);
  const end = h * 60 + m + minutes;
  return start + '–' + [Math.floor(end / 60), end % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function ScheduleRows({ rows, day, update }: {
  rows: ScheduleRow[];
  day: Day;
  update?: (patch: Day) => void;
}) {
  return rows.map(row => {
    const range = row.start && timeRange(row.start, row.minutes);
    if (row.kind !== 'focus') {
      const Icon = row.kind === 'break' ? Clock3 : row.kind === 'note' ? NotebookPen : CalendarDays;
      return (
        <div key={row.id} className="flex items-center gap-3 py-2.5 text-[var(--text-secondary)]">
          <Icon size={16} className="shrink-0 text-[var(--text-muted)]" aria-hidden />
          <div className="min-w-0 text-[13px] [overflow-wrap:anywhere]">
            {range && <span className="mr-2 inline-block font-medium tabular-nums">{range}</span>}
            <span>{row.title}</span>
            {row.detail && <span className="block sub">{row.detail}</span>}
          </div>
        </div>
      );
    }
    const content = (
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="mb-0.5 flex flex-wrap justify-between gap-1 text-xs font-semibold tabular-nums text-[var(--accent)]">
          {range}<span className="text-[var(--text-muted)]">{row.minutes}m</span>
        </span>
        <strong className={row.done ? 'line-through' : ''}>{row.title}</strong>
        {row.detail && <span className="block sub mt-0.5">{row.detail}</span>}
      </span>
    );
    if (!update) return <div key={row.id} className="flex py-3 text-sm">{content}</div>;
    return (
      <label className="task" key={row.id}>
        <input
          data-testid="task-toggle"
          type="checkbox"
          checked={row.done}
          onChange={event => {
            const ids = new Set(day.scheduleDone);
            if (event.target.checked) ids.add(row.id);
            else ids.delete(row.id);
            update({ scheduleDone: [...ids] });
          }}
        />
        {content}
      </label>
    );
  });
}

function Calendar({ date, today, pick, plan, legacy }: CalendarProps) {
  return (
    <section className="panel calendar" aria-label="Choose day">
      <div className="flex items-center gap-1">
        <label className="relative inline-flex gap-2 items-center mr-auto">
          <CalendarDays size={18} />
          {formatDate(date, { month: 'long', year: 'numeric' })}
          <input
            aria-label="Select date"
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            type="date"
            min="1000-01-08"
            max="9999-12-24"
            value={date}
            onClick={event => event.currentTarget.showPicker?.()}
            onChange={event => {
              if (event.target.value && event.target.validity.valid) pick(event.target.value);
            }}
          />
        </label>
        <Button size="small" variant="outline" onClick={() => pick(today)}>Today</Button>
        <Button size="icon" className="size-8" variant="ghost" aria-label="Previous week" disabled={date < '1000-01-15'} onClick={() => pick(shift(date, -7))}>
          <ChevronLeft size={18} />
        </Button>
        <Button size="icon" className="size-8" variant="ghost" aria-label="Next week" disabled={date > '9999-12-17'} onClick={() => pick(shift(date, 7))}>
          <ChevronRight size={18} />
        </Button>
      </div>
      <div className="grid grid-cols-7 mt-3 gap-1 sm:gap-2">
        {weekDays(date).map(d => {
          const score = progress(d, plan.days[d], legacy, plan);
          return (
            <button
              className="weekday"
              key={d}
              aria-pressed={date === d}
              aria-current={today === d ? 'date' : undefined}
              aria-label={`${formatDate(d, { dateStyle: 'full' })}, ${score.done} of ${score.total} tasks`}
              onClick={() => pick(d)}
            >
              {formatDate(d, { weekday: 'short' })}
              <strong>{Number(d.slice(-2))}</strong>
              <span><i style={{ width: `${score.percent}%` }} /></span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Checklist({
  plan,
  date,
  day,
  update,
  legacy,
  actions,
}: {
  plan: Plan;
  legacy: boolean;
  actions: TaskActions;
  date: string;
  day: Day;
  update: (patch: Day) => void;
}) {
  const mode = day.mode ?? 'Regular';
  const recurring = scheduleAt(plan, date);
  const rows = scheduleRows(plan, date);
  const list = legacy && !recurring ? tasks(date, mode) : [];
  const minutes = plannedMinutes(date, day, legacy, plan);
  const count = list.length + rows.filter(row => row.kind === 'focus').length + (day.custom?.length ?? 0);
  return (
    <section className="panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="heading"><ListChecks size={20} />Daily tasks</h2>
        <div className="flex gap-2 items-center flex-wrap">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-1">
            {(['Regular', 'Light'] as const).map(m => (
              <button
                key={m}
                aria-pressed={m === mode}
                onClick={() => update({ mode: m })}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors aria-pressed:bg-[var(--bg-surface)] aria-pressed:text-[var(--text-primary)] aria-pressed:shadow-xs"
              >
                {m}
              </button>
            ))}
          </div>
          <AddTask date={date} edit={actions.edit} />
        </div>
      </div>
      <p className="sub flex gap-1.5 items-center mt-2 mb-1 tabular-nums">
        <Clock3 size={14} />
        {formatDuration(minutes)} planned · {count} {count === 1 ? 'task' : 'tasks'}
      </p>
      {recurring && mode === 'Light' && !rows.length && (
        <p className="sub mt-3">No Light blocks for this day. Use Edit schedule to include a focus block.</p>
      )}
      {recurring && !!day.custom?.length && <p className="sub mt-2">One-off tasks stay in both modes and add to the scheduled time.</p>}
      {!count && !rows.length && !(recurring && mode === 'Light') && (
        <p className="mt-5 text-sm text-[var(--text-muted)]">
          Nothing planned yet. Add your first task for {formatDate(date)}.
        </p>
      )}
      <div className="divide-y divide-[var(--border-subtle)]">
        <ScheduleRows rows={rows} day={day} update={update} />
        <TaskRows items={day.custom} date={date} actions={actions} />
        {list.map(item => {
          const Icon = symbols[item.id];
          return (
            <label className="task" key={item.id}>
              <input
                data-testid="task-toggle"
                type="checkbox"
                checked={!!day[item.id]}
                onChange={e => update({ [item.id]: e.target.checked })}
              />
              <span className={`tile hue${item.id}`}><Icon size={18} /></span>
              <span className="flex-1 min-w-0">
                <strong>{item.title}</strong>
                <span className="block sub">{item.detail}</span>
              </span>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">{item.minutes}m</span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

function Overview({
  date,
  plan,
  today,
  pick,
  openJobs,
  conflict,
  change,
  legacy,
  actions,
  aiConfig,
  onAiConfigChange,
}: CalendarProps & {
  actions: TaskActions;
  conflict?: boolean;
  openJobs: (due: boolean) => void;
  change: DashboardProps['change'];
  aiConfig: AiSessionConfig;
  onAiConfigChange: (next: AiSessionConfig) => void;
}) {
  const day = plan.days[date] ?? {};
  const update = (patch: Day) => change({ ...plan, days: { ...plan.days, [date]: { ...day, ...patch } } });
  const pace = pagePace(date, day.pages);
  const summary = stats(plan.jobs, today);
  const score = progress(date, day, legacy, plan);
  const week = legacy && !scheduleAt(plan, date) ? weekIndex(date) : -1;

  return (
    <>
      <section className="hero">
        <Landscape />
        <div className="relative">
          <p className="kicker text-[var(--accent)]">
            {formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-[38px]">
            {legacy ? 'Hello, Aman' : 'Your day'}
            <span className="text-[var(--accent)]">.</span>
          </h2>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {week >= 0 ? `Week ${week + 1} · ${weeks[week].title}` : 'Your daily plan'}
          </p>
          <div className="mt-6 max-w-[340px]">
            <div className="flex justify-between text-sm font-medium tabular-nums text-[var(--text-secondary)]">
              <span>{score.done} of {score.total} tasks complete</span>
              <strong className="font-bold text-[var(--accent)]">{score.percent}%</strong>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-muted)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all"
                style={{ width: `${score.percent}%` }}
              />
            </div>
          </div>
        </div>
      </section>
      <div className="overview">
        <div className="grid gap-5 content-start min-w-0">
          <Calendar {...{ date, today, pick, plan, legacy }} />
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <Focus
              plan={plan}
              change={change}
              date={date}
              aiConfig={aiConfig}
              onAiConfigChange={onAiConfigChange}
            />
            <ScheduleEditor plan={plan} change={change} date={date} today={today} disabled={conflict} />
            <Connections plan={plan} change={change} date={date} />
          </div>
          <Checklist {...{ plan, date, day, update, legacy, actions }} />
        </div>
        <div className="grid gap-5 content-start min-w-0">
          <section className="panel">
            <button className="heading justify-between w-full" onClick={() => openJobs(false)}>
              <span className="flex gap-2 items-center"><BriefcaseBusiness size={19} />Job search</span>
              <ArrowUpRight size={18} />
            </button>
            <dl className="grid grid-cols-3 my-5 tabular-nums">
              {Object.entries({ Total: summary.total, Active: summary.active, Offers: summary.offers }).map(([label, n]) => (
                <div key={label} className="flex flex-col-reverse border-l border-[var(--border-subtle)] pl-4 first:pl-0 first:border-none">
                  <dt className="sub">{label}</dt>
                  <dd className="text-2xl font-bold text-[var(--text-primary)]">{n}</dd>
                </div>
              ))}
            </dl>
            <button
              className="flex w-full items-center gap-2 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-[13px] font-semibold text-[var(--warning-text)] transition-colors hover:brightness-[0.98]"
              onClick={() => openJobs(true)}
            >
              <Bell size={16} />
              <span className="tabular-nums">{summary.due} follow-up{summary.due === 1 ? '' : 's'} due</span>
              <ChevronRight className="ml-auto" size={16} />
            </button>
          </section>
          <ReadingCard plan={plan} change={change} today={today} />
          {legacy && (
            <section className="panel">
              <h2 className="heading"><BookOpen size={19} />Reading</h2>
              <div className="flex items-center gap-4 my-4">
                <span aria-hidden className="book"><Mark /></span>
                <div>
                  <strong className="text-sm text-[var(--text-primary)]">Harry Potter</strong>
                  <p className="sub mt-1">{reading(date)}</p>
                </div>
              </div>
              <label>
                Pages left across all three books
                <input
                  className="field"
                  inputMode="numeric"
                  placeholder="Enter remaining pages"
                  maxLength={256}
                  value={day.pages ?? ''}
                  onChange={e => update({ pages: e.target.value })}
                />
              </label>
              {pace !== null && (
                <p className="sub mt-2 tabular-nums">
                  {pace === 0 ? 'All three books finished!' : `${pace} pages per day through 31 Jan 2027`}
                </p>
              )}
            </section>
          )}
          <section className="panel">
            <label>
              <span className="heading"><NotebookPen size={19} />Daily notes</span>
              <textarea
                data-testid="day-note"
                rows={5}
                maxLength={16000}
                className="field mt-4!"
                placeholder="What’s on your mind?"
                value={day.memo ?? ''}
                onChange={e => update({ memo: e.target.value })}
              />
            </label>
          </section>
        </div>
      </div>
    </>
  );
}

function Goals({ plan, open, legacy }: { plan: Plan; open: (date: string) => void; legacy: boolean }) {
  if (!legacy || plan.schedule?.length) {
    const current = dateKey(new Date());
    const planned = [...new Set([...Object.keys(plan.days), ...weekDays(current)])]
      .filter(d => scheduleAt(plan, d) || plan.days[d])
      .filter(d => progress(d, plan.days[d], legacy, plan).total > 0)
      .sort();
    const scores = planned.map(d => progress(d, plan.days[d], legacy, plan));
    const totalDone = scores.reduce((n, s) => n + s.done, 0);
    const totalTasks = scores.reduce((n, s) => n + s.total, 0);
    return (
      <section className="panel">
        <h2 className="heading"><Target size={20} />Personal progress</h2>
        <p className="sub my-4 tabular-nums">
          {totalTasks
            ? `${totalDone} of ${totalTasks} tasks completed`
            : 'Add a task to your daily or weekly plan to track your progress here.'}
        </p>
        {plan.schedule?.length ? <p className="sub mb-4">This week and other dates with saved activity</p> : null}
        {planned.map((d, index) => {
          const score = scores[index];
          return (
            <button
              key={d}
              onClick={() => open(d)}
              className="flex w-full items-center gap-3 rounded-lg border-t border-[var(--border-subtle)] px-2 py-4 text-sm text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              {formatDate(d, { dateStyle: 'medium' })}
              <span className="sub ml-auto tabular-nums">{score.done}/{score.total} tasks</span>
              <ChevronRight size={16} className="text-[var(--text-muted)]" />
            </button>
          );
        })}
        {legacy && <details className="mt-5">
          <summary className="cursor-pointer font-semibold text-sm">Original roadmap</summary>
          <OriginalGoals plan={plan} open={open} />
        </details>}
      </section>
    );
  }
  return <OriginalGoals plan={plan} open={open} />;
}

function OriginalGoals({ plan, open }: { plan: Plan; open: (date: string) => void }) {
  const dates = weeks.flatMap(w => w.problems.map((_, i) => shift(w.start, i)));
  return (
    <div className="grid gap-5">
      <section className="panel">
        <p className="kicker text-[var(--accent)]">29 Dec 2026 – 31 Jan 2027</p>
        <h2 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">January goals</h2>
        <p className="sub mt-1">Days completed across your five-week plan</p>
        <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5 mt-6">
          {tasks(dates[0]).map(({ title, id }) => {
            const count = dates.filter(d => plan.days[d]?.[id]).length;
            const Icon = symbols[id];
            return (
              <div key={id} className="flex gap-3 items-center">
                <span className={`tile hue${id}`}><Icon size={18} /></span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between text-sm tabular-nums">
                    <strong className="text-[var(--text-primary)]">{title}</strong>
                    <span className="sub">{count} / {dates.length}</span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-muted)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all"
                      style={{ width: `${(100 * count) / dates.length}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section className="panel">
        <h2 className="heading"><BookOpen size={20} />Harry Potter · 57 chapters</h2>
        {books.map((book, i) => {
          const days = dates.filter(d => reading(d).includes(book));
          return (
            <button
              key={book}
              className="mt-4 flex w-full items-center gap-3 rounded-lg p-1.5 text-left text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              onClick={() => open(days[0])}
            >
              <span className="tile">{i + 1}</span>
              <span className="flex-1 text-sm font-semibold">
                {book}
                <span className="block sub">{formatDate(days[0])} – {formatDate(days[days.length - 1])}</span>
              </span>
              <ChevronRight size={18} className="text-[var(--text-muted)]" />
            </button>
          );
        })}
      </section>
    </div>
  );
}

function Weekly({
  date,
  plan,
  pick,
  open,
  openJobs,
  legacy,
  actions,
  today,
}: CalendarProps & {
  actions: TaskActions;
  open: (d: string) => void;
  openJobs: () => void;
}) {
  const dates = weekDays(date);
  const index = legacy && !scheduleAt(plan, dates[6]) ? weekIndex(dates[6]) : -1;
  const week = weeks[index];
  const scores = dates.map(d => progress(d, plan.days[d], legacy, plan));
  const plannedMins = dates.reduce((sum, d) => sum + plannedMinutes(d, plan.days[d], legacy, plan), 0);
  const doneMins = dates.reduce((sum, d) => sum + completedMinutes(d, plan.days[d], legacy, plan), 0);
  const doneTasks = scores.reduce((n, s) => n + s.done, 0);
  const totalTasks = scores.reduce((n, s) => n + s.total, 0);
  const remainingTasks = Math.max(0, totalTasks - doneTasks);
  const rolloverTasks = dates.reduce((n, d, i) => (d < today ? n + Math.max(0, scores[i].total - scores[i].done) : n), 0);
  const dueFollowUps = stats(plan.jobs, today).due;

  return (
    <section className="panel">
      <div className="flex flex-wrap justify-between gap-3 items-center">
        {legacy && (
          <div className="flex flex-wrap gap-2">
            {weeks.map((w, i) => (
              <Button variant={index === i ? 'default' : 'outline'} key={w.start} size="small" aria-pressed={index === i} onClick={() => pick(w.start)}>
                Week {i + 1}
              </Button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-1 items-center">
          <Button size="icon" variant="ghost" aria-label="Previous week" disabled={date < '1000-01-15'} onClick={() => pick(shift(date, -7))}>
            <ChevronLeft size={18} />
          </Button>
          <Button size="small" variant="outline" onClick={() => pick(today)}>This week</Button>
          <Button size="icon" variant="ghost" aria-label="Next week" disabled={date > '9999-12-17'} onClick={() => pick(shift(date, 7))}>
            <ChevronRight size={18} />
          </Button>
          <AddTask date={date} edit={actions.edit} />
        </div>
      </div>

      <p className="kicker mt-6 text-[var(--accent)]">{formatDate(dates[0])} – {formatDate(dates[6], { dateStyle: 'medium' })}</p>
      <h2 className="text-2xl font-bold text-[var(--text-primary)]">{week?.title ?? 'Your week'}</h2>
      <p className="sub mt-2 mb-4 tabular-nums">
        {doneTasks} of {totalTasks} tasks complete · {formatDuration(plannedMins)} planned
      </p>

      {/* Weekly review summary strip */}
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-5 tabular-nums">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3.5 py-3">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Completed vs planned</dt>
          <dd className="mt-1 text-base font-bold text-[var(--text-primary)]">
            {formatDuration(doneMins)} <span className="text-xs font-medium text-[var(--text-muted)]">/ {formatDuration(plannedMins)}</span>
          </dd>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3.5 py-3">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Tasks &amp; rollover</dt>
          <dd className="mt-1 text-base font-bold text-[var(--text-primary)]">
            {doneTasks} done · {remainingTasks} left
            {rolloverTasks > 0 && <span className="block text-xs font-medium text-[var(--warning-text)]">{rolloverTasks} from earlier days</span>}
          </dd>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3.5 py-3">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Follow-ups due</dt>
          <dd className="mt-1">
            <button
              type="button"
              onClick={openJobs}
              className="flex w-full items-center justify-between text-left text-base font-bold text-[var(--text-primary)] transition-colors hover:text-[var(--accent)]"
            >
              <span>{dueFollowUps} due</span>
              <ChevronRight size={15} className="text-[var(--text-muted)]" aria-hidden />
            </button>
          </dd>
        </div>
      </dl>

      {week && Object.entries({
        Project: week.code,
        Interviews: week.interview,
        GSoC: week.community,
        Nidanos: week.agency,
        Blog: week.blog,
      }).map(([label, text]) => (
        <p key={label} className="mb-3 text-sm text-[var(--text-secondary)] sm:flex">
          <strong className="block w-28 shrink-0 text-[var(--text-primary)]">{label}</strong>
          {text}
        </p>
      ))}
      <h3 className="heading mt-6 mb-2">{week ? 'Daily DSA practice & tasks' : 'Daily tasks'}</h3>
      {dates.map((d, i) => {
        const score = scores[i];
        const rows = scheduleRows(plan, d);
        const problem = week?.problems[(Date.parse(d) - Date.parse(week.start)) / 86400000];
        return (
          <div key={d} className="border-t border-[var(--border-subtle)]">
            <button
              onClick={() => open(d)}
              className="flex w-full items-center gap-3 rounded-lg px-2 py-4 text-left text-sm transition-colors hover:bg-[var(--bg-hover)]"
            >
              <span className="sub w-12 shrink-0 tabular-nums">{formatDate(d)}</span>
              <strong className="flex-1 min-w-0 text-[var(--text-primary)]">{problem ?? formatDate(d, { weekday: 'long' })}</strong>
              <span className="sub tabular-nums">{score.done}/{score.total} tasks</span>
              <ChevronRight size={16} className="text-[var(--text-muted)]" />
            </button>
            <div className="divide-y divide-[var(--border-subtle)] sm:pl-[60px]">
              {rows.length > 0 && (
                <details className="py-2">
                  <summary className="cursor-pointer text-[13px] font-semibold text-[var(--accent)]">
                    {plan.days[d]?.mode ?? 'Regular'} · {formatDuration(plannedMinutes(d, plan.days[d], legacy, plan))} planned
                  </summary>
                  <ScheduleRows rows={rows} day={plan.days[d] ?? {}} />
                </details>
              )}
              <TaskRows date={d} items={plan.days[d]?.custom} actions={actions} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

export default function Dashboard({
  plan,
  change,
  status,
  signOut,
  download,
  email,
  authProvider,
  legacy,
  conflict,
  unsaved,
  commitRestore,
}: ExtendedDashboardProps) {
  const today = dateKey(new Date());
  const [date, pick] = useState(today);
  const [tab, setTab] = useState(0);
  const [showDue, setDue] = useState(false);
  const [selection, edit] = useState<TaskSelection | null>(null);
  const [aiConfig, setAiConfig] = useState<AiSessionConfig>({ provider: 'OpenAI', model: '', secret: '' });

  const planUsage = usage(plan);
  const storageAlert = planUsage.percent >= 70;
  const todayScore = progress(today, plan.days[today], legacy, plan);
  const pendingTasks = Math.max(0, todayScore.total - todayScore.done);
  const dueFollowUps = stats(plan.jobs, today).due;

  const actions: TaskActions = {
    edit,
    toggle: (taskDate, original) => {
      const toggled: PersonalTask = { ...original, done: !original.done };
      if (toggled.done) {
        toggled.completedAt = new Date().toISOString();
      } else {
        delete toggled.completedAt;
      }
      const next = changeTask(plan, { date: taskDate, original }, taskDate, toggled);
      if (next) change(next);
    },
  };

  function openDay(d: string) {
    pick(d);
    navigate(0);
  }

  function navigate(i: number, due = false) {
    setTab(i);
    setDue(due);
    window.scrollTo(0, 0);
  }

  return (
    <div className="workspace">
      <aside className="sidebar">
        <div className="brand"><Mark />LifeOS</div>
        <nav aria-label="Planner">
          {tabs.map(({ label, shortLabel, icon: Icon }, i) => (
            <button
              key={i}
              type="button"
              data-testid={i === 3 ? 'jobs-tab' : undefined}
              aria-label={label}
              title={i === 5 && storageAlert ? `Settings (${Math.round(planUsage.percent)}% storage used)` : undefined}
              onClick={() => navigate(i)}
              aria-current={tab === i ? 'page' : undefined}
            >
              <Icon size={20} aria-hidden />
              <span className="nav-label-full" aria-hidden="true">{label}</span>
              <span className="nav-label-short" aria-hidden="true">{shortLabel}</span>
              {i === 5 && storageAlert && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1.5 right-1.5 lg:static lg:ml-auto size-2 rounded-full ${
                    planUsage.percent >= 85 ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]'
                  }`}
                />
              )}
            </button>
          ))}
        </nav>
        <button
          type="button"
          className="account"
          onClick={() => navigate(5)}
          aria-label="Account and workspace settings"
        >
          <span className="avatar" aria-hidden="true">{legacy ? 'A' : email.slice(0, 1).toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <strong className="block truncate text-[var(--text-primary)]">{legacy ? 'Aman' : 'My account'}</strong>
            <div className="truncate text-xs text-[var(--text-muted)]" title={email}>{email}</div>
          </div>
          <ChevronRight size={15} className="shrink-0 text-[var(--text-muted)]" aria-hidden />
        </button>
      </aside>
      <main className="content">
        <header className="bar flex-wrap lg:flex-nowrap">
          <div className="brand"><Mark />LifeOS</div>
          <h1 className="order-6 w-full pt-1 text-xl font-extrabold tracking-tight text-[var(--text-primary)] lg:order-none lg:w-auto lg:pt-0 lg:text-2xl">
            {tabs[tab].label}
          </h1>
          <span className="sync" role="status">
            <Cloud size={15} className="shrink-0" />
            {status}
          </span>
          <InstallAppButton />
          <button
            type="button"
            className="action"
            aria-label="Export backup"
            title="Export backup"
            data-testid="backup-export"
            onClick={download}
          >
            <Download size={16} />
            <span>Export</span>
          </button>
          <button
            type="button"
            className="action"
            aria-label="Sign out"
            title="Sign out"
            onClick={signOut}
          >
            <LogOut size={16} />
          </button>
        </header>

        <ReminderBanner
          accountKey={email}
          today={today}
          pendingTasks={pendingTasks}
          dueFollowUps={dueFollowUps}
          showDailyAction={tab !== 0}
          onDaily={() => openDay(today)}
          onJobs={() => navigate(3, true)}
        />

        <CleanupNotice
          plan={plan}
          change={change}
          open={() => navigate(5)}
          enabled={!conflict && !unsaved && tab !== 5 && !selection}
        />

        {tab === 0 ? (
          <Overview
            {...{ date, today, pick, plan, change, legacy, conflict, actions, aiConfig }}
            onAiConfigChange={setAiConfig}
            openJobs={due => navigate(3, due)}
          />
        ) : tab === 3 ? (
          <Jobs
            jobs={plan.jobs}
            today={today}
            save={jobs => change({ ...plan, jobs })}
            showDue={showDue}
            toggleDue={() => setDue(!showDue)}
          />
        ) : tab === 2 ? (
          <Goals plan={plan} legacy={legacy} open={openDay} />
        ) : tab === 4 ? (
          <AiWorkspace
            plan={plan}
            change={change}
            date={date}
            aiConfig={aiConfig}
            onAiConfigChange={setAiConfig}
            onAddTask={() => edit({ date })}
          />
        ) : tab === 5 ? (
          <Settings
            accountKey={email}
            email={email}
            authProvider={authProvider}
            date={date}
            legacy={legacy}
            signOut={signOut}
            plan={plan}
            change={change}
            download={download}
            commitRestore={commitRestore}
            conflict={conflict}
            unsaved={unsaved}
            close={() => navigate(0)}
            onOpenAi={() => navigate(4)}
          />
        ) : (
          <Weekly {...{ date, today, pick, plan, legacy, actions }} open={openDay} openJobs={() => navigate(3, true)} />
        )}

        {selection && (
          <TaskEditor
            selection={selection}
            plan={plan}
            close={() => edit(null)}
            save={(next, d) => {
              change(next);
              pick(d);
              edit(null);
            }}
          />
        )}
      </main>
    </div>
  );
}
