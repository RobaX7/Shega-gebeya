import { supabase } from '@/lib/supabase';

/**
 * One place that turns a stored image reference into something an <img> can
 * load.
 *
 * Product/room/avatar references may be either a full https URL or a bare R2
 * object key (`<uuid>/products/<hash>.webp`). A key is not a URL: used raw in
 * `src` the browser resolves it against the current page and 404s, which is why
 * only lists that happened to resolve keys (Home) showed artwork while Search,
 * Favourites and the product hero stayed blank.
 *
 * Resolution is cached in memory and de-duplicated, so a key that appears in a
 * grid, a rail and the hero is signed exactly once per session.
 */
const urlCache = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

export const isHttpUrl = (value?: string | null): boolean => !!value && /^https?:\/\//i.test(value);

export async function resolveMediaUrl(key?: string | null): Promise<string | null> {
  if (!key) return null;
  if (isHttpUrl(key)) return key;

  if (urlCache.has(key)) return urlCache.get(key) ?? null;
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;

  const request = (async () => {
    try {
      const { data, error } = await supabase.functions.invoke('r2-download', { body: { fileKey: key } });
      const url = !error && typeof data?.downloadUrl === 'string' ? (data.downloadUrl as string) : null;
      // Only successful resolutions are cacheable. A failed sign must retry on
      // the next mount instead of leaving the card blank for the session.
      if (url) urlCache.set(key, url);
      else urlCache.delete(key);
      return url;
    } catch {
      urlCache.delete(key);
      return null;
    }
  })();

  pending.set(key, request);
  try {
    return await request;
  } finally {
    pending.delete(key);
  }
}

/** Resolve several references at once (a product gallery), order preserved. */
export const resolveAllMedia = (keys: string[]): Promise<Array<string | null>> =>
  Promise.all(keys.map((key) => resolveMediaUrl(key)));

/** Forget a cached URL (after a key is replaced or an image was deleted). */
export function forgetMediaUrl(key?: string | null) {
  if (!key) return;
  urlCache.delete(key);
}
