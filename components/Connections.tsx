'use client';

import {createContext, useContext, useEffect, useRef, useState} from 'react';
import {CalendarPlus, Check, Copy, Download, KeyRound, Link2, Mail, RefreshCw, Trash2, Unplug} from 'lucide-react';
import type {CaptureTokenStatus} from '@/lib/capture';
import {ApiError} from '@/lib/client';
import {channels, cutoff, stages, type Job, type Plan} from '@/lib/contract';
import {
  addEvent,
  calendarFile,
  captureTokenRequest,
  consent,
  extractJob,
  loadCalendar,
  makeEvent,
  matches,
  mergeJob,
} from '@/lib/connections';
import {Button} from './ui/button';
import {Modal} from './ui/dialog';

export const CaptureAuthContext = createContext<(() => Promise<string>) | null>(null);

type Section = 'gmail' | 'calendar';
type GoogleOAuthWindow = Window & {
  google?: {accounts?: {oauth2?: {revoke?: (token: string, done?: () => void) => void}}};
};

const clientId = process.env.NEXT_PUBLIC_GOOGLE_CALENDAR_CLIENT_ID ?? '';

function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local time';
  } catch {
    return 'Local time';
  }
}

function formatTokenDate(value: string | null): string {
  if (!value) return '';
  try {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return '';
  }
}

function captureTokenErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return 'Your session expired or cannot manage add-on tokens. Sign in again and retry.';
    }
    if (error.status === 429) {
      return error.retryAfterSec
        ? `Too many requests. Please wait ${error.retryAfterSec}s and try again.`
        : 'Too many requests. Please wait a moment and try again.';
    }
  }
  return fallback;
}

