'use client';

import { useState } from 'react';
import {
  CheckCircle2, Download, HardDrive, KeyRound, Lock, LogOut, Monitor, Moon,
  Palette, ShieldCheck, Sparkles, Sun, Upload, User, X,
} from 'lucide-react';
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
import { useThemePreference, type ThemePreference } from '@/lib/theme';
import { Cleanup } from './Cleanup';
import { IntegrationCards } from './Connections';
import { InstallAppSection } from './InstallApp';
import { Reminders } from './Reminders';
import { Button } from './ui/button';

export { comparePlans, type PlanComparison };

export type SettingsProps = {
  accountKey?: string;
  email?: string;
  authProvider?: string;
  date?: string;
  legacy?: boolean;
  signOut?: () => void;
  plan: Plan;
  change: (next: Plan) => void;
  download: () => void;
  commitRestore?: (data: Plan, expectedBase: Plan) => Promise<boolean>;
  conflict?: boolean;
  unsaved?: boolean;
  close: () => void;
  onOpenAi?: () => void;
};

type SettingsCategory = 'all' | 'general' | 'integrations' | 'backups' | 'cleanup' | 'security';

const CATEGORIES: Array<{ id: SettingsCategory; label: string }> = [
  { id: 'all', label: 'All sections' },
  { id: 'general', label: 'General & Profile' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'backups', label: 'Backups & Storage' },
  { id: 'cleanup', label: 'Cleanup & Reminders' },
  { id: 'security', label: 'Security & Privacy' },
];

const THEME_OPTIONS: Array<{
  value: ThemePreference;
  label: string;
  detail: string;
  icon: typeof Monitor;
}> = [
  { value: 'system', label: 'System', detail: 'Follows OS', icon: Monitor },
  { value: 'light', label: 'Light', detail: 'Warm Stone & Terracotta', icon: Sun },
  { value: 'dark', label: 'Dark', detail: 'Obsidian & Amber', icon: Moon },
];

type RestorePreview = {
  fileName: string;
  incoming: Plan;
  base: Plan;
  comparison: PlanComparison;
};

function SectionHeader({
  id,
  title,
  description,
}: {
  id: string;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-3.5">
      <h2 id={id} className="text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
        {title}
      </h2>
      <p className="sub mt-0.5">{description}</p>
    </div>
  );
}

