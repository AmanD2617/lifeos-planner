'use client';

import { useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'lifeos-theme';

const THEME_EVENT = 'lifeos-theme-change';

export function parseThemePreference(raw: string | null | undefined): ThemePreference {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'system';
}

export function resolveTheme(pref: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (pref === 'light') return 'light';
  if (pref === 'dark') return 'dark';
  return prefersDark ? 'dark' : 'light';
}

export const THEME_INIT_SCRIPT = `(()=>{try{var v=localStorage.getItem('${THEME_STORAGE_KEY}');var r=document.documentElement;if(v==='light'||v==='dark'){r.dataset.theme=v;}else{r.removeAttribute('data-theme');}}catch{}})();`;

export function readThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function applyThemePreference(pref: ThemePreference): void {
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (pref === 'light' || pref === 'dark') {
      root.dataset.theme = pref;
    } else {
      root.removeAttribute('data-theme');
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }
}

function subscribeTheme(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      if (typeof document !== 'undefined') {
        const pref = readThemePreference();
        if (pref === 'light' || pref === 'dark') {
          document.documentElement.dataset.theme = pref;
        } else {
          delete document.documentElement.dataset.theme;
        }
      }
      onStoreChange();
    }
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(THEME_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(THEME_EVENT, onStoreChange);
  };
}

function getServerPreference(): ThemePreference {
  return 'system';
}

function subscribePrefersDark(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onStoreChange);
    return () => mq.removeEventListener('change', onStoreChange);
  }
  return () => {};
}

function getPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function getServerPrefersDark(): boolean {
  return false;
}

export function useThemePreference(): {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (pref: ThemePreference) => void;
} {
  const preference = useSyncExternalStore(subscribeTheme, readThemePreference, getServerPreference);
  const prefersDark = useSyncExternalStore(subscribePrefersDark, getPrefersDark, getServerPrefersDark);
  return {
    preference,
    resolved: resolveTheme(preference, prefersDark),
    setPreference: applyThemePreference,
  };
}
