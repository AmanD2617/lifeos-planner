import { useSyncExternalStore } from 'react';

export const SERVICE_WORKER_PATH = '/sw.js';

export type InstallPlatform =
  | 'prompt'
  | 'ios'
  | 'desktop-manual'
  | 'android-manual'
  | 'installed';

type InstallOutcome = 'accepted' | 'dismissed' | null;

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

type PwaSnapshot = {
  platform: InstallPlatform;
  canPrompt: boolean;
  installed: boolean;
  installing: boolean;
  outcome: InstallOutcome;
};

const SERVER_SNAPSHOT: PwaSnapshot = {
  platform: 'desktop-manual',
  canPrompt: false,
  installed: false,
  installing: false,
  outcome: null,
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedState = false;
let installingState = false;
let outcomeState: InstallOutcome = null;
let listenersInitialized = false;
let cachedSnapshot: PwaSnapshot = SERVER_SNAPSHOT;
const listeners = new Set<() => void>();

export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const matchStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return Boolean(matchStandalone || nav.standalone === true);
}

export function detectInstallPlatform(input: {
  standalone: boolean;
  hasDeferredPrompt: boolean;
  userAgent: string;
}): InstallPlatform {
  if (input.standalone) return 'installed';
  if (input.hasDeferredPrompt) return 'prompt';
  const ua = input.userAgent;
  if (/iPad|iPhone|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android-manual';
  return 'desktop-manual';
}

function computeSnapshot(): PwaSnapshot {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const installed = installedState || isStandaloneDisplay();
  const canPrompt = Boolean(deferredPrompt && !installed);
  return {
    platform: detectInstallPlatform({
      standalone: installed,
      hasDeferredPrompt: canPrompt,
      userAgent: ua,
    }),
    canPrompt,
    installed,
    installing: installingState,
    outcome: outcomeState,
  };
}

function emit(): void {
  cachedSnapshot = computeSnapshot();
  for (const listener of listeners) listener();
}

export function initPwaListeners(): void {
  if (typeof window === 'undefined' || listenersInitialized) return;
  listenersInitialized = true;
  installedState = isStandaloneDisplay();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedState = true;
    installingState = false;
    outcomeState = 'accepted';
    emit();
  });

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onChange = () => {
      installedState = isStandaloneDisplay();
      emit();
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
    }
  }

  emit();
}

export async function registerServiceWorker(): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register(SERVICE_WORKER_PATH, { scope: '/' });
  } catch {
    // Ignore registration failures in unsupported or private browsing contexts.
  }
}

async function triggerInstall(): Promise<void> {
  const promptEvent = deferredPrompt;
  if (!promptEvent || installingState) return;
  installingState = true;
  emit();
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    outcomeState = choice.outcome;
    if (choice.outcome === 'accepted') {
      installedState = true;
    }
  } catch {
    outcomeState = 'dismissed';
  } finally {
    deferredPrompt = null;
    installingState = false;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PwaSnapshot {
  if (typeof window === 'undefined') return SERVER_SNAPSHOT;
  if (!listenersInitialized) {
    const next = computeSnapshot();
    if (
      next.platform !== cachedSnapshot.platform ||
      next.canPrompt !== cachedSnapshot.canPrompt ||
      next.installed !== cachedSnapshot.installed ||
      next.installing !== cachedSnapshot.installing ||
      next.outcome !== cachedSnapshot.outcome
    ) {
      cachedSnapshot = next;
    }
  }
  return cachedSnapshot;
}

function getServerSnapshot(): PwaSnapshot {
  return SERVER_SNAPSHOT;
}

export function usePwaInstall(): PwaSnapshot & { install: () => Promise<void> } {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return {
    ...snapshot,
    install: triggerInstall,
  };
}