function CaptureTokenSection({getAccessToken}: {getAccessToken: () => Promise<string>}) {
  const [status, setStatus] = useState<CaptureTokenStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'rotate' | 'revoke' | null>(null);
  const [revealedToken, setRevealedToken] = useState('');
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const actionControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    captureTokenRequest(getAccessToken, controller.signal)
      .status()
      .then(result => {
        if (controller.signal.aborted) return;
        setStatus(result);
        setLoading(false);
      })
      .catch(err => {
        if (controller.signal.aborted) return;
        setError(captureTokenErrorMessage(err, 'Could not check add-on token status. Try again in a moment.'));
        setLoading(false);
      });
    return () => {
      controller.abort();
      actionControllerRef.current?.abort();
      actionControllerRef.current = null;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [getAccessToken]);

  const rotateToken = async () => {
    if (busy) return;
    actionControllerRef.current?.abort();
    const controller = new AbortController();
    actionControllerRef.current = controller;
    setBusy('rotate');
    setError('');
    setMessage('');
    setCopied(false);
    try {
      const created = await captureTokenRequest(getAccessToken, controller.signal).rotate();
      if (controller.signal.aborted) return;
      setStatus({configured: true, createdAt: created.createdAt});
      setRevealedToken(created.token);
      setMessage('Add-on token created. Copy it now before closing this window.');
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(captureTokenErrorMessage(err, 'Could not generate an add-on token. Check your connection and try again.'));
    } finally {
      if (actionControllerRef.current === controller) {
        actionControllerRef.current = null;
        setBusy(null);
      }
    }
  };

  const revokeToken = async () => {
    if (busy || !status?.configured) return;
    if (!window.confirm('Revoke your Gmail add-on token? Existing add-on copies will stop syncing until you paste a new token.')) {
      return;
    }
    actionControllerRef.current?.abort();
    const controller = new AbortController();
    actionControllerRef.current = controller;
    setBusy('revoke');
    setError('');
    setMessage('');
    setCopied(false);
    try {
      await captureTokenRequest(getAccessToken, controller.signal).revoke();
      if (controller.signal.aborted) return;
      setStatus({configured: false, createdAt: null});
      setRevealedToken('');
      setMessage('Add-on token revoked.');
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(captureTokenErrorMessage(err, 'Could not revoke the add-on token. Check your connection and try again.'));
    } finally {
      if (actionControllerRef.current === controller) {
        actionControllerRef.current = null;
        setBusy(null);
      }
    }
  };

  const copyToken = async () => {
    if (!revealedToken) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(revealedToken);
      setCopied(true);
      setError('');
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      setError('Could not copy automatically. Select the token field and copy it manually.');
    }
  };

  const configuredDate = formatTokenDate(status?.createdAt ?? null);

  return (
    <section
      aria-label="1-click Gmail add-on and auto-sync token"
      className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <KeyRound size={14} aria-hidden />
            1-click Gmail add-on &amp; auto-sync token
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {loading
              ? 'Checking token status…'
              : status?.configured
                ? configuredDate
                  ? `Active token configured · created ${configuredDate}`
                  : 'Active token configured'
                : 'No add-on token yet'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="small"
            disabled={loading || busy !== null}
            onClick={rotateToken}
          >
            <RefreshCw size={14} aria-hidden />
            {busy === 'rotate'
              ? 'Generating…'
              : status?.configured
                ? 'Rotate token'
                : 'Generate add-on token'}
          </Button>
          {status?.configured && (
            <Button
              type="button"
              size="small"
              variant="outline"
              disabled={loading || busy !== null}
              onClick={revokeToken}
            >
              <Trash2 size={14} aria-hidden />
              {busy === 'revoke' ? 'Revoking…' : 'Revoke token'}
            </Button>
          )}
        </div>
      </div>

      {revealedToken && (
        <div className="space-y-2 rounded-lg border border-[var(--accent-border)] bg-[var(--bg-surface)] p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              readOnly
              value={revealedToken}
              aria-label="Generated Gmail add-on token"
              onFocus={e => e.currentTarget.select()}
              className="field min-w-0 flex-1 font-mono text-xs"
            />
            <Button type="button" size="small" variant="outline" onClick={copyToken}>
              {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
              {copied ? 'Copied' : 'Copy token'}
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Shown once. Paste this token into the LifeOS Capture Gmail add-on Settings to enable 1-click saving and
            automatic sync.
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-2 text-xs text-[var(--danger-text)]">
          {error}
        </p>
      )}
      {message && !error && (
        <p role="status" className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-2.5 py-2 text-xs text-[var(--success-text)]">
          {message}
        </p>
      )}
    </section>
  );
}

type ConnectionsControllerProps = {
  plan: Plan;
  change: (p: Plan) => void;
  date: string;
  open: boolean;
  setOpen: (next: boolean) => void;
  section: Section;
  setSection: (next: Section) => void;
};

function useConnectionsController({plan, change, date, open, setOpen}: Omit<ConnectionsControllerProps, 'section' | 'setSection'>) {
  // Gmail capture state
  const [raw, setRaw] = useState('');
  const [draft, setDraft] = useState<Job | null>(null);
  const [baseJobs, setBaseJobs] = useState<Job[] | null>(null);
  const [selectedMatch, setSelectedMatch] = useState<Job | null>(null);
  const [captureStatus, setCaptureStatus] = useState('');
  const [captureError, setCaptureError] = useState('');

  // Calendar state (token & dedicated calendarId stay strictly in React memory)
  const [eventTitle, setEventTitle] = useState('');
  const [start, setStart] = useState(`${date}T09:00`);
  const [duration, setDuration] = useState('30');
  const [token, setToken] = useState('');
  const [calendarId, setCalendarId] = useState('');
  const [busy, setBusy] = useState(false);
  const [calendarStatus, setCalendarStatus] = useState('');
  const [calendarError, setCalendarError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    controllerRef.current?.abort();
  }, []);

  const prepareOpen = () => {
    setStart(`${date}T09:00`);
    setCaptureError('');
    setCalendarError('');
  };

  const close = () => {
    if (draft && !window.confirm('Discard your unsaved email draft?')) return;
    controllerRef.current?.abort();
    controllerRef.current = null;
    setBusy(false);
    setDraft(null);
    setBaseJobs(null);
    setSelectedMatch(null);
    setOpen(false);
  };

  // Derived Gmail capture state
  const isStale = Boolean(draft && baseJobs !== null && plan.jobs !== baseJobs);
  const duplicateList = draft && draft.company.trim() && draft.role.trim() ? matches(plan.jobs, draft) : [];
  const activeMatch = selectedMatch && duplicateList.includes(selectedMatch) ? selectedMatch : null;

  const extractDraft = () => {
    if (!raw.trim()) return;
    const extracted = extractJob(raw);
    const found = extracted.company.trim() && extracted.role.trim() ? matches(plan.jobs, extracted) : [];
    setDraft(extracted);
    setBaseJobs(plan.jobs);
    setSelectedMatch(found[0] ?? null);
    setRaw('');
    setCaptureError('');
    setCaptureStatus('Details extracted. Raw email text was discarded.');
  };

  const refreshComparison = () => {
    setBaseJobs(plan.jobs);
    setSelectedMatch(null);
    setCaptureError('');
    setCaptureStatus('Comparison refreshed against the latest applications.');
  };

  const discardDraft = () => {
    setDraft(null);
    setBaseJobs(null);
    setSelectedMatch(null);
    setCaptureError('');
    setCaptureStatus('Draft discarded.');
  };

  const saveDraft = () => {
    if (!draft) return;
    if (isStale) {
      setCaptureError('Applications changed on another device. Refresh comparison before saving.');
      return;
    }
    const company = draft.company.trim();
    const role = draft.role.trim();
    if (!company || !role || company.length > 256 || role.length > 256) {
      setCaptureError('Enter both a company and role before saving.');
      return;
    }
    if (draft.applied && draft.applied < cutoff) {
      setCaptureError(`Applied date must be on or after ${cutoff}.`);
      return;
    }
    const cleaned: Job = {...draft, company, role};
    if (activeMatch) {
      if (!plan.jobs.includes(activeMatch)) {
        setCaptureError('The matching application changed. Refresh comparison before saving.');
        return;
      }
      const updated = mergeJob(activeMatch, cleaned);
      change({...plan, jobs: plan.jobs.map(item => (item === activeMatch ? updated : item))});
      setCaptureStatus('Application updated. Existing channel and notes were preserved.');
    } else {
      change({...plan, jobs: [cleaned, ...plan.jobs]});
      setCaptureStatus('Application added from extracted fields.');
    }
    setDraft(null);
    setBaseJobs(null);
    setSelectedMatch(null);
    setCaptureError('');
  };

  const updateDraft = (key: keyof Job, value: string) => {
    setDraft(current => (current ? {...current, [key]: value} : current));
    setCaptureError('');
  };

  // Derived Calendar state
  const pendingTasks = plan.days[date]?.custom?.filter(task => !task.done) ?? [];
  const timeZone = open ? localTimeZone() : '';

  const buildEvent = () => {
    try {
      return makeEvent(eventTitle, start, Number(duration));
    } catch {
      setCalendarError('Enter a valid title (no control characters), local date/time, and whole minutes from 1 to 1440.');
      return null;
    }
  };

  const downloadIcs = async () => {
    setCalendarError('');
    const event = buildEvent();
    if (!event) return;
    let url = '';
    try {
      const content = await calendarFile(event);
      url = URL.createObjectURL(new Blob([content], {type: 'text/calendar;charset=utf-8'}));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'lifeos-event.ics';
      document.body.append(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCalendarStatus('Downloaded lifeos-event.ics for offline calendar import.');
    } catch {
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCalendarError('Could not generate the .ics file. Check the event details and try again.');
    }
  };

  const connectGoogle = async () => {
    if (!clientId || busy) return;
    setBusy(true);
    setCalendarError('');
    setCalendarStatus('');
    try {
      await loadCalendar();
      const accessToken = await consent(clientId);
      setToken(accessToken);
      setCalendarStatus('Connected to your dedicated LifeOS calendar.');
    } catch {
      setCalendarError('Google Calendar access was unavailable. You can still download an .ics file offline.');
    } finally {
      setBusy(false);
    }
  };

  const disconnectGoogle = () => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    if (token) {
      try {
        (window as GoogleOAuthWindow).google?.accounts?.oauth2?.revoke?.(token, () => {});
      } catch {
        // Clear local state even if SDK revoke is unavailable.
      }
    }
    setToken('');
    setCalendarId('');
    setBusy(false);
    setCalendarError('');
    setCalendarStatus('Disconnected from Google Calendar.');
  };

  const addToGoogleCalendar = async () => {
    if (!token || busy) return;
    setCalendarError('');
    setCalendarStatus('');
    const event = buildEvent();
    if (!event) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    try {
      const message = await addEvent(token, event, calendarId, setCalendarId, controller.signal);
      if (!controller.signal.aborted) setCalendarStatus(message);
    } catch {
      if (!controller.signal.aborted) {
        setCalendarError('Could not add the event to Google Calendar. Try downloading the .ics file instead.');
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setBusy(false);
      }
    }
  };

  return {
    raw,
    setRaw,
    draft,
    isStale,
    duplicateList,
    activeMatch,
    setSelectedMatch,
    captureStatus,
    captureError,
    eventTitle,
    setEventTitle,
    start,
    setStart,
    duration,
    setDuration,
    token,
    calendarId,
    busy,
    calendarStatus,
    calendarError,
    setCalendarError,
    pendingTasks,
    timeZone,
    prepareOpen,
    close,
    extractDraft,
    refreshComparison,
    discardDraft,
    saveDraft,
    updateDraft,
    downloadIcs,
    connectGoogle,
    disconnectGoogle,
    addToGoogleCalendar,
  };
}

