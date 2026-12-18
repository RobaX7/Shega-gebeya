import { useEffect, useState } from 'react';

export type ThemeChoice = 'light' | 'dark';

/**
 * Theme state.
 *
 * Appearance has exactly two choices: Light and Dark. Light is the default.
 * Dark tokens are enabled only by `html[data-theme="dark"]`, which is written
 * only when the user explicitly picks Dark.
 *
 * `theme_v4` is a fresh key: on the first run of this build it is set to light
 * regardless of any older saved value, so an old phone-following choice can
 * never come back. After that only a tap in Settings changes it.
 */
const KEY = 'theme_v4';
const LEGACY_KEYS = ['theme_pref_v3', 'theme_pref_v2', 'sg_theme'];

function readStored(): ThemeChoice | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === 'light' || raw === 'dark') return raw;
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
function applyStatusBar(choice: ThemeChoice) {
  const meta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (meta) meta.setAttribute('content', choice === 'dark' ? 'black-translucent' : 'default');
}

/** Writes the theme onto <html data-theme> plus the native chrome colour. */
export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  root.dataset.theme = choice;
  root.style.colorScheme = choice;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', canvasChromeColor());

  applyStatusBar(choice);

  window.dispatchEvent(new CustomEvent('sg-theme-change', { detail: choice }));
}

export function initTheme() {
  applyTheme(readThemeChoice());
}

/** True while the app is in dark mode. Updates when the theme changes. */
export function useIsDark() {
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
  );
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === 'dark');
    read();
    window.addEventListener('sg-theme-change', read);
    return () => window.removeEventListener('sg-theme-change', read);
  }, []);
  return dark;
}

/** Theme state + setter. The only way to change theme is an explicit pick. */
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(readThemeChoice);

  useEffect(() => {
    applyTheme(choice);
    try { localStorage.setItem(KEY, choice); } catch { /* ignore */ }
  }, [choice]);

  return { choice, setTheme: setChoice };
}
