'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Bell, X } from 'lucide-react';
import { Button } from './ui/button';

export type ReminderPrefs = {
  enabled: boolean;
  time: string;
  followUps: boolean;
  notifications: boolean;
};

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  enabled: false,
  time: '09:00',
  followUps: true,
  notifications: false,
};

export const REMINDER_STORAGE_KEY = 'lifeos-reminders';
export const REMINDER_DISMISSED_KEY = 'lifeos-reminder-dismissed';
const REMINDER_NOTIFIED_KEY = 'lifeos-reminder-notified';
const REMINDER_EVENT = 'lifeos-reminders-change';
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function reminderKey(base: string, accountKey?: string): string {
  const scope = accountKey?.trim().toLowerCase();
  return scope ? `${base}:${scope}` : base;
}

export function parseReminderPrefs(raw: string | null): ReminderPrefs {
  if (!raw) return { ...DEFAULT_REMINDER_PREFS };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_REMINDER_PREFS };
    const record = parsed as Record<string, unknown>;
    return {
      enabled: typeof record.enabled === 'boolean' ? record.enabled : DEFAULT_REMINDER_PREFS.enabled,
      time: typeof record.time === 'string' && TIME_RE.test(record.time) ? record.time : DEFAULT_REMINDER_PREFS.time,
      followUps: typeof record.followUps === 'boolean' ? record.followUps : DEFAULT_REMINDER_PREFS.followUps,
      notifications: typeof record.notifications === 'boolean' ? record.notifications : DEFAULT_REMINDER_PREFS.notifications,
    };
  } catch {
    return { ...DEFAULT_REMINDER_PREFS };
  }
}

export function reminderMinutes(time: string): number {
  const match = TIME_RE.exec(time);
  if (!match) return 9 * 60;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isReminderDue(
  prefs: ReminderPrefs,
  now: Date,
  dismissedDate: string | null,
  today: string,
  pendingTasks: number,
  dueFollowUps: number,
): boolean {
  if (!prefs.enabled) return false;
  if (dismissedDate === today) return false;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (nowMinutes < reminderMinutes(prefs.time)) return false;
  const hasTasks = pendingTasks > 0;
  const hasFollowUps = prefs.followUps && dueFollowUps > 0;
  return hasTasks || hasFollowUps;
}

function subscribeStorage(callback: () => void) {
  if (typeof window === 'undefined') return () => {};
  const handle = () => callback();
  window.addEventListener('storage', handle);
  window.addEventListener(REMINDER_EVENT, handle);
  return () => {
    window.removeEventListener('storage', handle);
    window.removeEventListener(REMINDER_EVENT, handle);
  };
}

function readStorage(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
    window.dispatchEvent(new Event(REMINDER_EVENT));
  } catch {
    // Ignore storage quota / privacy mode failures cleanly
  }
}

function useReminderPrefs(accountKey?: string) {
  const storageKey = reminderKey(REMINDER_STORAGE_KEY, accountKey);
  const raw = useSyncExternalStore(
    subscribeStorage,
    () => readStorage(storageKey),
    () => null,
  );
  const prefs = parseReminderPrefs(raw);
  const update = (next: ReminderPrefs) => {
    writeStorage(storageKey, JSON.stringify(next));
  };
  return { prefs, update };
}