function ConnectionsModal({
  date,
  section,
  setSection,
  ctrl,
}: {
  date: string;
  section: Section;
  setSection: (next: Section) => void;
  ctrl: ReturnType<typeof useConnectionsController>;
}) {
  const getAccessToken = useContext(CaptureAuthContext);
  return (
    <Modal title="Connections" close={ctrl.close}>
      <div className="space-y-4 text-[var(--text-primary)]">
        <div
          role="tablist"
          aria-label="Connection tools"
          className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'gmail'}
            onClick={() => setSection('gmail')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
              section === 'gmail'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Mail size={14}/>Gmail capture
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'calendar'}
            onClick={() => setSection('calendar')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
              section === 'calendar'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <CalendarPlus size={14}/>Calendar
          </button>
        </div>

        {section === 'gmail' && <div role="tabpanel" className="space-y-4">
          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            <p>
              Paste a single confirmation email or copy from the Gmail add-on to extract Company, Role, Stage, and
              dates. Raw email text is discarded immediately — no inbox-wide access.
            </p>
            <details className="pt-1">
              <summary className="cursor-pointer font-semibold text-[var(--accent)] select-none">
                Self-hosting / admin setup
              </summary>
              <p className="mt-1.5 text-[var(--text-secondary)]">
                Deploy the Apps Script bundle in{' '}
                <code className="rounded bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                  integrations/gmail
                </code>{' '}
                and paste your personal Capture Token into the add-on settings for 1-click{' '}
                <strong className="font-semibold text-[var(--text-primary)]">Add to LifeOS</strong> and optional
                15-minute auto-sync (uses Google&apos;s <code className="font-mono text-[11px]">gmail.modify</code> and{' '}
                <code className="font-mono text-[11px]">script.scriptapp</code> scopes inside your own Google account;
                LifeOS never holds Gmail OAuth tokens or raw email bodies).
              </p>
            </details>
          </div>

          {getAccessToken && <CaptureTokenSection getAccessToken={getAccessToken} />}

          {!ctrl.draft && <div className="space-y-3">
            <label className="block text-[var(--text-primary)]">
              Selected email text
              <textarea
                rows={4}
                className="field"
                placeholder={'Company: Example Labs\nRole: Software Engineer\nStage: Applied\nApplied: 2026-12-21'}
                value={ctrl.raw}
                onChange={e => ctrl.setRaw(e.target.value)}
              />
            </label>
            <div className="flex justify-end">
              <Button type="button" disabled={!ctrl.raw.trim()} onClick={ctrl.extractDraft}>
                Extract details
              </Button>
            </div>
          </div>}

          {ctrl.draft && <form className="space-y-4" onSubmit={e => {
            e.preventDefault();
            ctrl.saveDraft();
          }}>
            <p className="text-xs font-medium text-[var(--success-text)]">
              Raw email body was discarded. Review and edit extracted fields before saving.
            </p>

            {ctrl.isStale && <div role="alert" className="space-y-2 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">
              <p>Applications changed on another device while reviewing this draft. Refresh comparison before saving.</p>
              <Button type="button" size="small" variant="outline" onClick={ctrl.refreshComparison}>
                <RefreshCw size={14}/>Refresh comparison
              </Button>
            </div>}

            <div className="grid gap-3">
              <label className="text-[var(--text-primary)]">
                Company
                <input
                  className="field"
                  required
                  maxLength={256}
                  value={ctrl.draft.company}
                  onChange={e => ctrl.updateDraft('company', e.target.value)}
                />
              </label>
              <label className="text-[var(--text-primary)]">
                Role
                <input
                  className="field"
                  required
                  maxLength={256}
                  value={ctrl.draft.role}
                  onChange={e => ctrl.updateDraft('role', e.target.value)}
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-[var(--text-primary)]">
                  Stage
                  <select className="field" value={ctrl.draft.stage} onChange={e => ctrl.updateDraft('stage', e.target.value)}>
                    {stages.map(stage => <option key={stage}>{stage}</option>)}
                  </select>
                </label>
                <label className="text-[var(--text-primary)]">
                  Channel
                  <select
                    className="field"
                    disabled={Boolean(ctrl.activeMatch)}
                    value={ctrl.activeMatch ? ctrl.activeMatch.channel : ctrl.draft.channel}
                    onChange={e => ctrl.updateDraft('channel', e.target.value)}
                  >
                    {channels.map(channel => <option key={channel}>{channel}</option>)}
                  </select>
                </label>
                <label className="text-[var(--text-primary)]">
                  Applied
                  <input
                    type="date"
                    min={cutoff}
                    max="9999-12-31"
                    className="field tabular-nums"
                    value={ctrl.draft.applied}
                    onChange={e => ctrl.updateDraft('applied', e.target.value)}
                  />
                </label>
                <label className="text-[var(--text-primary)]">
                  Follow-up
                  <input
                    type="date"
                    min="1000-01-01"
                    max="9999-12-31"
                    className="field tabular-nums"
                    value={ctrl.draft.next}
                    onChange={e => ctrl.updateDraft('next', e.target.value)}
                  />
                </label>
              </div>
            </div>

            {ctrl.duplicateList.length > 0 && <fieldset className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3">
              <legend className="px-1 text-xs font-semibold text-[var(--text-primary)]">
                Matching application{ctrl.duplicateList.length === 1 ? '' : 's'} found ({ctrl.duplicateList.length})
              </legend>
              {ctrl.duplicateList.map((match, idx) => <label key={idx} className="flex items-start gap-2 text-xs font-normal text-[var(--text-secondary)]">
                <input
                  type="radio"
                  name="lifeos-match-choice"
                  className="mt-0.5 accent-[var(--accent)]"
                  checked={ctrl.activeMatch === match}
                  onChange={() => ctrl.setSelectedMatch(match)}
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <strong className="font-semibold text-[var(--text-primary)]">Update existing:</strong> {match.company} · {match.role} ({match.stage}
                  {match.channel ? `, ${match.channel}` : ''}). Existing notes and channel are preserved.
                </span>
              </label>)}
              <label className="flex items-start gap-2 text-xs font-normal text-[var(--text-secondary)]">
                <input
                  type="radio"
                  name="lifeos-match-choice"
                  className="mt-0.5 accent-[var(--accent)]"
                  checked={ctrl.activeMatch === null}
                  onChange={() => ctrl.setSelectedMatch(null)}
                />
                <span>
                  <strong className="font-semibold text-[var(--text-primary)]">Add as new</strong> separate application
                </span>
              </label>
            </fieldset>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={ctrl.discardDraft}>
                Discard draft
              </Button>
              <Button type="submit" disabled={ctrl.isStale || !ctrl.draft.company.trim() || !ctrl.draft.role.trim()}>
                {ctrl.activeMatch ? 'Update application' : 'Add application'}
              </Button>
            </div>
          </form>}

          {ctrl.captureError && <p role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]">{ctrl.captureError}</p>}
          {ctrl.captureStatus && !ctrl.captureError && <p role="status" className="rounded-xl border border-[var(--success-border)] bg-[var(--success-bg)] p-3 text-xs text-[var(--success-text)]">{ctrl.captureStatus}</p>}
        </div>}

        {section === 'calendar' && <div role="tabpanel" className="space-y-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs text-[var(--text-secondary)]">
            Local timezone: <strong className="font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">{ctrl.timeZone}</strong>
          </div>

          {ctrl.pendingTasks.length > 0 && <label className="block text-[var(--text-primary)]">
            Fill from unfinished task ({date})
            <select
              className="field"
              value=""
              onChange={e => {
                const picked = ctrl.pendingTasks.find(task => task.id === e.target.value);
                if (!picked) return;
                ctrl.setEventTitle(picked.title.slice(0, 256));
                const mins = Math.min(1440, Math.max(1, Math.round(picked.minutes || 30)));
                ctrl.setDuration(String(mins));
                ctrl.setCalendarError('');
              }}
            >
              <option value="">Choose a task to fill…</option>
              {ctrl.pendingTasks.map(task => <option key={task.id} value={task.id}>
                {task.title} ({task.minutes}m)
              </option>)}
            </select>
          </label>}

          <div className="grid gap-3">
            <label className="text-[var(--text-primary)]">
              Event title
              <input
                className="field"
                required
                maxLength={256}
                placeholder="Interview prep or focus block"
                value={ctrl.eventTitle}
                onChange={e => {
                  ctrl.setEventTitle(e.target.value);
                  ctrl.setCalendarError('');
                }}
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-[var(--text-primary)]">
                Start date &amp; time
                <input
                  type="datetime-local"
                  className="field tabular-nums"
                  value={ctrl.start}
                  onChange={e => {
                    ctrl.setStart(e.target.value);
                    ctrl.setCalendarError('');
                  }}
                />
              </label>
              <label className="text-[var(--text-primary)]">
                Duration (minutes)
                <input
                  type="number"
                  min={1}
                  max={1440}
                  step={1}
                  className="field tabular-nums"
                  value={ctrl.duration}
                  onChange={e => {
                    ctrl.setDuration(e.target.value);
                    ctrl.setCalendarError('');
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={ctrl.downloadIcs}>
              <Download size={16}/>Download .ics file
            </Button>
          </div>

          <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3.5">
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Opt into a dedicated LifeOS Google Calendar without sharing your other calendars. Sign-in stays completely
              separate from calendar access.
            </p>
            {!clientId && <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Direct Google Calendar sync is not enabled on this deployment yet — you can still download{' '}
              <code className="font-mono text-[11px] text-[var(--text-primary)]">.ics</code> files offline for Google,
              Apple, or Outlook Calendar.
            </p>}
            {clientId && !ctrl.token && <Button type="button" disabled={ctrl.busy} onClick={ctrl.connectGoogle}>
              <CalendarPlus size={16}/>{ctrl.busy ? 'Connecting…' : 'Connect Google Calendar'}
            </Button>}
            {clientId && ctrl.token && <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--success-text)]">
                {ctrl.calendarId
                  ? 'Dedicated LifeOS calendar is connected.'
                  : 'Connected. A dedicated LifeOS calendar will be created on your first event.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={ctrl.busy} onClick={ctrl.addToGoogleCalendar}>
                  <CalendarPlus size={16}/>{ctrl.busy ? 'Adding…' : 'Add to LifeOS calendar'}
                </Button>
                <Button type="button" variant="outline" onClick={ctrl.disconnectGoogle}>
                  <Unplug size={16}/>Disconnect
                </Button>
              </div>
            </div>}
            <details className="pt-1 text-xs">
              <summary className="cursor-pointer font-semibold text-[var(--accent)] select-none">
                Self-hosting / admin setup
              </summary>
              <p className="mt-1.5 leading-relaxed text-[var(--text-secondary)]">
                Set{' '}
                <code className="rounded bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                  NEXT_PUBLIC_GOOGLE_CALENDAR_CLIENT_ID
                </code>{' '}
                with an OAuth client configured for the narrow{' '}
                <code className="rounded bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                  calendar.app.created
                </code>{' '}
                scope to enable direct Google Calendar writes.
              </p>
            </details>
          </div>

          {ctrl.calendarError && <p role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]">{ctrl.calendarError}</p>}
          {ctrl.calendarStatus && !ctrl.calendarError && <p role="status" className="rounded-xl border border-[var(--success-border)] bg-[var(--success-bg)] p-3 text-xs text-[var(--success-text)]">{ctrl.calendarStatus}</p>}
        </div>}
      </div>
    </Modal>
  );
}

export function Connections({plan, change, date}: {plan: Plan; change: (p: Plan) => void; date: string}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<Section>('gmail');
  const ctrl = useConnectionsController({plan, change, date, open, setOpen});

  const openModal = () => {
    ctrl.prepareOpen();
    setOpen(true);
  };

  return <>
    <Button variant="outline" onClick={openModal}>
      <Link2 size={16}/>Connections
    </Button>
    {open && <ConnectionsModal date={date} section={section} setSection={setSection} ctrl={ctrl} />}
  </>;
}

export function IntegrationCards({plan, change, date}: {plan: Plan; change: (p: Plan) => void; date: string}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<Section>('gmail');
  const ctrl = useConnectionsController({plan, change, date, open, setOpen});

  const openSection = (target: Section) => {
    ctrl.prepareOpen();
    setSection(target);
    setOpen(true);
  };

  const calendarBadge = ctrl.token
    ? {
        label: 'Connected',
        className: 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]',
      }
    : clientId
      ? {
          label: 'Opt-in',
          className: 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]',
        }
      : {
          label: 'Offline .ics ready',
          className: 'border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--text-secondary)]',
        };

  return <>
    <div className="grid gap-4 md:grid-cols-2">
      <article className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]">
              <Mail size={19} aria-hidden />
            </span>
            <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--success-text)]">
              Ready
            </span>
          </div>
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)]">Gmail job capture</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
              Paste a single confirmation email or copy from the Gmail add-on to extract Company, Role, Stage, and
              dates. Raw email text is discarded immediately — no inbox-wide access.
            </p>
          </div>
        </div>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => openSection('gmail')}>
              <Mail size={16}/>Capture from email
            </Button>
          </div>
          <details className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2 text-xs">
            <summary className="cursor-pointer font-semibold text-[var(--accent)] select-none">
              Self-hosting / admin setup
            </summary>
            <p className="mt-1.5 leading-relaxed text-[var(--text-secondary)]">
              Deploy the optional single-message Gmail add-on from{' '}
              <code className="rounded bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                integrations/gmail
              </code>{' '}
              to copy structured fields directly from an open confirmation email.
            </p>
          </details>
        </div>
      </article>

      <article className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]">
              <CalendarPlus size={19} aria-hidden />
            </span>
            <span className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${calendarBadge.className}`}>
              {calendarBadge.label}
            </span>
          </div>
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)]">Google Calendar</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
              Export any focus block as a universal <code className="font-mono text-xs text-[var(--text-primary)]">.ics</code>{' '}
              calendar file for Google, Apple, or Outlook — or opt into a dedicated LifeOS Google Calendar without
              sharing your other calendars.
            </p>
            {!clientId && (
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
                Direct Google Calendar sync is not enabled on this deployment yet — you can still download{' '}
                <code className="font-mono text-[11px]">.ics</code> files offline for Google, Apple, or Outlook Calendar.
              </p>
            )}
          </div>
        </div>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => openSection('calendar')}>
              <CalendarPlus size={16}/>Schedule focus block
            </Button>
            {clientId && !ctrl.token && (
              <Button type="button" variant="outline" disabled={ctrl.busy} onClick={ctrl.connectGoogle}>
                {ctrl.busy ? 'Connecting…' : 'Connect Google Calendar'}
              </Button>
            )}
            {clientId && ctrl.token && (
              <Button type="button" variant="outline" onClick={ctrl.disconnectGoogle}>
                <Unplug size={16}/>Disconnect
              </Button>
            )}
          </div>
          {ctrl.calendarError && !open && (
            <p role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2.5 text-xs text-[var(--danger-text)]">
              {ctrl.calendarError}
            </p>
          )}
          {ctrl.calendarStatus && !ctrl.calendarError && !open && (
            <p role="status" className="rounded-xl border border-[var(--success-border)] bg-[var(--success-bg)] p-2.5 text-xs text-[var(--success-text)]">
              {ctrl.calendarStatus}
            </p>
          )}
          <details className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2 text-xs">
            <summary className="cursor-pointer font-semibold text-[var(--accent)] select-none">
              Self-hosting / admin setup
            </summary>
            <p className="mt-1.5 leading-relaxed text-[var(--text-secondary)]">
              Configure{' '}
              <code className="rounded bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                NEXT_PUBLIC_GOOGLE_CALENDAR_CLIENT_ID
              </code>{' '}
              with OAuth scope{' '}
              <code className="rounded bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                calendar.app.created
              </code>{' '}
              to enable direct writes to a dedicated LifeOS calendar.
            </p>
          </details>
        </div>
      </article>
    </div>
    {open && <ConnectionsModal date={date} section={section} setSection={setSection} ctrl={ctrl} />}
  </>;
}
