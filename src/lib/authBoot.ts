import type { Session, User } from '@supabase/supabase-js';

/**
 * The session Supabase already saved on this device.
 *
 * Supabase keeps it in localStorage and `getSession()` is async. Reading it
 * here, synchronously, lets the app paint the signed-in shell (and the cached
 * chat) on the first frame instead of a full-screen loader. `getSession()` and
 * `onAuthStateChange` still arrive a moment later and remain the truth: an
 * expired or rejected session signs the person out as usual.
 */
export function readStoredSession(): Session | null {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as {
        user?: User;
        access_token?: string;
        refresh_token?: string;
        expires_at?: number;
        token_type?: string;
      };
      if (!parsed?.user?.id) continue;
      return {
        access_token: parsed.access_token ?? '',
        refresh_token: parsed.refresh_token ?? '',
        expires_at: parsed.expires_at ?? 0,
        token_type: parsed.token_type ?? 'bearer',
        user: parsed.user,
      } as Session;
    }
  } catch {
    /* unreadable storage: fall back to the async getSession() */
  }
  return null;
}

export function readStoredUser(): User | null {
  return readStoredSession()?.user ?? null;
}
