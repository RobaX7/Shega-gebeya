import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

/**
 * ONE source of truth for another person's public data.
 *
 * Every screen (chat header, profile page, inbox, thread, groups, offer cards)
 * reads the same RPC — `get_public_profile` / `get_public_profiles` — through
 * this module and shares one in-memory cache. The old per-screen
 * `from('profiles').select(...)` calls returned an empty set for anybody whose
 * row was hidden by `profiles_self_read`, which is what turned a real account
 * into "Deleted account" in the header while the inbox (a SECURITY DEFINER
 * RPC) still showed the right name and picture.
 *
 * Rules encoded here:
 *   * a failed/empty read never overwrites a known-good name or picture
 *     (stale-while-revalidate);
 *   * "deleted" comes only from `is_deleted` (profiles.deleted_at) or from a
 *     successful response that simply has no such row;
 *   * a network/RLS error is an error, never a deletion;
 *   * avatar URLs resolve through one function, thumb first, full size as the
 *     fallback, and a failure is never cached.
 */

export interface PublicProfile {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  bio: string | null;
  member_id: string | null;
  is_verified?: boolean;
  is_deleted?: boolean;
  last_seen_at?: string | null;
}

// ---------------------------------------------------------------- cache/store

const cache = new Map<string, PublicProfile>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((l) => l());

export function subscribeProfiles(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getCachedProfile = (id?: string | null): PublicProfile | null =>
  (id ? cache.get(id) : null) ?? null;

/**
 * Merge rows into the cache without ever losing a valid value: a null or
 * missing field in an incoming row keeps what we already had.
 */
export function primeProfiles(rows: Array<Partial<PublicProfile> | null | undefined>) {
  let changed = false;
  for (const row of rows) {
    if (!row?.id) continue;
    const prev = cache.get(row.id);
    const base: PublicProfile =
      prev ??
      {
        id: row.id,
        full_name: null,
        username: null,
        avatar_url: null,
        bio: null,
        member_id: null,
      };
    const next: PublicProfile = { ...base, id: row.id };
    for (const [key, value] of Object.entries(row)) {
      if (value !== null && value !== undefined) {
        (next as unknown as Record<string, unknown>)[key] = value;
      }
    }
    // An explicit `is_deleted: false` from the server is fine to keep.
    if (row.is_deleted === false) next.is_deleted = false;
    if (!prev || JSON.stringify(prev) !== JSON.stringify(next)) {
      cache.set(row.id, next);
      changed = true;
    }
  }
  if (changed) notify();
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * PostgREST answers "function not found" with PGRST202. On a deployment where
 * the batch RPC has not been applied yet we must not spend three round trips
 * (and a second of delay) retrying it on every screen — go straight to the
 * single-profile RPC that has existed longer.
 */
const isMissingRpc = (error: { code?: string; message?: string } | null) => {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  return /could not find the function|no function matches|function .* does not exist/i.test(
    error.message ?? ''
  );
};

let batchUnavailable = false;

export interface LoadProfilesResult {
  ok: boolean;
  /** Ids the server answered for. A missing id inside an `ok` result is gone. */
  found: Set<string>;
  error?: string;
}

/**
 * Fetch any number of profiles in one call, with three attempts and backoff.
 * Only a successful response is merged; failures leave the cache untouched.
 */
export async function loadProfiles(ids: Array<string | null | undefined>): Promise<LoadProfilesResult> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const found = new Set<string>();
  if (!unique.length) return { ok: true, found };

  for (let attempt = 0; attempt < 3 && !batchUnavailable; attempt += 1) {
    try {
      const { data, error } = await supabase.rpc('get_public_profiles', { p_ids: unique });
      // A successful batch is a complete answer — including an empty list,
      // which means those accounts really are gone. It must not be retried or
      // turned into an error, or a deleted person would read as "unavailable"
      // forever instead of "Deleted account".
      if (!error) {
        const payload = data as { profiles?: PublicProfile[] } | null;
        if (Array.isArray(payload?.profiles)) {
          primeProfiles(payload.profiles);
          payload.profiles.forEach((p) => p?.id && found.add(p.id));
          return { ok: true, found };
        }
      }
      if (isMissingRpc(error)) {
        batchUnavailable = true;
        break;
      }
    } catch {
      /* retried below */
    }
    if (attempt < 2) await sleep(350 * (attempt + 1));
  }

  // Older deployments may not have the batch function yet. The single RPC has
  // existed since the profile-identity migration.
  const answered = new Set<string>();
  for (const id of unique) {
    try {
      const { data, error } = await supabase.rpc('get_public_profile', { p_id: id });
      const row = data as (PublicProfile & { error?: string; not_found?: boolean }) | null;
      if (!error && row && !row.error && row.id) {
        primeProfiles([row]);
        found.add(row.id);
        answered.add(id);
      } else if (!error && row?.not_found) {
        // The server answered "no such row": a real deleted account.
        answered.add(id);
      }
    } catch {
      /* keep whatever we already have */
    }
  }

  if (answered.size === unique.length) return { ok: true, found };
  if (found.size) return { ok: true, found };
  return { ok: false, found, error: 'Could not load profile' };
}

// --------------------------------------------------------------------- hooks

export interface UseProfileState {
  profile: PublicProfile | null;
  loading: boolean;
  error: string | null;
  /**
   * True only after a *successful* server answer for this id (or a cache hit).
   * A screen must not call a person "deleted" before this is true — a slow or
   * failed read is not proof that an account is gone.
   */
  settled: boolean;
  retry: () => void;
}

export function useProfile(id?: string | null): UseProfileState {
  const [, force] = useState(0);
  const [loading, setLoading] = useState(() => !!id && !cache.has(id));
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState(() => !!id && cache.has(id));
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const unsubscribe = subscribeProfiles(() => force((v) => v + 1));
    return () => {
      alive.current = false;
      unsubscribe();
    };
  }, []);

  const run = useCallback(async () => {
    if (!id) return;
    if (!cache.has(id)) setLoading(true);
    setError(null);
    const result = await loadProfiles([id]);
    if (!alive.current) return;
    setLoading(false);
    if (result.ok) setSettled(true);
    // A missing row on a *successful* response is a genuinely deleted account.
    // A failed response is not: the cached profile stays and the screen retries.
    if (!result.ok) setError(result.error ?? 'Could not load profile');
  }, [id]);

  useEffect(() => {
    setError(null);
    setLoading(!!id && !cache.has(id));
    setSettled(!!id && cache.has(id));
    void run();
  }, [id, run]);

  const profile = getCachedProfile(id);
  return {
    profile,
    loading: loading && !profile,
    error: profile ? null : error,
    settled: !!id && (settled || !!profile),
    retry: run,
  };
}

