'use client';

import { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  readingKinds,
  readingStatuses,
  type Plan,
  type ReadingItem,
  type ReadingKind,
  type ReadingStatus,
} from '@/lib/contract';
import { formatDate } from '@/lib/planner';
import {
  changeReading,
  filterReadings,
  isSafeReadingUrl,
  readingChanged,
  readingDailyPace,
  readingLimit,
  readingProgress,
  readingStats,
} from '@/lib/reading';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';

const KIND_STYLES: Record<ReadingKind, string> = {
  Book: 'bg-[var(--hue-amber-bg)] text-[var(--hue-amber-ink)] border-[var(--border-subtle)]',
  Blog: 'bg-[var(--hue-slate-bg)] text-[var(--hue-slate-ink)] border-[var(--border-subtle)]',
  Article: 'bg-[var(--hue-terracotta-bg)] text-[var(--hue-terracotta-ink)] border-[var(--border-subtle)]',
  Paper: 'bg-[var(--hue-plum-bg)] text-[var(--hue-plum-ink)] border-[var(--border-subtle)]',
  Other: 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
};

const STATUS_STYLES: Record<ReadingStatus, string> = {
  'To read': 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
  Reading: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent-border)]',
  Finished: 'bg-[var(--success-bg)] text-[var(--success-text)] border-[var(--success-border)]',
};

function parseOptionalPages(raw: string): { value?: number; valid: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: undefined, valid: true };
  if (!/^\d+$/.test(trimmed)) return { valid: false };
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100_000) return { valid: false };
  return { value: parsed, valid: true };
}

type EditorProps = {
  plan: Plan;
  original?: ReadingItem;
  close: () => void;
  save: (next: Plan) => void;
};

