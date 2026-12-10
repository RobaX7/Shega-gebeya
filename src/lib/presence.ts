import { useEffect, useState, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';


/**
 * Real presence.
 *
 * Two sources, exactly as the product needs:
 *
 * 1. Realtime Presence — who is actually connected right now. While the app is
 *    foreground and the user is signed in, we track a key on one shared channel
 *    and send a heartbeat every 60 seconds.
 * 2. `user_presence.last_seen_at` — the server-stamped fallback, written by the
 *    same heartbeat, so a person who closed the app still reads as "last seen
 *    5 minutes ago" instead of vanishing.
 *
 * A user counts as online only if their presence is active OR their last-seen
 * stamp is under 130 seconds old. Nothing here shows "online" by default.
 *
 * The sharing toggle is enforced in the database (see the presence migration):
 * when someone hides their status their row is unreadable, so this file simply
 * receives no timestamp and shows "last seen recently".
 */
const CHANNEL = 'sg-presence';
const HEARTBEAT_MS = 60_000;
const ONLINE_WINDOW_MS = 130_000;

const SUPABASE_URL = (import.meta as any).env?.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_KEY = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY as string | undefined;

// ---------- shared "who is online" store ----------
let onlineSnapshot: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function publish(users: Set<string>) {
  onlineSnapshot = new Set(users);
  listeners.forEach((l) => l());
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};
const getSnapshot = () => onlineSnapshot;

export const useOnlineUsers = () => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

// ---------- heartbeat ----------
let active: {
  userId: string;
  channel: ReturnType<typeof supabase.channel>;
  timer: number;
  detach: () => void;
} | null = null;

async function ping() {
  try { await supabase.rpc('touch_presence'); } catch { /* presence is best effort */ }
}

/**
 * A keepalive write for the pagehide case: `sendBeacon` cannot carry the auth
 * header, so the same request is sent with `keepalive: true`, which the browser
 * finishes even while the page is being torn down.
 */
async function pingKeepalive() {
  try {
    if (!SUPABASE_URL || !SUPABASE_KEY) return;
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch(`${SUPABASE_URL}/rest/v1/rpc/touch_presence`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`,
      },
      body: '{}',
    });
  } catch { /* tab is going away */ }
}

export function startPresence(userId: string) {
  stopPresence();

  // Stamp the server immediately on login / app start, not only after the
  // realtime socket finishes connecting.
  void ping();

  const channel = supabase.channel(CHANNEL, {
    config: { presence: { key: userId } },
  });

  channel.on('presence', { event: 'sync' }, () => {
    const state = channel.presenceState() as Record<string, unknown>;
    publish(new Set(Object.keys(state)));
  });

  channel.subscribe((status: string) => {
    if (status !== 'SUBSCRIBED') return;
    void channel.track({ online_at: new Date().toISOString() });
    void ping();
  });

  const timer = window.setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    void channel.track({ online_at: new Date().toISOString() });
    void ping();
  }, HEARTBEAT_MS);

  const onHide = () => {
    // Leaving the foreground means leaving the online list immediately; the
    // timestamp written just before is what others see afterwards.
    void channel.untrack();
    const next = new Set(onlineSnapshot);
    next.delete(userId);
    publish(next);
    void pingKeepalive();
  };

  const onShow = () => {
    if (document.visibilityState === 'hidden') return;
    void channel.track({ online_at: new Date().toISOString() });
    void ping();
  };

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') onHide();
    else onShow();
  };

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onHide);
  window.addEventListener('focus', onShow);

  active = {
    userId,
    channel,
    timer,
    detach: () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('focus', onShow);
    },
  };
}

export function stopPresence() {
  if (!active) {
    publish(new Set());
    return;
  }
  window.clearInterval(active.timer);
  active.detach();
  try { void active.channel.untrack(); } catch { /* ignore */ }
  try { supabase.removeChannel(active.channel); } catch { /* ignore */ }
  active = null;
  publish(new Set());
}

/** Called on sign-out. */
export async function leavePresence() {
  await pingKeepalive();
  stopPresence();
}

// ---------- last-seen formatting ----------
// Same 12-hour device-local clock as `chatTime()`.
const clock = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function formatLastSeen(iso?: string | null, now: Date = new Date()): string {
  if (!iso) return 'last seen a long time ago';
  const seen = new Date(iso);
  if (Number.isNaN(seen.getTime())) return 'last seen a long time ago';

  const diff = now.getTime() - seen.getTime();
  if (diff < 60_000) return 'last seen just now';

  if (seen.toDateString() === now.toDateString()) return `last seen today at ${clock(seen)}`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (seen.toDateString() === yesterday.toDateString()) return `last seen yesterday at ${clock(seen)}`;

  if (seen.getFullYear() === now.getFullYear()) {
    return `last seen ${seen.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${clock(seen)}`;
  }

  return `last seen ${seen.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} at ${clock(seen)}`;
}

/**
 * The chat subline. `enabled` is the signed-in user's own sharing setting: when
 * they hide theirs, they do not get to read anyone else's either.
 */
export function usePresenceLabel(otherId: string | null | undefined, enabled: boolean): string {
  const online = useOnlineUsers();
  const [lastSeen, setLastSeen] = useState<string | null>(null);
  const [shared, setShared] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    if (!otherId || !enabled) return;
    let alive = true;
    setLoaded(false);
    setLastSeen(null);
    setShared(true);

    const load = async () => {
      const { data, error } = await supabase.rpc('get_user_presence', { p_user: otherId });
      if (!alive) return;
      if (error) {
        // The RPC may not be deployed on an older project. The table itself is
        // still RLS-protected, so read the same row as a fallback rather than
        // leaving a valid timestamp permanently blank.
        const { data: row } = await supabase
          .from('user_presence')
          .select('last_seen_at')
          .eq('user_id', otherId)
          .maybeSingle();
        if (!alive) return;
        setLastSeen((row as { last_seen_at?: string | null } | null)?.last_seen_at ?? null);
        setLoaded(true);
        return;
      }
      const res = data as { shared?: boolean; last_seen_at?: string | null } | null;
      setShared(res?.shared !== false);
      setLastSeen(res?.last_seen_at ?? null);
      setLoaded(true);
    };

    void load();
    const poll = window.setInterval(load, HEARTBEAT_MS);
    const relabel = window.setInterval(() => tick((v) => v + 1), HEARTBEAT_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      alive = false;
      window.clearInterval(poll);
      window.clearInterval(relabel);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [otherId, enabled]);

  // "recently" is reserved for a privacy choice, never for loading or a
  // normal offline timestamp. `shared` comes from the OTHER person's row.
  if (!enabled || !shared) return 'last seen recently';
  if (otherId && online.has(otherId)) return 'online';
  if (lastSeen && Date.now() - new Date(lastSeen).getTime() < ONLINE_WINDOW_MS) return 'online';
  if (!loaded) return '';
  return formatLastSeen(lastSeen);
}
