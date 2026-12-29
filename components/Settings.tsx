'use client';

import { useState } from 'react';
import { Download, HardDrive, Lock, ShieldCheck, Sparkles, Upload, X } from 'lucide-react';
import type { Plan } from '@/lib/contract';
import { dateKey } from '@/lib/planner';
import { maxBodyBytes } from '@/lib/server/validation';
import {
  comparePlans,
  formatBytes,
  inspectBackupWithMeta,
  seal,
  usage,
  type PlanComparison,
} from '@/lib/storage';
import { Cleanup } from './Cleanup';
import { Reminders } from './Reminders';
import { Button } from './ui/button';

export { comparePlans, type PlanComparison };

export type SettingsProps = {
  accountKey?: string;
  plan: Plan;
  change: (next: Plan) => void;
  download: () => void;
  commitRestore?: (data: Plan, expectedBase: Plan) => Promise<boolean>;
  conflict?: boolean;
  unsaved?: boolean;
  close: () => void;
  onOpenAi?: () => void;
};

type RestorePreview = {
  fileName: string;
  incoming: Plan;
  base: Plan;
  comparison: PlanComparison;
};

export function Settings({
  accountKey,
  plan,
  change,
  download,
  commitRestore,
  conflict,
  unsaved,
  close,
  onOpenAi,
}: SettingsProps) {
  const stats = usage(plan);
  const pct = Math.min(100, stats.percent);
  const high = stats.percent >= 85;
  const warn = !high && stats.percent >= 70;

  const [pendingEncrypted, setPendingEncrypted] = useState<File | null>(null);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [restoreDone, setRestoreDone] = useState('');

  const [sealPassphrase, setSealPassphrase] = useState('');
  const [sealConfirm, setSealConfirm] = useState('');
  const [sealing, setSealing] = useState(false);
  const [sealError, setSealError] = useState('');
  const [sealDone, setSealDone] = useState('');

  function resetRestore() {
    setPendingEncrypted(null);
    setDecryptPassphrase('');
    setPreview(null);
    setConfirmed(false);
    setRestoreError('');
  }

  function handleClose() {
    resetRestore();
    setSealPassphrase('');
    setSealConfirm('');
    setSealError('');
    close();
  }

  async function inspectFile(file: File, password: string) {
    setInspecting(true);
    setRestoreError('');
    setRestoreDone('');
    try {
      const { plan: incoming, cleanupDowngraded } = await inspectBackupWithMeta(file, password);
      setPreview({
        fileName: file.name,
        incoming,
        base: plan,
        comparison: comparePlans(plan, incoming, cleanupDowngraded),
      });
      setPendingEncrypted(null);
      setDecryptPassphrase('');
      setConfirmed(false);
    } catch (error) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'Oversize' || msg === 'Too large') {
        setRestoreError('Backup exceeds the 4.00 MiB planner size limit. Nothing changed.');
      } else if (msg === 'Use a longer passphrase') {
        setRestoreError('Enter a passphrase of at least 12 characters to decrypt this .lifeos file.');
      } else if (msg === 'Invalid header') {
        setRestoreError('This file is not a valid LifeOS encrypted backup. Nothing changed.');
      } else if (file.name.toLowerCase().endsWith('.lifeos')) {
        setRestoreError('Could not decrypt backup. Check your passphrase or verify the file is intact.');
      } else {
        setRestoreError('Invalid or corrupted backup file. Nothing changed.');
      }
    } finally {
      setInspecting(false);
    }
  }

  function handleFileSelect(file: File) {
    setRestoreError('');
    setRestoreDone('');
    setPreview(null);
    setConfirmed(false);
    setDecryptPassphrase('');
    if (file.name.toLowerCase().endsWith('.lifeos')) {
      setPendingEncrypted(file);
      return;
    }
    setPendingEncrypted(null);
    void inspectFile(file, '');
  }

  const restoreBlockedReason = !preview
    ? ''
    : conflict
      ? 'The cloud plan changed. Resolve the conflict banner before restoring.'
      : unsaved
        ? 'Wait for your recent edits to finish saving before restoring.'
        : plan !== preview.base
          ? 'Your plan changed while previewing this backup. Cancel and re-select the file to review updated counts.'
          : !commitRestore
            ? 'Restore is temporarily unavailable.'
            : '';

  async function handleConfirmRestore() {
    if (!preview || !commitRestore || !confirmed || restoreBlockedReason) return;
    setRestoring(true);
    setRestoreError('');
    try {
      const ok = await commitRestore(preview.incoming, preview.base);
      if (ok) {
        resetRestore();
        setRestoreDone('Backup restored across your devices.');
      } else {
        setRestoreError('Could not restore backup. Wait for sync to finish or resolve any plan changes, then try again.');
      }
    } finally {
      setRestoring(false);
    }
  }

  async function handleEncryptedDownload() {
    setSealError('');
    setSealDone('');
    if (sealPassphrase.length < 12) {
      setSealError('Use a passphrase of at least 12 characters.');
      return;
    }
    if (sealPassphrase !== sealConfirm) {
      setSealError('Passphrases do not match.');
      return;
    }
    setSealing(true);
    try {
      const blob = await seal(plan, sealPassphrase);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `lifeos-${dateKey(new Date())}.lifeos`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSealPassphrase('');
      setSealConfirm('');
      setSealDone('Encrypted .lifeos backup downloaded.');
    } catch {
      setSealError('Could not encrypt backup in this browser.');
    } finally {
      setSealing(false);
    }
  }

  return (
    <div className="grid gap-5">
      <section className="panel flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="kicker text-[#356b61]">Workspace preferences</p>
          <h2 className="mt-1.5 text-2xl font-bold text-[#14332f]">Workspace settings</h2>
          <p className="sub mt-1">
            Manage storage, backup restore, encrypted archives, task cleanup, and local reminders.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="small"
          aria-label="Close dialog"
          onClick={handleClose}
        >
          <X size={15} aria-hidden />
          Back to planner
        </Button>
      </section>

      <div className="grid gap-5 lg:grid-cols-2 items-start">
        {/* Card 1: Storage meter + Plain JSON & Encrypted .lifeos export */}
        <section className="panel min-w-0 space-y-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[#14332f]">
                <HardDrive size={16} className="text-[#206b5f]" aria-hidden />
                Storage usage
              </h3>
              <span className="text-xs font-semibold tabular-nums text-[#475b56]">
                {formatBytes(stats.bytes)} / {formatBytes(maxBodyBytes)} ({stats.percent < 0.1 && stats.bytes > 0 ? '<0.1' : stats.percent.toFixed(1)}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Planner storage usage"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(pct)}
              className="h-2.5 w-full overflow-hidden rounded-full bg-[#e8e4da]"
            >
              <div
                className={`h-full rounded-full transition-all ${
                  high ? 'bg-[#b91c1c]' : warn ? 'bg-[#c78b34]' : 'bg-[#115c52]'
                }`}
                style={{ width: `${Math.max(stats.bytes > 0 ? 1 : 0, pct)}%` }}
              />
            </div>
            <dl className="grid grid-cols-4 gap-2 rounded-xl border border-[#e5e1d6] bg-[#f8f6f0] p-2.5 text-center tabular-nums">
              {[
                ['Days', stats.days],
                ['Tasks', stats.tasks],
                ['Jobs', stats.jobs],
                ['Trash', stats.trash],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <dt className="text-[11px] text-[#5b6c67]">{label}</dt>
                  <dd className="text-sm font-bold text-[#14332f]">{value}</dd>
                </div>
              ))}
            </dl>
            {high && (
              <p role="alert" className="rounded-xl border border-[#f1c4be] bg-[#fdf2f0] px-3 py-2 text-xs text-[#8f2419]">
                Near the 4.00 MiB save limit. Clean up old completed tasks or empty Trash so future saves succeed.
              </p>
            )}
            {warn && (
              <p className="rounded-xl border border-[#ebd3a0] bg-[#fcf6e8] px-3 py-2 text-xs text-[#7c4d0f]">
                Above 70% of the 4.00 MiB save limit. Consider exporting a backup and cleaning older completed tasks.
              </p>
            )}
          </div>

          <div className="space-y-3 border-t border-[#ebe8df] pt-5">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-[#14332f]">
                <Download size={16} className="text-[#206b5f]" aria-hidden />
                Download backups
              </h3>
              <p className="sub mt-0.5">
                JSON backups are plain text and readable by any editor. Use an encrypted <code>.lifeos</code> file for private archives.
              </p>
            </div>
            <Button type="button" size="small" variant="outline" onClick={download}>
              <Download size={15} aria-hidden />
              Download JSON backup
            </Button>
            <details className="rounded-xl border border-[#e5e1d6] bg-[#f8f6f0] p-3.5">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-bold text-[#14332f]">
                <Lock size={14} className="text-[#206b5f]" aria-hidden />
                Encrypted backup (.lifeos)
              </summary>
              <div className="mt-3 space-y-3">
                <p className="text-xs leading-relaxed text-[#546661]">
                  Encrypted locally in your browser using AES-256-GCM with PBKDF2-SHA256 (600,000 iterations). Your passphrase is never sent or stored—if you forget it, the file cannot be recovered.
                </p>
                <label className="block">
                  Passphrase (12+ characters)
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="field"
                    value={sealPassphrase}
                    onChange={e => setSealPassphrase(e.target.value)}
                  />
                </label>
                <label className="block">
                  Confirm passphrase
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="field"
                    value={sealConfirm}
                    onChange={e => setSealConfirm(e.target.value)}
                  />
                </label>
                {sealError && (
                  <p role="alert" className="text-xs text-[#8f2419]">
                    {sealError}
                  </p>
                )}
                {sealDone && (
                  <p role="status" className="text-xs text-[#155046]">
                    {sealDone}
                  </p>
                )}
                <Button
                  type="button"
                  size="small"
                  disabled={sealing || sealPassphrase.length < 12 || sealPassphrase !== sealConfirm}
                  onClick={() => void handleEncryptedDownload()}
                >
                  <Lock size={14} aria-hidden />
                  {sealing ? 'Encrypting…' : 'Download encrypted .lifeos'}
                </Button>
              </div>
            </details>
          </div>
        </section>

        {/* Card 2: Restore backup */}
        <section className="panel min-w-0 space-y-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#14332f]">
              <Upload size={16} className="text-[#206b5f]" aria-hidden />
              Restore backup
            </h3>
            <p className="sub mt-0.5">
              Choose a <code>.json</code> or encrypted <code>.lifeos</code> backup to preview counts before replacing anything.
            </p>
          </div>

          <label className="relative flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#c9c3b3] bg-[#f8f6f0] px-4 py-2.5 text-sm font-semibold text-[#16332f] transition-colors hover:bg-[#f0ece1]">
            <Upload size={16} aria-hidden />
            <span>{inspecting ? 'Checking backup…' : 'Choose .json or .lifeos backup'}</span>
            <input
              type="file"
              accept=".json,.lifeos,application/json,application/octet-stream"
              data-testid="backup-import"
              aria-label="Choose backup file"
              disabled={inspecting || restoring}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) handleFileSelect(file);
              }}
            />
          </label>

          {pendingEncrypted && (
            <form
              className="space-y-3 rounded-xl border border-[#e5e1d6] bg-[#f8f6f0] p-3.5"
              onSubmit={e => {
                e.preventDefault();
                void inspectFile(pendingEncrypted, decryptPassphrase);
              }}
            >
              <p className="text-xs font-semibold text-[#14332f] [overflow-wrap:anywhere]">
                Encrypted file: {pendingEncrypted.name}
              </p>
              <label className="block">
                Passphrase
                <input
                  type="password"
                  autoComplete="off"
                  className="field"
                  placeholder="Enter your backup passphrase"
                  value={decryptPassphrase}
                  onChange={e => setDecryptPassphrase(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2 justify-end">
                <Button type="button" size="small" variant="outline" onClick={resetRestore}>
                  Cancel
                </Button>
                <Button type="submit" size="small" disabled={inspecting || !decryptPassphrase}>
                  {inspecting ? 'Decrypting…' : 'Decrypt & preview'}
                </Button>
              </div>
            </form>
          )}

          {restoreError && (
            <p role="alert" className="rounded-xl border border-[#f1c4be] bg-[#fdf2f0] px-3 py-2 text-xs text-[#8f2419]">
              {restoreError}
            </p>
          )}

          {restoreDone && (
            <p role="status" className="rounded-xl border border-[#c7e0d6] bg-[#eef7f3] px-3 py-2 text-xs text-[#155046]">
              {restoreDone}
            </p>
          )}

          {preview && (
            <div
              data-testid="restore-preview"
              className="space-y-3 rounded-2xl border border-[#d8d3c5] bg-[#faf8f3] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm text-[#14332f]">Restore preview</strong>
                <span className="truncate text-xs text-[#5b6c67]" title={preview.fileName}>
                  {preview.fileName}
                </span>
              </div>

              <table className="w-full table-fixed border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#e5e1d6] text-left text-[#5b6c67]">
                    <th className="py-1.5 font-semibold">Metric</th>
                    <th className="py-1.5 text-right font-semibold">Current</th>
                    <th className="py-1.5 text-right font-semibold">Backup</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ebe8df] text-[#16332f]">
                  <tr>
                    <td className="py-1.5">Jobs</td>
                    <td className="py-1.5 text-right">{preview.comparison.current.jobs}</td>
                    <td className="py-1.5 text-right font-semibold">{preview.comparison.incoming.jobs}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5">Days</td>
                    <td className="py-1.5 text-right">{preview.comparison.current.days}</td>
                    <td className="py-1.5 text-right font-semibold">{preview.comparison.incoming.days}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5">Tasks</td>
                    <td className="py-1.5 text-right">{preview.comparison.current.tasks}</td>
                    <td className="py-1.5 text-right font-semibold">{preview.comparison.incoming.tasks}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5">Trash</td>
                    <td className="py-1.5 text-right">{preview.comparison.current.trash}</td>
                    <td className="py-1.5 text-right font-semibold">{preview.comparison.incoming.trash}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5">Size</td>
                    <td className="py-1.5 text-right">{formatBytes(preview.comparison.current.bytes)}</td>
                    <td className="py-1.5 text-right font-semibold">{formatBytes(preview.comparison.incoming.bytes)}</td>
                  </tr>
                </tbody>
              </table>

              <ul className="list-disc space-y-1 pl-4 text-xs text-[#546661]">
                <li>Restoring replaces your entire cloud plan on all signed-in devices.</li>
                <li>
                  {preview.comparison.cleanupDowngraded
                    ? 'Automatic cleanup in this backup was downgraded to reminders (“ask”) so nothing is silently removed.'
                    : 'Automatic cleanup preferences in backups are always downgraded to reminders on restore.'}
                </li>
                <li>Downloaded backup files do not expire automatically—delete local copies when no longer needed.</li>
              </ul>

              {restoreBlockedReason && (
                <p role="alert" className="rounded-xl border border-[#ebd3a0] bg-[#fcf6e8] px-3 py-2 text-xs text-[#7c4d0f]">
                  {restoreBlockedReason}
                </p>
              )}

              <label className="flex items-start gap-2.5 cursor-pointer text-xs font-medium text-[#16332f]">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-[#115c52] cursor-pointer"
                  checked={confirmed}
                  disabled={!!restoreBlockedReason || restoring}
                  onChange={e => setConfirmed(e.target.checked)}
                />
                <span>I understand this replaces my current cloud plan on all devices</span>
              </label>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <Button type="button" size="small" variant="outline" disabled={restoring} onClick={resetRestore}>
                  Cancel preview
                </Button>
                <Button
                  type="button"
                  size="small"
                  variant="danger"
                  disabled={!confirmed || !!restoreBlockedReason || restoring}
                  onClick={() => void handleConfirmRestore()}
                >
                  {restoring ? 'Restoring…' : 'Restore backup'}
                </Button>
              </div>
            </div>
          )}
        </section>

        {/* Card 3: Completed task cleanup */}
        <section className="panel min-w-0">
          <Cleanup plan={plan} change={change} />
        </section>

        {/* Card 4: Daily reminders + AI quick link + Architecture & security notes */}
        <section className="panel min-w-0 space-y-5">
          <Reminders accountKey={accountKey} />

          {onOpenAi && (
            <div className="space-y-2.5 border-t border-[#ebe8df] pt-5">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#14332f]">
                  <Sparkles size={16} className="text-[#206b5f]" aria-hidden />
                  AI planner workspace
                </h3>
                <p className="sub mt-0.5">
                  Configure session-only OpenAI, Gemini, or Grok keys and prioritize your day in the AI tab.
                </p>
              </div>
              <Button type="button" size="small" variant="outline" onClick={onOpenAi}>
                <Sparkles size={14} aria-hidden />
                Open AI workspace
              </Button>
            </div>
          )}

          <div className="border-t border-[#ebe8df] pt-5">
            <details className="rounded-xl border border-[#e5e1d6] bg-[#f8f6f0] p-3.5">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-bold text-[#14332f]">
                <ShieldCheck size={15} className="text-[#206b5f]" aria-hidden />
                Architecture &amp; security notes
              </summary>
              <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-[#546661]">
                <li>
                  <strong>Storage &amp; sync:</strong> Plans are currently stored in a single PostgreSQL JSONB row per account protected by row-level security (<code>lifeos.owner_id</code>) and optimistic revision locking (<code>409</code> on concurrent edits). A normalized per-record table migration is planned next.
                </li>
                <li>
                  <strong>Transport security:</strong> Requests use HTTPS/TLS negotiated between your browser and hosting infrastructure. End-to-end hybrid ML-KEM post-quantum transport coverage has not been independently verified and is not claimed.
                </li>
                <li>
                  <strong>Encryption scope:</strong> Cloud planner rows are readable by the server runtime to validate and sync edits; <code>.lifeos</code> files are encrypted client-side on your device before download.
                </li>
                <li>
                  <strong>External credentials:</strong> Optional Google connection tokens and AI provider keys stay session-only and are never persisted to the planner database. No formal security certification is implied.
                </li>
              </ul>
            </details>
          </div>
        </section>
      </div>
    </div>
  );
}
