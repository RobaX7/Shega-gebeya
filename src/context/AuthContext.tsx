import {
  createContext, useContext, useEffect, useState, useRef, ReactNode, useCallback
} from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';

const DISABLE_AUTH = (import.meta as any).env?.VITE_DISABLE_AUTH === 'true';

const MOCK_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'dev@shega.local',
  app_metadata: {}, user_metadata: {},
  aud: 'authenticated', created_at: new Date().toISOString()
} as unknown as User;

const MOCK_PROFILE: Profile = {
  id: MOCK_USER.id,
  email: MOCK_USER.email || '',
  full_name: 'Dev User',
  phone: null,
  avatar_url: null,
  balance: 9999,
  role: 'admin',
  is_disabled: false,
  created_at: new Date().toISOString()
};

interface AuthState {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  isAdmin: boolean;
  /** Resolved, displayable avatar URL for the signed-in user (see below). */
  avatarUrl: string | null;
  refreshProfile: () => Promise<void>;
  /**
   * Publish a freshly uploaded picture everywhere at once (header, chat lists,
   * thread, profile) without waiting for a reload or a signed download.
   */
  applyAvatar: (key: string, url: string | null) => void;
  signOut: () => Promise<void>;
}

const AVATAR_CACHE_KEY = 'shega_avatar_cache';

/**
 * Avatar URLs live on R2 as either a key or a public https URL, while the rest
 * of the profile is on Supabase. Resolving that key needs a signed download
 * every time, so we resolve it ONCE per profile and remember it locally: no
 * screen has to fetch the avatar for itself.
 */
function readAvatarCache(key: string): string | null {
  try {
    const raw = localStorage.getItem(AVATAR_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed[key] ?? null;
  } catch { return null; }
}

function writeAvatarCache(key: string, url: string) {
  try {
    const raw = localStorage.getItem(AVATAR_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    parsed[key] = url;
    localStorage.setItem(AVATAR_CACHE_KEY, JSON.stringify(parsed));
  } catch { /* private mode — the in-memory value still works */ }
}

const Ctx = createContext<AuthState>({
  session: null, user: null, profile: null, loading: true, isAdmin: false, avatarUrl: null,
  refreshProfile: async () => {}, applyAvatar: () => {}, signOut: async () => {}
});
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const channelRef = useRef<any>(null);

  const loadProfile = useCallback(async (uid: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', uid)
      .maybeSingle();
    if (error) { setProfile(null); return; }
    if (!data) {
      const { data: created } = await supabase
        .from('profiles')
        .insert({
          id: uid,
          email: (await supabase.auth.getUser()).data.user?.email ?? '',
          balance: 0, role: 'user'
        })
        .select('*')
        .single();
      setProfile(created ?? null);
    } else {
      setProfile(data);
    }
  }, []);

  const subscribeToProfile = useCallback((uid: string) => {
    try {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
      }
      const channel = supabase
        .channel(`profile-live-${uid}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'profiles',
            filter: `id=eq.${uid}`
          },
          (payload: any) => {
            if (payload?.new) {
              setProfile((prev) => (prev ? { ...prev, ...payload.new } : payload.new));
              // Fire an event so other parts of the app can listen if needed
              window.dispatchEvent(new Event('profile-change'));
            }
          }
        )
        .subscribe();
      channelRef.current = channel;
    } catch (e) {
      console.warn('[realtime] profile subscribe failed', e);
    }
  }, []);

  useEffect(() => {
    if (DISABLE_AUTH) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    // 1. Initial Session Load
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      if (data.session?.user) {
        const uid = data.session.user.id;
        loadProfile(uid).finally(() => {
          if (!cancelled) setLoading(false);
        });
        subscribeToProfile(uid);
      } else {
        setLoading(false);
      }
    });

    // 2. Listen for Auth Changes (Login/Logout)
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      if (cancelled) return;
      setSession(s);
      if (s?.user) {
        loadProfile(s.user.id);
        subscribeToProfile(s.user.id);
      } else {
        setProfile(null);
        if (channelRef.current) {
          try { supabase.removeChannel(channelRef.current); } catch {}
          channelRef.current = null;
        }
      }
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
      if (channelRef.current) {
        try { supabase.removeChannel(channelRef.current); } catch {}
        channelRef.current = null;
      }
    };
  }, [loadProfile, subscribeToProfile]);

  // Preload the avatar once, at login or app start, and publish it globally.
  useEffect(() => {
    const key = profile?.avatar_url;
    if (!key) { setAvatarUrl(null); return; }
    if (/^https?:\/\//i.test(key)) { setAvatarUrl(key); return; }

    const cached = readAvatarCache(key);
    if (cached) { setAvatarUrl(cached); return; }

    let alive = true;
    supabase.functions
      .invoke('r2-download', { body: { fileKey: key } })
      .then(({ data }) => {
        const url = (data?.downloadUrl as string) || null;
        if (!alive || !url) return;
        writeAvatarCache(key, url);
        setAvatarUrl(url);
      })
      .catch(() => { /* the initials fallback already covers this */ });
    return () => { alive = false; };
  }, [profile?.avatar_url]);

  const refreshProfile = useCallback(async () => {
    if (session?.user) await loadProfile(session.user.id);
  }, [session, loadProfile]);

  const applyAvatar = useCallback((key: string, url: string | null) => {
    if (url) writeAvatarCache(key, url);
    setAvatarUrl(url);
    setProfile((prev) => (prev ? { ...prev, avatar_url: key } : prev));
  }, []);

  const signOut = useCallback(async () => {
    if (channelRef.current) {
      try { supabase.removeChannel(channelRef.current); } catch {}
      channelRef.current = null;
    }
    await supabase.auth.signOut();
    setProfile(null);
    setSession(null);
  }, []);

  const value: AuthState = DISABLE_AUTH
    ? {
        session: null,
        user: MOCK_USER,
        profile: MOCK_PROFILE,
        loading: false,
        isAdmin: true,
        avatarUrl: null,
        refreshProfile: async () => {},
        applyAvatar: () => {},
        signOut: async () => {}
      }
    : {
        session,
        user: session?.user ?? null,
        profile,
        loading,
        isAdmin: profile?.role === 'admin',
        avatarUrl,
        refreshProfile,
        applyAvatar,
        signOut
      };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
