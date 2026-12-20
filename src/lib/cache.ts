/**
 * Last-known-data cache.
 *
 * Public reads (home products, categories) are kept in localStorage so the app
 * paints the previous screen instantly on the next launch, then refreshes in
 * the background. Writes are best-effort: a full or disabled storage must never
 * break a screen.
 */
const PREFIX = 'sg_cache_v1:';
/** Keep a single entry under ~1.5 MB so the whole cache stays small. */
const MAX_BYTES = 1_500_000;

export interface Cached<T> {
  at: number;
  value: T;
}

export function readCache<T>(key: string, maxAgeMs = 7 * 24 * 60 * 60 * 1000): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Cached<T>;
    if (!parsed || typeof parsed.at !== 'number') return null;
    if (Date.now() - parsed.at > maxAgeMs) return null;
    return parsed.value ?? null;
  } catch {
    return null;
  }
}

/** Age of the stored copy in milliseconds, or null when there is none. */
export function cacheAge(key: string): number | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Cached<unknown>;
    if (!parsed || typeof parsed.at !== 'number') return null;
    return Date.now() - parsed.at;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, value: T): void {
  try {
    const raw = JSON.stringify({ at: Date.now(), value });
    if (raw.length > MAX_BYTES) return;
    localStorage.setItem(PREFIX + key, raw);
  } catch {
    /* storage full or blocked: keep the session working */
  }
}
