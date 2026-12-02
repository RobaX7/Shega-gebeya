import { useEffect, useState } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'system';

/**
 * New storage key, so "never chose" can be told apart from a real choice.
 *
 * Light is the default for a fresh install, whatever the phone is set to.
 * The one-time migration from the old `sg_theme` key keeps an explicit
 * Dark/Light choice; the old build wrote `system` for anyone who never picked
 * anything, and that value cannot be told apart from a deliberate "System"
 * selection, so it moves to Light once and is then a real stored choice.
 */
const KEY = 'theme_pref_v2';
const LEGACY_KEY = 'sg_theme';
const MQ = '(prefers-color-scheme: dark)';

function readStored(): ThemeChoice | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch { /* storage blocked */ }
  return null;
}

function migrateLegacy(): ThemeChoice {
  let next: ThemeChoice = 'light';
  try {
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy === 'dark' || legacy === 'light') next = legacy;
    localStorage.setItem(KEY, next);
    localStorage.removeItem(LEGACY_KEY);
  } catch { /* storage blocked — light is still the safe default */ }
  return next;
}

export function readThemeChoice(): ThemeChoice {
  return readStored() ?? migrateLegacy();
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

/** Theme state + setter, synced with the system setting while on "system". */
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
      if (readThemeChoice() !== 'system') return;
      applyTheme('system');
      setResolved(systemTheme());
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return { choice, resolved, setTheme: setChoice };
}
