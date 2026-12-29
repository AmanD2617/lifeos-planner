'use client';

import { useEffect } from 'react';
import { CheckCircle2, Download, Monitor, Share, Smartphone } from 'lucide-react';
import { initPwaListeners, registerServiceWorker, usePwaInstall } from '@/lib/pwa';
import { Button } from './ui/button';

export function PwaBootstrap() {
  useEffect(() => {
    initPwaListeners();
    void registerServiceWorker();
  }, []);

  return null;
}

export function InstallAppButton() {
  const { canPrompt, installed, installing, install } = usePwaInstall();

  if (!canPrompt || installed) return null;

  return (
    <button
      type="button"
      className="action"
      aria-label="Install app"
      title="Install LifeOS"
      disabled={installing}
      onClick={() => {
        void install();
      }}
    >
      <Download size={16} aria-hidden />
      <span>{installing ? 'Installing…' : 'Install app'}</span>
    </button>
  );
}

export function InstallAppSection() {
  const { platform, canPrompt, installed, installing, install, outcome } = usePwaInstall();

  return (
    <section className="panel" aria-labelledby="install-app-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="install-app-heading" className="heading">
            <Smartphone size={19} aria-hidden />
            Install LifeOS app
          </h2>
          <p className="sub mt-1">
            Open LifeOS from your home screen or dock as a standalone app on mobile and desktop.
          </p>
        </div>
        {installed && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-1 text-xs font-semibold text-[var(--success-text)]">
            <CheckCircle2 size={14} aria-hidden />
            Installed
          </span>
        )}
      </div>

      {!installed && canPrompt && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            disabled={installing}
            onClick={() => {
              void install();
            }}
          >
            <Download size={16} aria-hidden />
            {installing ? 'Installing…' : 'Install LifeOS app'}
          </Button>
        </div>
      )}

      {!installed && outcome === 'accepted' && (
        <p className="mt-3 text-xs font-medium text-[var(--success-text)]" role="status">
          Installation started. Check your home screen or applications list.
        </p>
      )}

      {!installed && outcome === 'dismissed' && (
        <p className="mt-3 text-xs text-[var(--text-muted)]" role="status">
          Prompt dismissed. You can install anytime from your browser menu.
        </p>
      )}

      {!installed && (
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <div
            className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
              platform === 'ios'
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-muted)]'
            }`}
          >
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Share size={14} aria-hidden />
              iPhone &amp; iPad (Safari)
            </div>
            <p className="text-[var(--text-secondary)]">
              Tap <strong>Share</strong>, then choose <strong>Add to Home Screen</strong>.
            </p>
          </div>
          <div
            className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
              platform === 'android-manual'
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-muted)]'
            }`}
          >
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Smartphone size={14} aria-hidden />
              Android (Chrome)
            </div>
            <p className="text-[var(--text-secondary)]">
              Open the browser menu and select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
            </p>
          </div>
          <div
            className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
              platform === 'desktop-manual'
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-muted)]'
            }`}
          >
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Monitor size={14} aria-hidden />
              Desktop (Chrome / Edge)
            </div>
            <p className="text-[var(--text-secondary)]">
              Click the install icon in the address bar, or open the menu and choose <strong>Install LifeOS</strong>.
            </p>
          </div>
        </div>
      )}

      <p className="mt-4 text-xs text-[var(--text-muted)]">
        Privacy note: LifeOS uses a strictly non-caching service worker. Your <code>/api/plan</code> data and authentication tokens are never cached on this device.
      </p>
    </section>
  );
}
