/**
 * Screen memory.
 *
 * The app must feel the same after a trip to Telegram or another app. Android
 * may kill the web view while it is in the background, so the page can come
 * back from a real reload. Two small things cover that: the browser's own
 * scroll restoration is switched off, and this helper writes the scroll offset
 * of the one app scroller, so the same screen opens where it was.
 *
 * Nothing here talks to the server and nothing here reloads the page.
 */
const PREFIX = 'sg_scroll:';

const here = () => `${location.pathname}${location.search}`;

/** Remember the offset of the app scroller for the current screen. */
export function saveScroll() {
  const el = document.getElementById('app-scroll');
  const top = el ? el.scrollTop : window.scrollY;
  try {
    sessionStorage.setItem(PREFIX + here(), String(Math.round(top)));
  } catch {
    /* private mode */
  }
}

/** The saved offset for one screen, or null. */
export function readScroll(key: string): number | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    if (raw == null) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

/** Put the app scroller back where it was. */
export function restoreScroll(top: number) {
  const el = document.getElementById('app-scroll');
  if (el) el.scrollTop = top;
  else window.scrollTo(0, top);
}

/**
 * Call once at boot. The browser keeps its own history scroll, which fights
 * the app scroller, so it is turned off. Offsets are saved while the person
 * scrolls and once more when the app goes to the background.
 */
export function installScrollMemory() {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  let timer: number | null = null;
  const later = () => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(saveScroll, 150);
  };

  const el = document.getElementById('app-scroll');
  el?.addEventListener('scroll', later, { passive: true });
  window.addEventListener('pagehide', saveScroll);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveScroll();
  });
}

/** True when this page load is a reload, not a fresh open. */
export function isReload(): boolean {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return nav?.type === 'reload';
  } catch {
    return false;
  }
}
