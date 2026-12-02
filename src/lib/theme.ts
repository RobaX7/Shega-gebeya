import { useEffect, useState } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'system';

/**
 * Theme state.
 *
 * Light is the default and the ONE source of truth: `data-theme` on <html> is
 * the only thing that can turn the dark tokens on. No `prefers-color-scheme`
 * block anywhere can darken the app by itself, and "System" only follows the
 * phone when the user actually picked it.
 *
 * `theme_pref_v3` is a new key: on the first run of this build everyone is
 * moved to Light once, whatever the old keys said (the old build wrote
 * `system` for anyone who had never chosen, so those old values cannot be
 * trusted as a deliberate choice). From then on the picker in Settings writes
 * v3 and that choice is respected.
 */
const KEY = 'theme_pref_v3';
/** Keys written by earlier builds; read only to be discarded. */
const LEGACY_KEYS = ['theme_pref_v2', 'sg_theme'];
const MQ = '(prefers-color-scheme: dark)';

function readStored(): ThemeChoice | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch { /* storage blocked */ }
  return null;
}

/** One-time reset to Light for everybody, then a real stored choice. */
function migrateToLight(): ThemeChoice {
  try {
    localStorage.setItem(KEY, 'light');
    for (const legacy of LEGACY_KEYS) localStorage.removeItem(legacy);
  } catch { /* storage blocked — light is still the safe default */ }
  return 'light';
}

export function readThemeChoice(): ThemeChoice {
  return readStored() ?? migrateToLight();
}

export function systemTheme(): 'light' | 'dark' {
  return typeof window !== 'undefined' && window.matchMedia?.(MQ).matches ? 'dark' : 'light';
}

export function resolvedTheme(choice: ThemeChoice): 'light' | 'dark' {
  return choice === 'system' ? systemTheme() : choice;
}

/**
 * The native chrome colour is read from the --canvas token, so the status bar
 * background can never drift from the page background.
 */
export function canvasChromeColor(): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
  const parts = raw.split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return 'transparent';
  return `rgb(${parts[0]}, ${parts[1]}, ${parts[2]})`;
}

/**
 * Status bar content: dark icons on the light canvas, light icons on the dark
 * one. iOS reads the apple-mobile-web-app meta; Android is driven by the
 * Capacitor StatusBar call in main.tsx.
 */
function applyStatusBar(resolved: 'light' | 'dark') {
  const meta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? 'black-translucent' : 'default');
}

/** Writes the theme onto <html data-theme> plus the native chrome colour. */
export function applyTheme(choice: ThemeChoice) {
  const resolved = resolvedTheme(choice);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', canvasChromeColor());

  applyStatusBar(resolved);

  window.dispatchEvent(new CustomEvent('sg-theme-change', { detail: resolved }));
}

export function initTheme() {
  applyTheme(readThemeChoice());
}

/** Theme state + setter, synced with the system setting only while on "system". */
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(readThemeChoice);
  const [resolved, setResolved] = useState<'light' | 'dark'>(() => resolvedTheme(readThemeChoice()));

  useEffect(() => {
    applyTheme(choice);
    setResolved(resolvedTheme(choice));
    try { localStorage.setItem(KEY, choice); } catch { /* ignore */ }
  }, [choice]);

  useEffect(() => {
    const mq = window.matchMedia?.(MQ);
    if (!mq) return;
    const onChange = () => {
      if (readStored() !== 'system') return;
      applyTheme('system');
      setResolved(systemTheme());
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return { choice, resolved, setTheme: setChoice };
}
