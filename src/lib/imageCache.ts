/**
 * Device image cache.
 *
 * Product photos are served from Supabase Storage with
 * `cache-control: private, no-cache`, and R2 photos get a fresh signed address
 * on every session. Both mean the browser cannot keep the bytes: every screen
 * view, every launch and every re-render downloaded the same pictures again.
 * That is what burned mobile data.
 *
 * This module keeps the decoded bytes on the device instead. The first view of
 * a photo downloads it once and stores it in the Cache Storage API. Every later
 * view — same screen, another screen, next launch — reads the stored copy and
 * makes no network request at all.
 *
 * It is deliberately defensive: any failure (no Cache Storage, offline, a
 * blocked request) returns the original URL, so an image can never break
 * because of this cache.
 */
const CACHE_NAME = 'sg-images-v1';
/** Keep the device cache small: oldest entries fall off past this count. */
const MAX_ENTRIES = 300;

/** URL → blob: URL for this session, so one file yields one object URL. */
const memo = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

/**
 * A host that answers without CORS headers cannot be read by `fetch`.
 * R2's public development domain is one: the request is refused and the
 * browser writes a red error to the console, even though the <img> still
 * loads the picture fine. Such hosts are never fetched; the browser's own
 * HTTP cache keeps the file instead.
 */
const noFetchHosts = new Set<string>();
const skipFetch = (url: string) => {
  try {
    const host = new URL(url).host;
    return /\.r2\.dev$/i.test(host) || noFetchHosts.has(host);
  } catch {
    return false;
  }
};

function openCache(): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return Promise.resolve(null);
    return caches.open(CACHE_NAME).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

/** Drop the oldest entries once the cache is over its limit. */
async function prune(cache: Cache) {
  try {
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - MAX_ENTRIES; i += 1) await cache.delete(keys[i]);
  } catch {
    /* pruning is best effort */
  }
}

/**
 * A URL that works today, served from the device when possible.
 *
 * A stored copy resolves in a few milliseconds with no data use. On a miss the
 * bytes are fetched once, stored, and handed back as an object URL — the <img>
 * never downloads the same file twice.
 */
export function cachedImageUrl(url: string): Promise<string> {
  if (!url) return Promise.resolve(url);
  if (!/^https?:/i.test(url) && !url.startsWith('capacitor://')) return Promise.resolve(url);

  if (skipFetch(url)) return Promise.resolve(url);

  const hit = memo.get(url);
  if (hit) return Promise.resolve(hit);
  const inFlight = pending.get(url);
  if (inFlight) return inFlight;

  const request = (async () => {
    const cache = await openCache();
    if (cache) {
      try {
        const stored = await cache.match(url);
        if (stored) {
          const objectUrl = URL.createObjectURL(await stored.blob());
          memo.set(url, objectUrl);
          return objectUrl;
        }
      } catch {
        /* fall through to the network */
      }
    }

    try {
      const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
      if (!res.ok) return url;
      const blob = await res.blob();
      if (!blob.size) return url;
      if (cache) {
        try {
          await cache.put(url, new Response(blob, { headers: { 'Content-Type': res.headers.get('Content-Type') ?? blob.type } }));
          await prune(cache);
        } catch {
          /* storage full or blocked: still show the photo */
        }
      }
      const objectUrl = URL.createObjectURL(blob);
      memo.set(url, objectUrl);
      return objectUrl;
    } catch {
      // Most likely CORS. Never try this host again in this session.
      try { noFetchHosts.add(new URL(url).host); } catch { /* ignore */ }
      return url;
    }
  })();

  pending.set(url, request);
  return request.finally(() => pending.delete(url));
}

/** Forget one cached photo (after it was replaced or deleted). */
export async function forgetCachedImage(url?: string | null) {
  if (!url) return;
  const objectUrl = memo.get(url);
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    memo.delete(url);
  }
  const cache = await openCache();
  if (cache) await cache.delete(url).catch(() => false);
}
