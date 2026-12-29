'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { KeyRound, ListOrdered, Plus, ShieldCheck, Sparkles, Undo2 } from 'lucide-react';
import type { PersonalTask, Plan } from '@/lib/contract';
import { focusPreview, providers, rankSelected, reorder, type Provider } from '@/lib/focus';
import { Modal } from './ui/dialog';
import { Button } from './ui/button';

export type AiSessionConfig = { provider: Provider; model: string; secret: string };

type Props = {
  plan: Plan;
  change: (p: Plan) => void;
  date: string;
  aiConfig?: AiSessionConfig;
  onAiConfigChange?: (next: AiSessionConfig) => void;
};

export type AiWorkspaceProps = {
  plan: Plan;
  change: (p: Plan) => void;
  date: string;
  aiConfig: AiSessionConfig;
  onAiConfigChange: (next: AiSessionConfig) => void;
  onAddTask: () => void;
};

const providerList = Object.keys(providers) as Provider[];

function isProvider(value: string): value is Provider {
  return Object.hasOwn(providers, value);
}

function parseMinutes(raw: string): { valid: boolean; value: number } {
  if (!raw.trim()) return { valid: false, value: NaN };
  const value = Number(raw);
  return { valid: Number.isInteger(value) && value >= 0 && value <= 1440, value };
}

export function Focus({ plan, change, date, aiConfig, onAiConfigChange }: Props) {
  const [base, open] = useState<Plan>();
  const [undo, remember] = useState<{ after: Plan; previous: PersonalTask[]; day: string }>();

  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" onClick={() => open(plan)}>
        <ListOrdered size={17} /> Plan my day
      </Button>
      {undo && undo.after === plan && undo.day === date && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            const result = reorder(plan, undo.after, date, undo.previous);
            if (result) change(result);
            remember(undefined);
          }}
        >
          <Undo2 size={16} /> Undo order
        </Button>
      )}
      {base && (
        <Planner
          key={date}
          base={base}
          date={date}
          stale={plan !== base}
          aiConfig={aiConfig}
          onAiConfigChange={onAiConfigChange}
          close={() => open(undefined)}
          apply={order => {
            const result = reorder(plan, base, date, order);
            if (!result) return;
            remember({ day: date, after: result, previous: base.days[date]?.custom ?? [] });
            change(result);
            open(undefined);
          }}
        />
      )}
    </div>
  );
}

type PreviewProps = {
  base: Plan;
  date: string;
  stale: boolean;
  aiConfig?: AiSessionConfig;
  onAiConfigChange?: (next: AiSessionConfig) => void;
  close: () => void;
  apply: (tasks: PersonalTask[]) => void;
};

