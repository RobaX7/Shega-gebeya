/**
 * Guest browsing helpers.
 * - requireLogin(): remember where the visitor was, then ask the app to open /login.
 * - After login the app sends them back to that page (see PostLogin in App.tsx).
 */
export const LOGIN_EVENT = 'sg:login-required';
const KEY = 'sg_next';

export function requireLogin(next?: string) {
  const path = next ?? window.location.pathname + window.location.search;
  try { sessionStorage.setItem(KEY, path); } catch { /* private mode */ }
  window.dispatchEvent(new Event(LOGIN_EVENT));
}

/** Safe same-site path to return to, or null. */
export function peekNext(): string | null {
  try {
    const n = sessionStorage.getItem(KEY);
    if (n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/login')) return n;
  } catch { /* ignore */ }
  return null;
}

export function clearNext() {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}