export function Settings({
  accountKey,
  email,
  authProvider,
  date,
  legacy,
  signOut,
  plan,
  change,
  download,
  commitRestore,
  conflict,
  unsaved,
  close,
  onOpenAi,
}: SettingsProps) {
  const { preference, resolved, setPreference } = useThemePreference();
  const [category, setCategory] = useState<SettingsCategory>('all');

  const stats = usage(plan);
  const pct = Math.min(100, stats.percent);
  const high = stats.percent >= 85;
  const warn = !high && stats.percent >= 70;
  const activeDate = date ?? dateKey(new Date());
  const displayEmail = email ?? accountKey ?? '';
  const isEmailAuth = authProvider === 'email';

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

  const showSection = (id: Exclude<SettingsCategory, 'all'>) =>
    category === 'all' || category === id;

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="panel flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="kicker text-[var(--accent)]">Workspace preferences</p>
          <h2 className="mt-1.5 text-2xl font-bold text-[var(--text-primary)]">Workspace settings</h2>
          <p className="sub mt-1">
            Manage your account, appearance, app install, integrations, backups, cleanup, and privacy.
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

      {/* Category jump/filter bar */}
      <div
        role="group"
        aria-label="Filter settings sections"
        className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
      >
        {CATEGORIES.map(({ id, label }) => {
          const active = category === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setCategory(id)}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Section 1: General & Profile */}
      {showSection('general') && (
        <section id="settings-general" aria-labelledby="settings-general-heading" className="space-y-5">
          <SectionHeader
            id="settings-general-heading"
            title="General & Profile"
            description="Your signed-in account, theme preference, and device install options."
          />

          <div className="grid gap-5 lg:grid-cols-2 items-stretch">
            {/* Account card */}
            <article className="panel flex min-w-0 flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <span
                      aria-hidden="true"
                      className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[var(--accent)] text-lg font-extrabold text-[var(--accent-ink)]"
                    >
                      {legacy ? 'A' : (displayEmail ? displayEmail.slice(0, 1).toUpperCase() : 'U')}
                    </span>
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-1.5 text-base font-bold text-[var(--text-primary)]">
                        <User size={15} className="text-[var(--accent)]" aria-hidden />
                        <span className="truncate">{legacy ? 'Aman' : 'My account'}</span>
                      </h3>
                      <p className="truncate text-sm text-[var(--text-secondary)]" title={displayEmail}>
                        {displayEmail || (isEmailAuth ? 'Signed in with email' : 'Signed in with Google')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--success-text)]">
                    <CheckCircle2 size={12} aria-hidden />
                    {isEmailAuth ? 'Email & password' : 'Google Sign-In'}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)]">
                    {legacy ? 'Owner workspace' : 'Personal workspace'}
                  </span>
                </div>

                <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {isEmailAuth
                    ? 'Your email address is verified before access is granted, and LifeOS verifies your session on every save and sync. Manage your password using the reset link flow on the sign-in screen.'
                    : 'Sign-in, two-factor verification, and password recovery are managed directly through your Google Account. LifeOS verifies your email and session on every save and sync.'}
                </p>
              </div>

              {(onOpenAi || signOut) && (
                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-4">
                  {onOpenAi && (
                    <Button type="button" size="small" variant="outline" onClick={onOpenAi}>
                      <Sparkles size={14} aria-hidden />
                      Open AI workspace
                    </Button>
                  )}
                  {signOut && (
                    <Button type="button" size="small" variant="ghost" className="ml-auto" onClick={signOut}>
                      <LogOut size={14} aria-hidden />
                      Sign out
                    </Button>
                  )}
                </div>
              )}
            </article>

            {/* Appearance card */}
            <article className="panel flex min-w-0 flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 text-base font-bold text-[var(--text-primary)]">
                      <Palette size={17} className="text-[var(--accent)]" aria-hidden />
                      Appearance
                    </h3>
                    <p className="sub mt-0.5">
                      Choose your palette or follow your device setting automatically.
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                    Active: {resolved === 'dark' ? 'Dark' : 'Light'}
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Theme preference"
                  className="grid gap-2.5 sm:grid-cols-3"
                >
                  {THEME_OPTIONS.map(({ value, label, detail, icon: Icon }) => {
                    const selected = preference === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setPreference(value)}
                        className={`flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-colors ${
                          selected
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span
                          className={`grid size-8 place-items-center rounded-lg border ${
                            selected
                              ? 'border-[var(--accent-border)] bg-[var(--bg-surface)] text-[var(--accent)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                          }`}
                        >
                          <Icon size={16} aria-hidden />
                        </span>
                        <span className="text-sm font-bold text-[var(--text-primary)]">{label}</span>
                        <span className="text-[11px] leading-snug text-[var(--text-muted)]">{detail}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="text-xs text-[var(--text-muted)]">
                Preference is saved locally on this device and applied before paint to avoid flashes.
              </p>
            </article>
          </div>

          <InstallAppSection />
        </section>
      )}

      {/* Section 2: Integrations */}
      {showSection('integrations') && (
        <section id="settings-integrations" aria-labelledby="settings-integrations-heading">
          <SectionHeader
            id="settings-integrations-heading"
            title="Integrations"
            description="Capture job confirmations from single emails and schedule focus blocks via .ics or a dedicated Google Calendar."
          />
          <IntegrationCards plan={plan} change={change} date={activeDate} />
        </section>
      )}

      {/* Section 3: Backups & Storage */}
      {showSection('backups') && (
        <section id="settings-backups" aria-labelledby="settings-backups-heading">
          <SectionHeader
            id="settings-backups-heading"
            title="Backups & Storage"
            description="Monitor your 4.00 MiB save payload, export plain or encrypted archives, and preview backups before restoring."
          />
          <div className="grid gap-5 lg:grid-cols-2 items-start">
            {/* Storage meter + export */}
            <article className="panel min-w-0 space-y-5">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                    <HardDrive size={16} className="text-[var(--accent)]" aria-hidden />
                    Storage usage
                  </h3>
                  <span className="text-xs font-semibold tabular-nums text-[var(--text-secondary)]">
                    {formatBytes(stats.bytes)} / {formatBytes(maxBodyBytes)} ({stats.percent < 0.1 && stats.bytes > 0 ? '<0.1' : stats.percent.toFixed(1)}%)
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Planner storage usage"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(pct)}
                  className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]"
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      high ? 'bg-[var(--danger)]' : warn ? 'bg-[var(--warning-text)]' : 'bg-[var(--accent)]'
                    }`}
                    style={{ width: `${Math.max(stats.bytes > 0 ? 1 : 0, pct)}%` }}
                  />
                </div>
                <dl className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-2.5 text-center tabular-nums">
                  {[
                    ['Days', stats.days],
                    ['Tasks', stats.tasks],
                    ['Jobs', stats.jobs],
                    ['Readings', stats.readings],
                    ['Trash', stats.trash],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="last:col-span-2 sm:last:col-span-1">
                      <dt className="text-[11px] text-[var(--text-muted)]">{label}</dt>
                      <dd className="text-sm font-bold text-[var(--text-primary)]">{value}</dd>
                    </div>
                  ))}
                </dl>
                {high && (
                  <p role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
                    Near the 4.00 MiB save limit. Clean up old completed tasks or empty Trash so future saves succeed.
                  </p>
                )}
                {warn && (
                  <p className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-xs text-[var(--warning-text)]">
                    Above 70% of the 4.00 MiB save limit. Consider exporting a backup and cleaning older completed tasks.
                  </p>
                )}
              </div>

              <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                    <Download size={16} className="text-[var(--accent)]" aria-hidden />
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
                <details className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3.5">
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-bold text-[var(--text-primary)] select-none">
                    <Lock size={14} className="text-[var(--accent)]" aria-hidden />
                    Encrypted backup (.lifeos)
                  </summary>
                  <div className="mt-3 space-y-3">
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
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
                      <p role="alert" className="text-xs text-[var(--danger-text)]">
                        {sealError}
                      </p>
                    )}
                    {sealDone && (
                      <p role="status" className="text-xs text-[var(--success-text)]">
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
            </article>

            {/* Restore backup */}
            <article className="panel min-w-0 space-y-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                  <Upload size={16} className="text-[var(--accent)]" aria-hidden />
                  Restore backup
                </h3>
                <p className="sub mt-0.5">
                  Choose a <code>.json</code> or encrypted <code>.lifeos</code> backup to preview counts before replacing anything.
                </p>
              </div>

              <label className="relative flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-muted)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]">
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
                  className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3.5"
                  onSubmit={e => {
                    e.preventDefault();
                    void inspectFile(pendingEncrypted, decryptPassphrase);
                  }}
                >
                  <p className="text-xs font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">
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
                  <div className="flex flex-wrap justify-end gap-2">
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
                <p role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
                  {restoreError}
                </p>
              )}

              {restoreDone && (
                <p role="status" className="rounded-xl border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success-text)]">
                  {restoreDone}
                </p>
              )}

              {preview && (
                <div
                  data-testid="restore-preview"
                  className="space-y-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-muted)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm text-[var(--text-primary)]">Restore preview</strong>
                    <span className="truncate text-xs text-[var(--text-muted)]" title={preview.fileName}>
                      {preview.fileName}
                    </span>
                  </div>

                  <table className="w-full table-fixed border-collapse text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] text-left text-[var(--text-muted)]">
                        <th className="py-1.5 font-semibold">Metric</th>
                        <th className="py-1.5 text-right font-semibold">Current</th>
                        <th className="py-1.5 text-right font-semibold">Backup</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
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
                        <td className="py-1.5">Readings</td>
                        <td className="py-1.5 text-right">{preview.comparison.current.readings}</td>
                        <td className="py-1.5 text-right font-semibold">{preview.comparison.incoming.readings}</td>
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

                  <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                    <li>Restoring replaces your entire cloud plan on all signed-in devices.</li>
                    <li>
                      {preview.comparison.cleanupDowngraded
                        ? 'Automatic cleanup in this backup was downgraded to reminders (“ask”) so nothing is silently removed.'
                        : 'Automatic cleanup preferences in backups are always downgraded to reminders on restore.'}
                    </li>
                    <li>Downloaded backup files do not expire automatically—delete local copies when no longer needed.</li>
                  </ul>

                  {restoreBlockedReason && (
                    <p role="alert" className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-xs text-[var(--warning-text)]">
                      {restoreBlockedReason}
                    </p>
                  )}

                  <label className="flex cursor-pointer items-start gap-2.5 text-xs font-medium text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[var(--accent)]"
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
            </article>
          </div>
        </section>
      )}

      {/* Section 4: Cleanup & Reminders */}
      {showSection('cleanup') && (
        <section id="settings-cleanup" aria-labelledby="settings-cleanup-heading">
          <SectionHeader
            id="settings-cleanup-heading"
            title="Cleanup & Reminders"
            description="Keep your planner tidy with optional 30-day task cleanup and device-only daily check-in nudges."
          />
          <div className="grid gap-5 lg:grid-cols-2 items-start">
            <article className="panel min-w-0">
              <Cleanup plan={plan} change={change} />
            </article>
            <article className="panel min-w-0">
              <Reminders accountKey={accountKey} />
            </article>
          </div>
        </section>
      )}

      {/* Section 5: Security & Privacy */}
      {showSection('security') && (
        <section id="settings-security" aria-labelledby="settings-security-heading">
          <SectionHeader
            id="settings-security-heading"
            title="Security & Privacy"
            description="Transparent notes on how LifeOS stores data, handles encryption, and isolates external credentials."
          />
          <div className="grid gap-4 md:grid-cols-2">
            <article className="panel min-w-0 space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <ShieldCheck size={16} className="text-[var(--accent)]" aria-hidden />
                Storage &amp; RLS isolation
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Plans are currently stored in a single PostgreSQL JSONB row per account protected by row-level security (<code>lifeos.owner_id</code>) and optimistic revision locking (<code>409</code> on concurrent edits). Every API request verifies your session and confirmed email (<code>email_confirmed_at</code>). A normalized per-record table migration is planned next.
              </p>
            </article>
            <article className="panel min-w-0 space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <Lock size={16} className="text-[var(--accent)]" aria-hidden />
                Transport security
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Requests use HTTPS/TLS negotiated between your browser and hosting infrastructure. End-to-end hybrid ML-KEM post-quantum transport coverage has not been independently verified and is not claimed.
              </p>
            </article>
            <article className="panel min-w-0 space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <HardDrive size={16} className="text-[var(--accent)]" aria-hidden />
                Encryption scope
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Cloud planner rows are readable by the server runtime to validate and sync edits; <code>.lifeos</code> backup files are encrypted client-side on your device (AES-256-GCM, PBKDF2-SHA256 with 600,000 iterations) before download.
              </p>
            </article>
            <article className="panel min-w-0 space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <KeyRound size={16} className="text-[var(--accent)]" aria-hidden />
                External credentials &amp; PWA privacy
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Optional Google Calendar tokens and AI provider keys stay session-only and are never persisted to the planner database. The service worker is strictly non-caching—<code>/api/plan</code> data and authentication tokens are never cached locally. No formal security certification is implied.
              </p>
            </article>
          </div>
        </section>
      )}
    </div>
  );
}
