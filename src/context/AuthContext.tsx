import {
  createContext, useContext, useEffect, useState, useRef, ReactNode, useCallback
} from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { preloadAvatar } from '@/components/ui/Avatar';
import { resolveMediaUrl } from '@/lib/media';
import { leavePresence } from '@/lib/presence';
import { readCache, writeCache } from '@/lib/cache';
import { readStoredSession } from '@/lib/authBoot';
import { clearDeviceCache, setCacheUid } from '@/lib/chatCache';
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

/**
 * Avatar URLs live on R2 as either a key or a public https URL, while the rest
 * of the profile is on Supabase. A key is resolved once per session and kept in
 * memory. Signed URLs are deliberately NOT written to localStorage: they expire
 * after 15 minutes, which is why a photo that worked yesterday turned back into
 * initials on the next launch.
 */
async function resolveProfileAvatar(key?: string | null): Promise<string | null> {
  if (!key) return null;
  if (/^https?:\/\//i.test(key)) return key;
  const thumbKey = key.replace(/-512\.webp$/i, '-128.webp');
  if (thumbKey !== key) {
    const thumb = await resolveMediaUrl(thumbKey);
    if (thumb) return thumb;
  }
  return resolveMediaUrl(key);
}

const Ctx = createContext<AuthState>({
  session: null, user: null, profile: null, loading: true, isAdmin: false, avatarUrl: null,
  refreshProfile: async () => {}, applyAvatar: () => {}, signOut: async () => {}
});
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  /*
   * The saved session and the last known profile are read synchronously, so a
   * signed-in person sees the app (and the cached chat) on the very first
   * frame after a cold start instead of a full-screen loader. getSession() and
   * onAuthStateChange still correct everything a moment later, and a rejected
   * session signs out as usual.
   */
  const [session, setSession] = useState<Session | null>(() => (DISABLE_AUTH ? null : readStoredSession()));
  const [profile, setProfile] = useState<Profile | null>(() => {
    const uid = DISABLE_AUTH ? null : readStoredSession()?.user?.id;
    return uid ? readCache<Profile>(`profile_${uid}`) : null;
  });
  const [loading, setLoading] = useState(() => !DISABLE_AUTH && !readStoredSession()?.user);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const channelRef = useRef<any>(null);

  const loadProfile = useCallback(async (uid: string) => {
    // Every cache on this device belongs to this user only.
    setCacheUid(uid);
    // Paint the last known profile at once: the You screen shows your name,
    // member ID and balance even with no internet.
    const cached = readCache<Profile>(`profile_${uid}`);
    if (cached) setProfile(cached);

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', uid)
      .maybeSingle();
    if (error) { if (!cached) setProfile(null); return; }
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
      if (created) writeCache(`profile_${uid}`, created);
      setAvatarUrl(await resolveProfileAvatar(created?.avatar_url));
    } else {
      setProfile(data);
      writeCache(`profile_${uid}`, data);
      // Resolve before the app renders its first screen, so the header never
      // starts as an initial and then swaps to a photo.
      setAvatarUrl(await resolveProfileAvatar(data.avatar_url));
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
        // Signed out (here or on another device): the device cache goes too.
        void clearDeviceCache();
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

  // A profile update from another device should refresh the picture too.
  useEffect(() => {
    let alive = true;
    resolveProfileAvatar(profile?.avatar_url).then((url) => {
      if (alive) setAvatarUrl(url);
    });
    return () => { alive = false; };
  }, [profile?.avatar_url]);

  // Start the image request before a screen asks for it, so the first header
  // paint can show the photo instead of initials.
  useEffect(() => {
    preloadAvatar(avatarUrl);
  }, [avatarUrl]);

  const refreshProfile = useCallback(async () => {
    if (session?.user) await loadProfile(session.user.id);
  }, [session, loadProfile]);

  const applyAvatar = useCallback((key: string, url: string | null) => {
    setAvatarUrl(url);
    setProfile((prev) => (prev ? { ...prev, avatar_url: key } : prev));
  }, []);

  const signOut = useCallback(async () => {
    // Stamp the final last_seen while the session token still exists.
    await leavePresence();
    if (channelRef.current) {
      try { supabase.removeChannel(channelRef.current); } catch {}
      channelRef.current = null;
    }
    const uid = session?.user?.id ?? null;
    await supabase.auth.signOut();
    // Nothing cached on this device may outlive the signed-in account.
    await clearDeviceCache(uid);
    setProfile(null);
    setSession(null);
  }, [session?.user?.id]);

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
