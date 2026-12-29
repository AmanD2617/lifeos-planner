'use client';

import {useEffect, useRef, useState} from 'react';
import {CalendarPlus, Download, Link2, Mail, RefreshCw, Unplug} from 'lucide-react';
import {channels, cutoff, stages, type Job, type Plan} from '@/lib/contract';
import {
  addEvent,
  calendarFile,
  consent,
  extractJob,
  loadCalendar,
  makeEvent,
  matches,
  mergeJob,
} from '@/lib/connections';
import {Button} from './ui/button';
import {Modal} from './ui/dialog';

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

export function Connections({plan, change, date}: {plan: Plan; change: (p: Plan) => void; date: string}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<Section>('gmail');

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

  const openModal = () => {
    setStart(`${date}T09:00`);
    setCaptureError('');
    setCalendarError('');
    setOpen(true);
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
    try {
      const content = await calendarFile(event);
      const url = URL.createObjectURL(new Blob([content], {type: 'text/calendar;charset=utf-8'}));
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'lifeos-event.ics';
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(url);
      }
      setCalendarStatus('Downloaded lifeos-event.ics for offline calendar import.');
    } catch {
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
      setCalendarStatus('Connected to your dedicated LifeOS calendar scope.');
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

  return <>
    <Button variant="outline" onClick={openModal}>
      <Link2 size={16}/>Connections
    </Button>
    {open && <Modal title="Connections" close={close}>
      <div className="space-y-4">
        <div role="tablist" aria-label="Connection tools" className="grid grid-cols-2 gap-1 rounded-xl bg-[#f0f4f1] p-1">
          <button
            type="button"
            role="tab"
            aria-selected={section === 'gmail'}
            onClick={() => setSection('gmail')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
              section === 'gmail' ? 'bg-white text-[#143b36] shadow-sm' : 'text-[#526d66] hover:text-[#143b36]'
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
              section === 'calendar' ? 'bg-white text-[#143b36] shadow-sm' : 'text-[#526d66] hover:text-[#143b36]'
            }`}
          >
            <CalendarPlus size={14}/>Calendar
          </button>
        </div>

        {section === 'gmail' && <div role="tabpanel" className="space-y-4">
          <p className="rounded-xl bg-[#f5f7f4] p-3 text-xs leading-relaxed text-[#47605a]">
            Selected message only: paste a confirmation email or output from the LifeOS Gmail add-on (
            <code className="font-mono text-[11px]">integrations/gmail</code>). Only Company, Role, Stage and valid ISO
            dates are extracted. Raw email text is discarded immediately and never treated as commands.
          </p>

          {!draft && <div className="space-y-3">
            <label className="block">
              Selected email text
              <textarea
                rows={4}
                className="field"
                placeholder={'Company: Example Labs\nRole: Software Engineer\nStage: Applied\nApplied: 2026-12-21'}
                value={raw}
                onChange={e => setRaw(e.target.value)}
              />
            </label>
            <div className="flex justify-end">
              <Button type="button" disabled={!raw.trim()} onClick={extractDraft}>
                Extract details
              </Button>
            </div>
          </div>}

          {draft && <form className="space-y-4" onSubmit={e => {
            e.preventDefault();
            saveDraft();
          }}>
            <p className="text-xs font-medium text-[#3c6158]">
              Raw email body was discarded. Review and edit extracted fields before saving.
            </p>

            {isStale && <div role="alert" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <p>Applications changed on another device while reviewing this draft. Refresh comparison before saving.</p>
              <Button type="button" size="small" variant="outline" onClick={refreshComparison}>
                <RefreshCw size={14}/>Refresh comparison
              </Button>
            </div>}

            <div className="grid gap-3">
              <label>
                Company
                <input
                  className="field"
                  required
                  maxLength={256}
                  value={draft.company}
                  onChange={e => updateDraft('company', e.target.value)}
                />
              </label>
              <label>
                Role
                <input
                  className="field"
                  required
                  maxLength={256}
                  value={draft.role}
                  onChange={e => updateDraft('role', e.target.value)}
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label>
                  Stage
                  <select className="field" value={draft.stage} onChange={e => updateDraft('stage', e.target.value)}>
                    {stages.map(stage => <option key={stage}>{stage}</option>)}
                  </select>
                </label>
                <label>
                  Channel
                  <select
                    className="field"
                    disabled={Boolean(activeMatch)}
                    value={activeMatch ? activeMatch.channel : draft.channel}
                    onChange={e => updateDraft('channel', e.target.value)}
                  >
                    {channels.map(channel => <option key={channel}>{channel}</option>)}
                  </select>
                </label>
                <label>
                  Applied
                  <input
                    type="date"
                    min={cutoff}
                    max="9999-12-31"
                    className="field"
                    value={draft.applied}
                    onChange={e => updateDraft('applied', e.target.value)}
                  />
                </label>
                <label>
                  Follow-up
                  <input
                    type="date"
                    min="1000-01-01"
                    max="9999-12-31"
                    className="field"
                    value={draft.next}
                    onChange={e => updateDraft('next', e.target.value)}
                  />
                </label>
              </div>
            </div>

            {duplicateList.length > 0 && <fieldset className="space-y-2 rounded-xl border border-[#d6e4dc] bg-[#f7faf8] p-3">
              <legend className="px-1 text-xs font-semibold text-[#184840]">
                Matching application{duplicateList.length === 1 ? '' : 's'} found ({duplicateList.length})
              </legend>
              {duplicateList.map((match, idx) => <label key={idx} className="flex items-start gap-2 text-xs font-normal text-[#21453e]">
                <input
                  type="radio"
                  name="lifeos-match-choice"
                  className="mt-0.5 accent-[#116156]"
                  checked={activeMatch === match}
                  onChange={() => setSelectedMatch(match)}
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <strong className="font-semibold">Update existing:</strong> {match.company} · {match.role} ({match.stage}
                  {match.channel ? `, ${match.channel}` : ''}). Existing notes and channel are preserved.
                </span>
              </label>)}
              <label className="flex items-start gap-2 text-xs font-normal text-[#21453e]">
                <input
                  type="radio"
                  name="lifeos-match-choice"
                  className="mt-0.5 accent-[#116156]"
                  checked={activeMatch === null}
                  onChange={() => setSelectedMatch(null)}
                />
                <span>
                  <strong className="font-semibold">Add as new</strong> separate application
                </span>
              </label>
            </fieldset>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={discardDraft}>
                Discard draft
              </Button>
              <Button type="submit" disabled={isStale || !draft.company.trim() || !draft.role.trim()}>
                {activeMatch ? 'Update application' : 'Add application'}
              </Button>
            </div>
          </form>}

          {captureError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-900">{captureError}</p>}
          {captureStatus && !captureError && <p role="status" className="rounded-xl bg-[#edf6f1] p-3 text-xs text-[#194a41]">{captureStatus}</p>}
        </div>}

        {section === 'calendar' && <div role="tabpanel" className="space-y-4">
          <div className="rounded-xl bg-[#f5f7f4] p-3 text-xs text-[#47605a]">
            Local timezone: <strong className="font-semibold text-[#183b36] [overflow-wrap:anywhere]">{timeZone}</strong>
          </div>

          {pendingTasks.length > 0 && <label className="block">
            Fill from unfinished task ({date})
            <select
              className="field"
              value=""
              onChange={e => {
                const picked = pendingTasks.find(task => task.id === e.target.value);
                if (!picked) return;
                setEventTitle(picked.title.slice(0, 256));
                const mins = Math.min(1440, Math.max(1, Math.round(picked.minutes || 30)));
                setDuration(String(mins));
                setCalendarError('');
              }}
            >
              <option value="">Choose a task to fill…</option>
              {pendingTasks.map(task => <option key={task.id} value={task.id}>
                {task.title} ({task.minutes}m)
              </option>)}
            </select>
          </label>}

          <div className="grid gap-3">
            <label>
              Event title
              <input
                className="field"
                required
                maxLength={256}
                placeholder="Interview prep or focus block"
                value={eventTitle}
                onChange={e => {
                  setEventTitle(e.target.value);
                  setCalendarError('');
                }}
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label>
                Start date &amp; time
                <input
                  type="datetime-local"
                  className="field"
                  value={start}
                  onChange={e => {
                    setStart(e.target.value);
                    setCalendarError('');
                  }}
                />
              </label>
              <label>
                Duration (minutes)
                <input
                  type="number"
                  min={1}
                  max={1440}
                  step={1}
                  className="field"
                  value={duration}
                  onChange={e => {
                    setDuration(e.target.value);
                    setCalendarError('');
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={downloadIcs}>
              <Download size={16}/>Download .ics file
            </Button>
          </div>

          <div className="space-y-3 rounded-xl border border-[#dce5df] p-3">
            <p className="text-xs leading-relaxed text-[#47605a]">
              Optional Google Calendar sync is separate from sign-in and requests only{' '}
              <code className="font-mono text-[11px]">calendar.app.created</code> (a dedicated LifeOS calendar — no
              access to your other calendars).
            </p>
            {!clientId && <p className="text-xs text-[#5d6f6a]">
              Live Google Calendar sync requires{' '}
              <code className="font-mono text-[11px]">NEXT_PUBLIC_GOOGLE_CALENDAR_CLIENT_ID</code>. You can download{' '}
              <code className="font-mono text-[11px]">.ics</code> files offline without any provider.
            </p>}
            {clientId && !token && <Button type="button" disabled={busy} onClick={connectGoogle}>
              <CalendarPlus size={16}/>{busy ? 'Connecting…' : 'Connect Google Calendar'}
            </Button>}
            {clientId && token && <div className="space-y-2">
              <p className="text-xs font-medium text-[#1b5046]">
                {calendarId ? 'Dedicated LifeOS calendar is connected.' : 'Connected. A dedicated LifeOS calendar will be created on your first event.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={busy} onClick={addToGoogleCalendar}>
                  <CalendarPlus size={16}/>{busy ? 'Adding…' : 'Add to LifeOS calendar'}
                </Button>
                <Button type="button" variant="outline" onClick={disconnectGoogle}>
                  <Unplug size={16}/>Disconnect
                </Button>
              </div>
            </div>}
          </div>

          {calendarError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-900">{calendarError}</p>}
          {calendarStatus && !calendarError && <p role="status" className="rounded-xl bg-[#edf6f1] p-3 text-xs text-[#194a41]">{calendarStatus}</p>}
        </div>}
      </div>
    </Modal>}
  </>;
}
