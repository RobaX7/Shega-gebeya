import { supabase } from '@/lib/supabase';
import { cachedImageUrl, forgetCachedImage } from '@/lib/imageCache';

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

/**
 * Unwrap a stored reference.
 *
 * An older upload path saved the whole upload result as JSON text
 * (`{"fileKey":"…","publicUrl":"…"}`) into `file_url`, `thumbnail` and
 * `image_url`, instead of just the key. Those rows still exist, so read them
 * back as a key instead of showing a broken image or a failed download.
 */
export function normalizeFileKey(value?: string | null): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { fileKey?: unknown; publicUrl?: unknown; downloadUrl?: unknown };
      for (const url of [parsed?.publicUrl, parsed?.downloadUrl]) {
        if (typeof url === 'string' && isHttpUrl(url)) return url;
      }
      if (typeof parsed?.fileKey === 'string' && parsed.fileKey) return parsed.fileKey;
    } catch {
      // Not JSON. Treat it as a plain key.
    }
  }
  return raw;
}

/**
 * A bare R2 key, whatever the stored shape: a key, an old JSON blob or a URL.
 * Use this before calling `r2-download`, which only accepts a key.
 */
export function fileKeyFrom(value?: string | null): string | null {
  const ref = normalizeFileKey(value);
  if (!ref) return null;
  if (!isHttpUrl(ref)) return ref;
  try {
    const path = decodeURIComponent(new URL(ref).pathname).replace(/^\/+/, '');
    return path || null;
  } catch {
    return null;
  }
}

export async function resolveMediaUrl(input?: string | null): Promise<string | null> {
  const key = normalizeFileKey(input);
  if (!key) return null;
  // A stored https reference is served from the device cache (bytes kept from
  // an earlier view), not downloaded again on each screen.
  if (isHttpUrl(key)) return cachedImageUrl(key);

  if (urlCache.has(key)) return urlCache.get(key) ?? null;
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;

  const request = (async () => {
    try {
      const { data, error } = await supabase.functions.invoke('r2-download', { body: { fileKey: key } });
      const url = !error && typeof data?.downloadUrl === 'string' ? (data.downloadUrl as string) : null;
      // Only successful resolutions are cacheable. A failed sign must retry on
      // the next mount instead of leaving the card blank for the session.
      if (url) {
        urlCache.set(key, url);
        // Keep the bytes on the device, so the next view costs no data.
        return await cachedImageUrl(url);
      }
      urlCache.delete(key);
      return null;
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
  const url = urlCache.get(key);
  urlCache.delete(key);
  // Also drop the stored copy, so a replaced photo is not served from the device.
  if (url) forgetCachedImage(url).catch(() => {});
}