/** Batch form for lists (inbox, members, orders). */
export function useProfiles(ids: Array<string | null | undefined>): Record<string, PublicProfile> {
  const [, force] = useState(0);
  const key = [...new Set(ids.filter((x): x is string => !!x))].sort().join(',');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeProfiles(() => force((v) => v + 1));
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    void loadProfiles(key.split(',')).then((result) => {
      if (!alive) return;
      setError(result.ok ? null : result.error ?? 'Could not load profiles');
    });
    return () => {
      alive = false;
    };
  }, [key]);

  void error;
  const out: Record<string, PublicProfile> = {};
  for (const id of key ? key.split(',') : []) {
    const row = cache.get(id);
    if (row) out[id] = row;
  }
  return out;
}

// ------------------------------------------------------------------- avatars

const SUPABASE_URL = (import.meta as any).env?.VITE_SUPABASE_URL as string | undefined;
const signedCache = new Map<string, string>();

async function signKey(key: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.functions.invoke('r2-download', { body: { fileKey: key } });
    if (error) return null;
    return (data?.downloadUrl as string) || null;
  } catch {
    return null;
  }
}

/** `avatar-<hash>-512.webp` → `avatar-<hash>-128.webp` (and the `_512` shape). */
export function thumbnailKey(key: string): string | null {
  const next = key
    .replace(/[-_]512\.(webp|jpg|jpeg|png)$/i, '-128.$1')
    .replace(/[-_]1024\.(webp|jpg|jpeg|png)$/i, '-128.$1');
  return next === key ? null : next;
}

/**
 * Accepts an absolute URL, a Supabase storage path, or a bare R2 key and turns
 * it into something an <img> can load. Thumbnail first, original second.
 */
async function resolveOne(raw: string): Promise<string | null> {
  const value = raw.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;

  // Supabase storage relative path.
  if (/^(storage\/v1|\/storage\/v1)/i.test(value) && SUPABASE_URL) {
    return `${SUPABASE_URL.replace(/\/$/, '')}/${value.replace(/^\//, '')}`;
  }

  if (signedCache.has(value)) return signedCache.get(value) as string;
  const key = value.replace(/^\/+/, '');
  const thumb = thumbnailKey(key);
  const url = (thumb ? await signKey(thumb) : null) ?? (await signKey(key));
  if (url) signedCache.set(value, url);
  return url;
}

export interface AvatarSources {
  src: string | null;
  /** Full-size URL, used when the thumbnail itself fails to decode. */
  fallbackSrc: string | null;
}

/**
 * The one avatar resolver. Never caches a failure, so a temporary signing or
 * network error is retried on the next render/mount instead of becoming a
 * permanently blank picture.
 */
export async function resolveAvatarSources(raw?: string | null): Promise<AvatarSources> {
  if (!raw) return { src: null, fallbackSrc: null };
  const value = raw.trim();
  if (!value) return { src: null, fallbackSrc: null };

  if (/^https?:\/\//i.test(value)) {
    // A public R2/storage URL still points at the 512px object in most rows.
    // Use the matching thumbnail when the name encodes one, with the original
    // as the fallback. A signed URL cannot be rewritten, so it is used as is.
    const thumb = thumbnailKey(value);
    return thumb ? { src: thumb, fallbackSrc: value } : { src: value, fallbackSrc: null };
  }

  const key = value.replace(/^\/+/, '');
  const thumb = thumbnailKey(key);

  // A signing call can fail transiently (edge function cold start, ephemeral
  // network). Retry a couple of times, and never remember the failure, so a
  // picture that failed once still appears on the next render or mount.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const src = await resolveOne(value);
    if (src) {
      const fallbackSrc = thumb ? await resolveOne(key) : null;
      return { src, fallbackSrc: src && fallbackSrc !== src ? fallbackSrc : null };
    }
    if (attempt < 2) await sleep(300 * (attempt + 1));
  }
  return { src: null, fallbackSrc: null };
}

/** Back-compat single-URL helper (the old `resolveAvatar`). */
export async function resolveAvatarUrl(raw?: string | null): Promise<string | null> {
  const { src } = await resolveAvatarSources(raw);
  return src;
}
