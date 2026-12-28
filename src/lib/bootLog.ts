/**
 * Boot log.
 *
 * The difference that matters: was this a real page load (the app was killed or
 * reloaded) or only a screen mount (a route changed, or React remounted the
 * screen)? A real page load starts with a fresh renderer, so `sessionStorage`
 * has no marker. A reload or a route change keeps the marker.
 *
 * Temporary diagnostics. It prints a few lines on every boot and every chat
 * mount, and never sends anything anywhere.
 */
const SESSION_KEY = 'sg_renderer_session';
const BOOT_COUNT_KEY = 'sg_boot_count';
const BOOT_ID_KEY = 'sg_boot_id';

function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

let bootId = '0';
let bootCount = 0;
/** True when this load has no session marker: the process was really new. */
let freshProcess = true;
let navType = 'unknown';

/** Call once, before the first render. */
export function installBootLog(): void {
  const marker = readSession(SESSION_KEY);
  freshProcess = !marker;
  const sessionId = marker || Math.random().toString(36).slice(2, 8);
  if (!marker) writeSession(SESSION_KEY, sessionId);

  try {
    bootCount = Number(localStorage.getItem(BOOT_COUNT_KEY) || '0') + 1;
    localStorage.setItem(BOOT_COUNT_KEY, String(bootCount));
  } catch {
    bootCount = 1;
  }

  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    navType = nav?.type || 'unknown';
  } catch {
    navType = 'unknown';
  }

  bootId = `${bootCount}-${Math.random().toString(36).slice(2, 6)}`;
  writeSession(BOOT_ID_KEY, bootId);

  console.log(
    `[boot] PAGE LOAD #${bootCount} boot=${bootId} nav=${navType} ` +
      `renderer=${freshProcess ? 'NEW (app was killed or launched fresh)' : 'same page (soft reload or route change)'} ` +
      `route=${location.pathname}`
  );
}

/** A screen mounted. This is not a page load. */
export function logMount(screen: string, extra?: Record<string, unknown>): void {
  console.log(
    `[boot] ${screen} MOUNT (screen only, page load was #${bootCount} boot=${bootId})`,
    extra ?? ''
  );
}

export const bootInfo = () => ({ bootId, bootCount, freshProcess, navType });