export function Reminders({ accountKey }: { accountKey?: string } = {}) {
  const { prefs, update } = useReminderPrefs(accountKey);
  const [notice, setNotice] = useState('');
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const permission = supported ? Notification.permission : 'unsupported';

  async function toggleNotifications(checked: boolean) {
    setNotice('');
    if (!checked) {
      update({ ...prefs, notifications: false });
      return;
    }
    if (!supported) {
      setNotice('Browser notifications are not supported on this device.');
      update({ ...prefs, notifications: false });
      return;
    }
    if (Notification.permission === 'granted') {
      update({ ...prefs, notifications: true });
      return;
    }
    if (Notification.permission === 'denied') {
      setNotice('Notifications are blocked in your browser site settings.');
      update({ ...prefs, notifications: false });
      return;
    }
    try {
      const result = await Notification.requestPermission();
      if (result === 'granted') {
        update({ ...prefs, notifications: true });
      } else {
        setNotice('Notification permission was not granted.');
        update({ ...prefs, notifications: false });
      }
    } catch {
      setNotice('Could not request notification permission in this browser.');
      update({ ...prefs, notifications: false });
    }
  }

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-bold text-[var(--text-primary)]">Daily reminders</h3>
        <p className="sub mt-0.5">
          Gentle check-in nudges when you have unfinished tasks or due follow-ups. Preferences stay on this device only.
        </p>
      </div>
      <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3.5">
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-sm font-medium text-[var(--text-primary)]">Enable daily reminder</span>
          <input
            type="checkbox"
            className="size-4 cursor-pointer accent-[var(--accent)]"
            checked={prefs.enabled}
            onChange={e => update({ ...prefs, enabled: e.target.checked })}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="reminder-time" className="text-xs font-semibold text-[var(--text-secondary)]">
            Remind after
          </label>
          <input
            id="reminder-time"
            type="time"
            className="field min-h-9! w-auto! px-2.5! py-1.5! tabular-nums"
            disabled={!prefs.enabled}
            value={prefs.time}
            onChange={e => {
              if (TIME_RE.test(e.target.value)) update({ ...prefs, time: e.target.value });
            }}
          />
        </div>
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Include due job follow-ups</span>
          <input
            type="checkbox"
            className="size-4 cursor-pointer accent-[var(--accent)]"
            disabled={!prefs.enabled}
            checked={prefs.followUps}
            onChange={e => update({ ...prefs, followUps: e.target.checked })}
          />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Browser notifications
            {permission === 'denied' && <span className="text-[var(--danger-text)]"> (blocked)</span>}
            {permission === 'unsupported' && <span className="text-[var(--text-muted)]"> (unavailable)</span>}
          </span>
          <input
            type="checkbox"
            className="size-4 cursor-pointer accent-[var(--accent)]"
            disabled={!prefs.enabled || !supported}
            checked={prefs.notifications && permission === 'granted'}
            onChange={e => void toggleNotifications(e.target.checked)}
          />
        </label>
        {notice && <p className="text-xs text-[var(--warning-text)]" role="status">{notice}</p>}
      </div>
    </section>
  );
}

export function ReminderBanner({
  accountKey,
  today,
  pendingTasks,
  dueFollowUps,
  showDailyAction,
  onDaily,
  onJobs,
}: {
  accountKey?: string;
  today: string;
  pendingTasks: number;
  dueFollowUps: number;
  showDailyAction: boolean;
  onDaily: () => void;
  onJobs: () => void;
}) {
  const dismissedKey = reminderKey(REMINDER_DISMISSED_KEY, accountKey);
  const notifiedKey = reminderKey(REMINDER_NOTIFIED_KEY, accountKey);
  const { prefs } = useReminderPrefs(accountKey);
  const dismissedDate = useSyncExternalStore(
    subscribeStorage,
    () => readStorage(dismissedKey),
    () => null,
  );
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const due = isReminderDue(prefs, now, dismissedDate, today, pendingTasks, dueFollowUps);
  const parts: string[] = [];
  if (pendingTasks > 0) parts.push(`${pendingTasks} ${pendingTasks === 1 ? 'task' : 'tasks'} left today`);
  if (prefs.followUps && dueFollowUps > 0) {
    parts.push(`${dueFollowUps} ${dueFollowUps === 1 ? 'follow-up' : 'follow-ups'} due`);
  }
  const summary = parts.join(' · ');

  useEffect(() => {
    if (!due || !prefs.notifications || typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    if (readStorage(notifiedKey) === today) return;
    writeStorage(notifiedKey, today);
    try {
      new Notification('LifeOS daily check-in', { body: summary });
    } catch {
      // Some mobile environments require ServiceWorker notifications
    }
  }, [due, prefs.notifications, today, summary, notifiedKey]);

  if (!due) return null;

  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-sm text-[var(--warning-text)]"
    >
      <Bell size={16} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 font-medium">Daily check-in: {summary}</span>
      <div className="flex flex-wrap items-center gap-2">
        {showDailyAction && pendingTasks > 0 && (
          <Button size="small" variant="outline" onClick={onDaily}>
            Daily plan
          </Button>
        )}
        {prefs.followUps && dueFollowUps > 0 && (
          <Button size="small" variant="outline" onClick={onJobs}>
            Follow-ups
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="size-8 text-[var(--warning-text)]"
          aria-label="Dismiss reminder for today"
          onClick={() => writeStorage(dismissedKey, today)}
        >
          <X size={15} />
        </Button>
      </div>
    </div>
  );
}