function ReadingEditor({ plan, original, close, save }: EditorProps) {
  const initialTitle = original?.title ?? '';
  const initialKind: ReadingKind = original?.kind ?? 'Book';
  const initialStatus: ReadingStatus = original?.status ?? 'To read';
  const initialAuthor = original?.author ?? '';
  const initialUrl = original?.url ?? '';
  const initialPagesDone = original?.pagesDone !== undefined ? String(original.pagesDone) : '';
  const initialTotalPages = original?.totalPages !== undefined ? String(original.totalPages) : '';
  const initialTargetDate = original?.targetDate ?? '';
  const initialNote = original?.note ?? '';

  const [title, setTitle] = useState(initialTitle);
  const [kind, setKind] = useState<ReadingKind>(initialKind);
  const [status, setStatus] = useState<ReadingStatus>(initialStatus);
  const [author, setAuthor] = useState(initialAuthor);
  const [url, setUrl] = useState(initialUrl);
  const [pagesDoneText, setPagesDoneText] = useState(initialPagesDone);
  const [totalPagesText, setTotalPagesText] = useState(initialTotalPages);
  const [targetDate, setTargetDate] = useState(initialTargetDate);
  const [note, setNote] = useState(initialNote);
  const [mode, setMode] = useState<'edit' | 'delete' | 'conflict'>('edit');

  const blocked = mode === 'conflict' || readingChanged(plan, original);
  if (blocked && mode !== 'conflict') setMode('conflict');

  const dirty =
    title !== initialTitle ||
    kind !== initialKind ||
    status !== initialStatus ||
    author !== initialAuthor ||
    url !== initialUrl ||
    pagesDoneText !== initialPagesDone ||
    totalPagesText !== initialTotalPages ||
    targetDate !== initialTargetDate ||
    note !== initialNote;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const dismiss = () => {
    if (!dirty || window.confirm('Discard unsaved reading edits?')) close();
  };

  const trimmedUrl = url.trim();
  const urlInvalid = trimmedUrl.length > 0 && !isSafeReadingUrl(trimmedUrl);

  const parsedDone = parseOptionalPages(pagesDoneText);
  const parsedTotal = parseOptionalPages(totalPagesText);
  const pagesOrderInvalid =
    parsedDone.valid &&
    parsedTotal.valid &&
    parsedDone.value !== undefined &&
    parsedTotal.value !== undefined &&
    parsedDone.value > parsedTotal.value;

  const full = !original && (plan.readings?.length ?? 0) >= readingLimit;
  const titleValid = title.trim().length > 0 && title.trim().length <= 200 && !title.includes('\0');
  const authorValid = !author.includes('\0') && author.trim().length <= 160;
  const noteValid = !note.includes('\0') && note.length <= 4000;

  const valid =
    !blocked &&
    !full &&
    titleValid &&
    authorValid &&
    noteValid &&
    !urlInvalid &&
    parsedDone.valid &&
    parsedTotal.valid &&
    !pagesOrderInvalid;

  function commit(next: ReadingItem | null) {
    if (blocked) return;
    const result = changeReading(plan, original, next);
    if (result) save(result);
    else setMode('conflict');
  }

  if (mode === 'delete' && !blocked && original) {
    return (
      <Modal title="Delete reading item?" close={() => setMode('edit')}>
        <p className="text-[var(--text-secondary)] [overflow-wrap:anywhere]">
          Remove “{original.title}” from your reading list? This can’t be undone.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setMode('edit')}>
            Keep item
          </Button>
          <Button
            variant="danger"
            data-testid="confirm-delete-reading"
            onClick={() => commit(null)}
          >
            Delete
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={blocked ? 'Reading item changed' : original ? 'Edit reading' : 'Add reading'}
      close={dismiss}
    >
      {blocked && (
        <p
          role="alert"
          className="mb-4 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-sm text-[var(--warning-text)]"
        >
          Reading item changed on another device. Copy your draft before closing, then reopen the
          latest version.
        </p>
      )}
      {full && (
        <p
          role="alert"
          className="mb-4 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]"
        >
          Your reading list already has {readingLimit} items. Remove one before adding another.
        </p>
      )}
      <form
        className="grid gap-4"
        onSubmit={e => {
          e.preventDefault();
          if (!valid) return;
          const cleanAuthor = author.trim();
          const next: ReadingItem = {
            id: original?.id ?? crypto.randomUUID(),
            title: title.trim(),
            kind,
            status,
            ...(cleanAuthor ? { author: cleanAuthor } : {}),
            ...(trimmedUrl ? { url: trimmedUrl } : {}),
            ...(parsedDone.value !== undefined ? { pagesDone: parsedDone.value } : {}),
            ...(parsedTotal.value !== undefined ? { totalPages: parsedTotal.value } : {}),
            ...(targetDate ? { targetDate } : {}),
            ...(note ? { note } : {}),
            updatedAt: new Date().toISOString(),
          };
          commit(next);
        }}
      >
        <label className="text-[var(--text-primary)]">
          Title
          <input
            data-testid="reading-title"
            className="field"
            readOnly={blocked}
            required
            maxLength={200}
            placeholder="Book, article, paper, or blog post"
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[var(--text-primary)]">
            Kind
            <select
              data-testid="reading-kind"
              disabled={blocked}
              className="field"
              value={kind}
              onChange={e => setKind(e.target.value as ReadingKind)}
            >
              {readingKinds.map(k => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[var(--text-primary)]">
            Status
            <select
              data-testid="reading-status"
              disabled={blocked}
              className="field"
              value={status}
              onChange={e => setStatus(e.target.value as ReadingStatus)}
            >
              {readingStatuses.map(s => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="text-[var(--text-primary)]">
          Author (optional)
          <input
            className="field"
            readOnly={blocked}
            maxLength={160}
            placeholder="Author or publication"
            value={author}
            onChange={e => setAuthor(e.target.value)}
          />
        </label>
        <label className="text-[var(--text-primary)]">
          URL (optional)
          <input
            type="url"
            className="field"
            readOnly={blocked}
            maxLength={2048}
            placeholder="https://example.com/article"
            value={url}
            onChange={e => setUrl(e.target.value)}
          />
          {urlInvalid && (
            <span role="alert" className="mt-1 block text-xs font-medium text-[var(--danger-text)]">
              Enter a valid http:// or https:// URL without control characters.
            </span>
          )}
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[var(--text-primary)]">
            Pages read (optional)
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={100000}
              step={1}
              readOnly={blocked}
              className="field tabular-nums"
              value={pagesDoneText}
              onChange={e => setPagesDoneText(e.target.value)}
            />
          </label>
          <label className="text-[var(--text-primary)]">
            Total pages (optional)
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={100000}
              step={1}
              readOnly={blocked}
              className="field tabular-nums"
              value={totalPagesText}
              onChange={e => setTotalPagesText(e.target.value)}
            />
          </label>
        </div>
        {(!parsedDone.valid || !parsedTotal.valid) && (
          <p role="alert" className="text-xs font-medium text-[var(--danger-text)]">
            Page counts must be whole numbers between 0 and 100,000.
          </p>
        )}
        {pagesOrderInvalid && (
          <p role="alert" className="text-xs font-medium text-[var(--danger-text)]">
            Pages read cannot exceed total pages.
          </p>
        )}
        <label className="text-[var(--text-primary)]">
          Target date (optional)
          <input
            type="date"
            min="1000-01-01"
            max="9999-12-31"
            readOnly={blocked}
            className="field tabular-nums"
            value={targetDate}
            onChange={e => setTargetDate(e.target.value)}
          />
        </label>
        <label className="text-[var(--text-primary)]">
          Notes (optional)
          <textarea
            rows={3}
            readOnly={blocked}
            maxLength={4000}
            className="field"
            placeholder="Key takeaways, chapters, or why you saved this"
            value={note}
            onChange={e => setNote(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          {original && (
            <Button
              type="button"
              data-testid="delete-reading"
              disabled={blocked}
              variant="ghost"
              className="mr-auto px-2 text-[var(--danger-text)]"
              onClick={() => setMode('delete')}
            >
              <Trash2 size={16} />
              Delete
            </Button>
          )}
          <Button type="button" variant="outline" onClick={dismiss}>
            Cancel
          </Button>
          <Button data-testid="save-reading" type="submit" disabled={!valid}>
            Save reading
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ReadingCard({
  plan,
  change,
  today,
}: {
  plan: Plan;
  change: (p: Plan) => void;
  today: string;
}) {
  const [kindFilter, setKindFilter] = useState<ReadingKind | ''>('');
  const [statusFilter, setStatusFilter] = useState<ReadingStatus | ''>('');
  const [editor, setEditor] = useState<{ open: true; original?: ReadingItem } | null>(null);

  const items = plan.readings ?? [];
  const summary = readingStats(items);
  const visible = filterReadings(items, { kind: kindFilter, status: statusFilter });

  function updateStatus(item: ReadingItem, nextStatus: ReadingStatus) {
    const updated: ReadingItem = {
      ...item,
      status: nextStatus,
      ...(nextStatus === 'Finished' && item.totalPages !== undefined
        ? { pagesDone: item.totalPages }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    const nextPlan = changeReading(plan, item, updated);
    if (nextPlan) change(nextPlan);
  }

  return (
    <section className="panel min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="heading">
            <BookOpen size={19} />
            Reading list
          </h2>
          <p className="sub mt-1 tabular-nums">
            {summary.total} total · {summary.reading} reading · {summary.finished} finished
          </p>
        </div>
        <Button
          size="small"
          data-testid="add-reading"
          onClick={() => setEditor({ open: true })}
        >
          <Plus size={15} />
          Add reading
        </Button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <select
          className="field"
          aria-label="Filter reading kind"
          value={kindFilter}
          onChange={e => setKindFilter(e.target.value as ReadingKind | '')}
        >
          <option value="">All types</option>
          {readingKinds.map(k => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <select
          className="field"
          aria-label="Filter reading status"
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as ReadingStatus | '')}
        >
          <option value="">All statuses</option>
          {readingStatuses.map(s => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {visible.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--text-muted)]">
          {items.length === 0
            ? 'Save books, blogs, articles, or papers you want to read.'
            : 'No reading items match these filters.'}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--border-subtle)]">
          {visible.map(item => {
            const pct = readingProgress(item);
            const pace = readingDailyPace(item, today);
            const safeUrl = item.url && isSafeReadingUrl(item.url) ? item.url : undefined;
            const isFinished = item.status === 'Finished';
            const cycleStatus: ReadingStatus =
              item.status === 'To read' ? 'Reading' : item.status === 'Reading' ? 'Finished' : 'To read';

            return (
              <li key={item.id} className="py-3.5 first:pt-2 last:pb-1">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight ${KIND_STYLES[item.kind]}`}
                      >
                        {item.kind}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight ${STATUS_STYLES[item.status]}`}
                      >
                        {item.status}
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-start gap-1.5">
                      <strong className="min-w-0 text-sm font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                        {item.title}
                      </strong>
                      {safeUrl && (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${item.title}`}
                          className="mt-0.5 shrink-0 text-[var(--accent)] hover:text-[var(--accent-hover)]"
                        >
                          <ExternalLink size={14} />
                        </a>
                      )}
                    </div>

                    {item.author && (
                      <p className="sub mt-0.5 [overflow-wrap:anywhere]">{item.author}</p>
                    )}

                    {pct !== null && (
                      <div className="mt-2">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-[var(--text-secondary)] tabular-nums">
                          <span>
                            {item.pagesDone ?? 0} / {item.totalPages} pages
                          </span>
                          <span className="font-semibold text-[var(--text-primary)]">{pct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--bg-muted)]">
                          <div
                            className={`h-full rounded-full transition-all ${
                              isFinished ? 'bg-[var(--success-text)]' : 'bg-[var(--accent)]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {pace !== null && item.targetDate && (
                      <p className="mt-1.5 text-xs text-[var(--text-muted)] tabular-nums">
                        {pace === 0
                          ? 'All pages read!'
                          : `${pace} page${pace === 1 ? '' : 's'}/day by ${formatDate(item.targetDate)}`}
                      </p>
                    )}

                    {item.note && (
                      <p className="mt-1.5 line-clamp-2 text-xs text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                        {item.note}
                      </p>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {!isFinished ? (
                        <Button
                          type="button"
                          size="small"
                          variant="outline"
                          onClick={() => updateStatus(item, 'Finished')}
                        >
                          <CheckCircle2 size={13} />
                          Mark finished
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="small"
                          variant="outline"
                          onClick={() => updateStatus(item, cycleStatus)}
                        >
                          <RotateCcw size={13} />
                          To read
                        </Button>
                      )}
                      {item.status === 'To read' && (
                        <Button
                          type="button"
                          size="small"
                          variant="ghost"
                          onClick={() => updateStatus(item, 'Reading')}
                        >
                          Start
                        </Button>
                      )}
                    </div>
                  </div>

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="shrink-0"
                    data-testid="edit-reading"
                    aria-label={`Edit ${item.title}`}
                    onClick={() => setEditor({ open: true, original: item })}
                  >
                    <Pencil size={15} />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editor && (
        <ReadingEditor
          plan={plan}
          original={editor.original}
          close={() => setEditor(null)}
          save={next => {
            change(next);
            setEditor(null);
          }}
        />
      )}
    </section>
  );
}