function Planner({ base, date, stale, aiConfig, onAiConfigChange, close, apply }: PreviewProps) {
  const tasks = base.days[date]?.custom ?? [];
  const hasUnfinished = tasks.some(t => !t.done);
  const flexible = tasks.filter(t => !t.done && !t.pinned);
  const [minutes, setMinutes] = useState('60');
  const [localConfig, setLocalConfig] = useState<AiSessionConfig>(
    () => aiConfig ?? { provider: 'OpenAI', model: '', secret: '' },
  );
  const shared = aiConfig !== undefined && onAiConfigChange !== undefined;
  const config = aiConfig && onAiConfigChange ? aiConfig : localConfig;
  const [goal, setGoal] = useState('');
  const [ids, select] = useState<string[]>([]);
  const [ranking, setRanking] = useState<string[] | null>();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const keyInputId = useId();

  useEffect(() => () => request.current?.abort(), [stale]);

  function updateConfig(next: AiSessionConfig) {
    setRanking(undefined);
    if (onAiConfigChange) onAiConfigChange(next);
    else setLocalConfig(next);
  }

  const selected = flexible.filter(t => ids.includes(t.id));
  const parsed = parseMinutes(minutes);
  const preview = focusPreview(tasks, parsed.value, date, ranking ?? []);
  const changed = preview.order.some((t, i) => t !== tasks[i]);

  async function suggest() {
    if (stale || busy) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    const result = await rankSelected({
      provider: config.provider,
      model: config.model,
      key: config.secret,
      goal,
      selected,
      signal: controller.signal,
    });
    if (!controller.signal.aborted) {
      setRanking(result);
    }
    if (request.current === controller) {
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <Modal title="Plan my day" close={close}>
      {stale ? (
        <p
          role="alert"
          className="rounded-xl border border-[#e7cfc8] bg-[#fdf4f1] px-4 py-3 text-sm text-[#8a3225]"
        >
          Your plan changed. Close and reopen this preview to use the latest tasks.
        </p>
      ) : (
        <div className="grid gap-4 text-sm text-[#14332f]">
          {!hasUnfinished ? (
            <p className="rounded-xl border border-[#ebe8df] bg-[#f8f6f0] px-4 py-3 text-[#546661]">
              Add a personal task for <span className="tabular-nums">{date}</span> to start planning.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex-1 min-w-36 text-[#14332f]">
                  Available minutes
                  <input
                    type="number"
                    className="field tabular-nums"
                    min={0}
                    max={1440}
                    step={1}
                    value={minutes}
                    onChange={e => setMinutes(e.target.value)}
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[20, 60, 90].map(n => (
                    <Button
                      key={n}
                      type="button"
                      size="small"
                      variant={minutes === String(n) ? 'default' : 'outline'}
                      className="tabular-nums"
                      onClick={() => setMinutes(String(n))}
                    >
                      {n}m
                    </Button>
                  ))}
                </div>
              </div>
              <p className="text-[#546661]">
                Personal tasks · <span className="tabular-nums">{date}</span>. Local order favors due dates, priority
                and short tasks. Pins reserve time and stay in place.
              </p>
            </>
          )}

          <details className="rounded-2xl border border-[#ebe8df] bg-[#f8f6f0] px-4 py-3">
            <summary className="cursor-pointer font-semibold text-[#115c52] select-none">
              Optional AI ranking
            </summary>
            <fieldset disabled={busy} className="mt-3 grid gap-3 min-w-0">
              {flexible.length < 2 ? (
                <p className="rounded-xl border border-[#e5e1d6] bg-white px-3.5 py-2.5 text-xs leading-relaxed text-[#546661]">
                  Add at least two unfinished, unpinned personal tasks on this date to rank them with AI.
                </p>
              ) : (
                <>
                  <label className="text-[#14332f]">
                    Goal
                    <input
                      className="field"
                      placeholder="e.g. 90 minutes, backend interview tomorrow"
                      maxLength={400}
                      value={goal}
                      onChange={e => {
                        setRanking(undefined);
                        setGoal(e.target.value);
                      }}
                    />
                  </label>
                  <p className="text-xs text-[#546661]">
                    Choose at least two tasks. Only their relative order can change with AI.
                  </p>
                  <div className="grid gap-1.5">
                    {flexible.map(t => (
                      <label
                        key={t.id}
                        className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#ebe8df] bg-white px-3 py-2 font-normal text-[#14332f] [overflow-wrap:anywhere]"
                      >
                        <input
                          type="checkbox"
                          className="size-4 shrink-0 accent-[#115c52]"
                          checked={ids.includes(t.id)}
                          onChange={e => {
                            setRanking(undefined);
                            select(e.target.checked ? [...ids, t.id] : ids.filter(id => id !== t.id));
                          }}
                        />
                        <span className="min-w-0 flex-1 font-medium">{t.title}</span>
                        <span className="shrink-0 text-xs text-[#546661] tabular-nums">{t.minutes}m</span>
                      </label>
                    ))}
                  </div>
                </>
              )}

              <label className="text-[#14332f]">
                Provider
                <select
                  className="field"
                  value={config.provider}
                  onChange={e => {
                    if (isProvider(e.target.value)) {
                      updateConfig({ provider: e.target.value, model: '', secret: '' });
                    }
                  }}
                >
                  {providerList.map(name => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-[#14332f]">
                Model ID
                <input
                  className="field"
                  value={config.model}
                  placeholder="gpt-4o-mini, gemini-2.5-flash, grok-3-mini"
                  maxLength={120}
                  onChange={e => updateConfig({ ...config, model: e.target.value })}
                />
              </label>

              <div className="grid gap-1.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor={keyInputId} className="text-[#14332f]">
                    {config.provider} API key
                  </label>
                  {config.secret && (
                    <Button
                      type="button"
                      size="small"
                      variant="ghost"
                      onClick={() => updateConfig({ ...config, secret: '' })}
                    >
                      Clear key
                    </Button>
                  )}
                </div>
                <input
                  id={keyInputId}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  className="field"
                  placeholder="Session-only API key"
                  value={config.secret}
                  onChange={e => updateConfig({ ...config, secret: e.target.value })}
                />
              </div>

              <p className="text-xs leading-relaxed text-[#546661]">
                This sends your goal, checked titles and minutes directly to {config.provider} with your key. Provider
                fees and retention policies may apply.{' '}
                {shared
                  ? 'Your key stays in browser memory for this session only until you clear it, refresh, or sign out.'
                  : 'LifeOS clears the key when this dialog closes.'}
              </p>

              {flexible.length >= 2 && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!config.secret.trim() || !config.model.trim() || !goal.trim() || selected.length < 2}
                  onClick={suggest}
                >
                  Send selection to {config.provider}
                </Button>
              )}
            </fieldset>
          </details>

          {hasUnfinished ? (
            <>
              <div role="status" className="text-xs text-[#546661]">
                {busy ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      request.current?.abort();
                      request.current = null;
                      setBusy(false);
                      setRanking(undefined);
                    }}
                  >
                    Cancel AI request
                  </Button>
                ) : ranking === null ? (
                  <span className="font-medium text-[#8a3225]">AI unavailable. Showing the local plan.</span>
                ) : ranking ? (
                  <Button type="button" size="small" variant="ghost" onClick={() => setRanking(undefined)}>
                    AI order applied to preview · Reset
                  </Button>
                ) : null}
              </div>

              {!parsed.valid ? (
                <p
                  role="alert"
                  className="rounded-xl border border-[#e7cfc8] bg-[#fdf4f1] px-3.5 py-2.5 text-xs text-[#8a3225]"
                >
                  Enter 0 to 1,440 whole minutes.
                </p>
              ) : !preview.valid ? (
                <p
                  role="alert"
                  className="rounded-xl border border-[#e7cfc8] bg-[#fdf4f1] px-3.5 py-2.5 text-xs text-[#8a3225]"
                >
                  Your pins need <span className="tabular-nums">{preview.used}</span> minutes. Increase the budget or
                  unpin a task.
                </p>
              ) : (
                <div className="grid gap-3">
                  <Group
                    heading={'Fits now · ' + preview.used + ' min'}
                    tasks={preview.now}
                    emptyNote="No tasks fit within this minute budget."
                  />
                  {preview.later.length > 0 && <Group heading="Outside the time budget" tasks={preview.later} />}
                </div>
              )}

              <p className="text-xs text-[#546661]">
                Only the order changes. All tasks stay on this date. Undo is available until your next change.
              </p>

              <div className="flex flex-wrap justify-end gap-2 border-t border-[#ebe8df] pt-3">
                <Button type="button" variant="ghost" onClick={close}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={!parsed.valid || !changed || !preview.valid || busy}
                  onClick={() => apply(preview.order)}
                >
                  {changed ? 'Apply order' : 'Order unchanged'}
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap justify-end gap-2 border-t border-[#ebe8df] pt-3">
              <Button type="button" variant="outline" onClick={close}>
                Close
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

export function AiWorkspace({
  plan,
  change,
  date,
  aiConfig,
  onAiConfigChange,
  onAddTask,
}: AiWorkspaceProps) {
  const tasks = plan.days[date]?.custom ?? [];
  const hasUnfinished = tasks.some(t => !t.done);
  const flexible = tasks.filter(t => !t.done && !t.pinned);
  const [minutes, setMinutes] = useState('60');
  const [goal, setGoal] = useState('');
  const [selection, setSelection] = useState<{ date: string; ids: string[] }>({ date, ids: [] });
  const [rankingState, setRankingState] = useState<{ plan: Plan; date: string; ids: string[] | null }>();
  const [pending, setPending] = useState<{ plan: Plan; date: string } | null>(null);
  const [undo, remember] = useState<{ after: Plan; previous: PersonalTask[]; day: string }>();
  const request = useRef<AbortController | null>(null);
  const keyInputId = useId();

  useEffect(() => () => request.current?.abort(), [plan, date]);

  const ids = selection.date === date ? selection.ids : [];
  const selected = flexible.filter(t => ids.includes(t.id));
  const busy = pending !== null && pending.plan === plan && pending.date === date;
  const ranking =
    rankingState && rankingState.plan === plan && rankingState.date === date ? rankingState.ids : undefined;
  const parsed = parseMinutes(minutes);
  const preview = focusPreview(tasks, parsed.value, date, ranking ?? []);
  const changed = preview.order.some((t, i) => t !== tasks[i]);
  const canRank =
    !busy && Boolean(aiConfig.secret.trim() && aiConfig.model.trim() && goal.trim()) && selected.length >= 2;
  const allFlexibleSelected = flexible.length > 0 && selected.length === flexible.length;

  function updateConfig(next: AiSessionConfig) {
    setRankingState(undefined);
    onAiConfigChange(next);
  }

  function toggleTask(id: string, checked: boolean) {
    setRankingState(undefined);
    const nextIds = checked ? [...ids, id] : ids.filter(item => item !== id);
    setSelection({ date, ids: nextIds });
  }

  function toggleAllFlexible(checked: boolean) {
    setRankingState(undefined);
    setSelection({ date, ids: checked ? flexible.map(t => t.id) : [] });
  }

  async function suggest() {
    if (!canRank) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const requestPlan = plan;
    const requestDate = date;
    setPending({ plan: requestPlan, date: requestDate });
    const result = await rankSelected({
      provider: aiConfig.provider,
      model: aiConfig.model,
      key: aiConfig.secret,
      goal,
      selected,
      signal: controller.signal,
    });
    if (!controller.signal.aborted) {
      setRankingState({ plan: requestPlan, date: requestDate, ids: result });
    }
    if (request.current === controller) {
      request.current = null;
      setPending(null);
    }
  }

  function cancelRequest() {
    request.current?.abort();
    request.current = null;
    setPending(null);
    setRankingState(undefined);
  }

  function applyOrder() {
    if (!hasUnfinished || !parsed.valid || !changed || !preview.valid || busy) return;
    const result = reorder(plan, plan, date, preview.order);
    if (!result) return;
    remember({ day: date, after: result, previous: tasks });
    change(result);
  }

  function undoOrder() {
    if (!undo || undo.after !== plan || undo.day !== date) return;
    const result = reorder(plan, undo.after, date, undo.previous);
    if (result) change(result);
    remember(undefined);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] items-start text-[#14332f]">
      <section className="panel grid gap-5 min-w-0">
        <div>
          <p className="kicker text-[#115c52]">OPTIONAL AI ASSISTANT</p>
          <h2 className="mt-1.5 flex items-center gap-2 text-xl font-extrabold text-[#14332f]">
            <KeyRound size={19} className="shrink-0 text-[#115c52]" />
            Provider &amp; session key
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[#546661]">
            Bring your own key to rank selected personal tasks. LifeOS stays fully functional locally without AI.
          </p>
        </div>

        <fieldset disabled={busy} className="grid gap-4 min-w-0">
          <label className="text-[#14332f]">
            Provider
            <select
              className="field"
              value={aiConfig.provider}
              onChange={e => {
                if (isProvider(e.target.value)) {
                  updateConfig({ provider: e.target.value, model: '', secret: '' });
                }
              }}
            >
              {providerList.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label className="text-[#14332f]">
            Model ID
            <input
              className="field"
              value={aiConfig.model}
              placeholder="gpt-4o-mini, gemini-2.5-flash, grok-3-mini"
              maxLength={120}
              onChange={e => updateConfig({ ...aiConfig, model: e.target.value })}
            />
          </label>

          <div className="grid gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={keyInputId} className="text-[#14332f]">
                {aiConfig.provider} API key
              </label>
              {aiConfig.secret && (
                <Button
                  type="button"
                  size="small"
                  variant="ghost"
                  onClick={() => updateConfig({ ...aiConfig, secret: '' })}
                >
                  Clear key
                </Button>
              )}
            </div>
            <input
              id={keyInputId}
              type="password"
              autoComplete="off"
              spellCheck={false}
              className="field"
              placeholder="Session-only API key"
              value={aiConfig.secret}
              onChange={e => updateConfig({ ...aiConfig, secret: e.target.value })}
            />
            <p className="text-xs text-[#546661]">
              {aiConfig.secret.trim()
                ? 'Session key active in browser memory for this tab.'
                : 'No session key entered yet.'}
            </p>
          </div>
        </fieldset>

        <div className="grid gap-2.5 rounded-2xl border border-[#e5e1d6] bg-[#f8f6f0] p-4 text-xs leading-relaxed text-[#546661]">
          <div className="flex items-center gap-2 font-bold text-[#14332f]">
            <ShieldCheck size={16} className="shrink-0 text-[#115c52]" />
            Session-only privacy
          </div>
          <p>
            Your key stays in browser memory for this session only—cleared automatically on sign-out or page refresh,
            and never saved to PostgreSQL, <code className="font-mono text-[#14332f]">localStorage</code>, or backups.
          </p>
          <p>
            Only your goal plus checked task titles and durations leave your device directly to {aiConfig.provider}—never
            notes, jobs, emails, or calendar data.
          </p>
        </div>
      </section>

      <section className="panel grid gap-5 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="kicker text-[#115c52]">AI DAY PLANNER</p>
            <h2 className="mt-1.5 flex items-center gap-2 text-xl font-extrabold text-[#14332f]">
              <Sparkles size={19} className="shrink-0 text-[#115c52]" />
              Plan your day
            </h2>
            <p className="mt-1 text-sm text-[#546661]">
              Local order favors due dates, priority, and short tasks. Pins reserve time and stay in place.
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-[#e5e1d6] bg-[#f8f6f0] px-3 py-1 text-xs font-semibold text-[#14332f] tabular-nums">
            {date}
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-36 text-[#14332f]">
            Available minutes
            <input
              type="number"
              className="field tabular-nums"
              min={0}
              max={1440}
              step={1}
              value={minutes}
              onChange={e => setMinutes(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {[20, 60, 90].map(n => (
              <Button
                key={n}
                type="button"
                size="small"
                variant={minutes === String(n) ? 'default' : 'outline'}
                className="tabular-nums"
                onClick={() => setMinutes(String(n))}
              >
                {n}m
              </Button>
            ))}
          </div>
        </div>

        <fieldset disabled={busy} className="grid gap-4 min-w-0">
          <label className="text-[#14332f]">
            Goal
            <input
              className="field"
              placeholder="e.g. 90 minutes, backend interview tomorrow"
              maxLength={400}
              value={goal}
              onChange={e => {
                setRankingState(undefined);
                setGoal(e.target.value);
              }}
            />
          </label>

          {flexible.length < 2 ? (
            <div className="grid gap-3 rounded-2xl border border-[#e5e1d6] bg-[#f8f6f0] p-4">
              <p className="text-sm leading-relaxed text-[#546661] [overflow-wrap:anywhere]">
                {flexible.length === 0
                  ? 'Add at least two unfinished, unpinned personal tasks on this date to rank them with AI.'
                  : `You have 1 unfinished, unpinned personal task on this date (“${flexible[0].title}”). Add at least one more to rank tasks with AI.`}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="small" variant="outline" onClick={onAddTask}>
                  <Plus size={15} /> Add task
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid gap-2 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-[0.08em] text-[#546661] tabular-nums">
                  Unpinned tasks ({selected.length}/{flexible.length} selected)
                </span>
                <Button
                  type="button"
                  size="small"
                  variant="ghost"
                  onClick={() => toggleAllFlexible(!allFlexibleSelected)}
                >
                  {allFlexibleSelected ? 'Clear selection' : 'Select all'}
                </Button>
              </div>
              <div className="grid gap-1.5">
                {flexible.map(t => {
                  const meta = [t.deadline && 'Due ' + t.deadline, t.priority && 'P' + t.priority]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <label
                      key={t.id}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#ebe8df] bg-[#f8f6f0]/60 px-3 py-2.5 font-normal text-[#14332f] transition-colors hover:bg-[#f8f6f0] [overflow-wrap:anywhere]"
                    >
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-[#115c52]"
                        checked={ids.includes(t.id)}
                        onChange={e => toggleTask(t.id, e.target.checked)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-[#14332f]">{t.title}</span>
                        {meta && <span className="block text-xs text-[#546661] tabular-nums">{meta}</span>}
                      </span>
                      <span className="shrink-0 rounded-lg border border-[#e5e1d6] bg-white px-2 py-0.5 text-xs font-semibold text-[#14332f] tabular-nums">
                        {t.minutes}m
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </fieldset>

        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" disabled={!canRank} onClick={suggest}>
              <Sparkles size={16} /> Rank selection with {aiConfig.provider}
            </Button>
            {busy && (
              <Button type="button" variant="outline" onClick={cancelRequest}>
                Cancel AI request
              </Button>
            )}
            {!busy && ranking && ranking.length > 0 && (
              <Button type="button" size="small" variant="ghost" onClick={() => setRankingState(undefined)}>
                Reset to local order
              </Button>
            )}
          </div>

          <div role="status" className="text-xs text-[#546661]">
            {busy ? (
              <span className="tabular-nums">
                Ranking {selected.length} tasks with {aiConfig.provider}…
              </span>
            ) : ranking === null ? (
              <span className="font-medium text-[#8a3225]">AI unavailable. Showing the local plan.</span>
            ) : ranking ? (
              <span className="font-medium text-[#115c52]">
                AI order applied to preview. Review below before applying.
              </span>
            ) : null}
          </div>
        </div>

        {!hasUnfinished ? (
          <p className="rounded-xl border border-[#ebe8df] bg-[#f8f6f0]/60 px-4 py-3 text-xs text-[#546661]">
            Add a personal task for <span className="tabular-nums">{date}</span> to preview what fits in your time
            budget.
          </p>
        ) : !parsed.valid ? (
          <p
            role="alert"
            className="rounded-xl border border-[#e7cfc8] bg-[#fdf4f1] px-3.5 py-2.5 text-xs text-[#8a3225]"
          >
            Enter 0 to 1,440 whole minutes.
          </p>
        ) : !preview.valid ? (
          <p
            role="alert"
            className="rounded-xl border border-[#e7cfc8] bg-[#fdf4f1] px-3.5 py-2.5 text-xs text-[#8a3225]"
          >
            Your pins need <span className="tabular-nums">{preview.used}</span> minutes. Increase the budget or unpin a
            task.
          </p>
        ) : (
          <div className="grid gap-3">
            <Group
              heading={'Fits now · ' + preview.used + ' min'}
              tasks={preview.now}
              emptyNote="No tasks fit within this minute budget."
            />
            {preview.later.length > 0 && <Group heading="Outside the time budget" tasks={preview.later} />}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ebe8df] pt-4">
          <p className="text-xs text-[#546661]">
            Only the order changes. All tasks stay on <span className="tabular-nums">{date}</span>. Undo is available
            until your next change.
          </p>
          <div className="flex flex-wrap gap-2">
            {undo && undo.after === plan && undo.day === date && (
              <Button type="button" variant="outline" onClick={undoOrder}>
                <Undo2 size={16} /> Undo order
              </Button>
            )}
            <Button
              type="button"
              disabled={!hasUnfinished || !parsed.valid || !changed || !preview.valid || busy}
              onClick={applyOrder}
            >
              {changed ? 'Apply order' : 'Order unchanged'}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}

function Group({
  heading,
  tasks,
  emptyNote,
}: {
  heading: string;
  tasks: PersonalTask[];
  emptyNote?: string;
}) {
  return (
    <section className="rounded-2xl border border-[#ebe8df] bg-[#f8f6f0]/60 p-3.5">
      <h3 className="text-xs font-bold uppercase tracking-[0.09em] text-[#115c52] tabular-nums">{heading}</h3>
      {tasks.length === 0 ? (
        emptyNote ? <p className="mt-2 text-xs text-[#546661]">{emptyNote}</p> : null
      ) : (
        <div className="mt-2 divide-y divide-[#ebe8df]">
          {tasks.map(t => {
            const meta = [t.pinned && 'Pinned', t.deadline && 'Due ' + t.deadline, t.priority && 'P' + t.priority]
              .filter(Boolean)
              .join(' · ');
            return (
              <div key={t.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-1 last:pb-0">
                <div className="min-w-0 text-sm font-medium text-[#14332f] [overflow-wrap:anywhere]">
                  {t.title}
                  {meta && <div className="mt-0.5 text-xs font-normal text-[#546661] tabular-nums">{meta}</div>}
                </div>
                <span className="shrink-0 rounded-lg border border-[#e5e1d6] bg-white px-2 py-0.5 text-xs font-semibold text-[#14332f] tabular-nums">
                  {t.minutes}m
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
