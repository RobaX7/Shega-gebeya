import { supabase } from '@/lib/supabase';

/**
 * The signed-in user's favourite product ids, read once.
 *
 * Each product card used to run its own `favorites` query, so a home screen
 * with thirty cards made thirty round trips on every visit. One read now serves
 * every card on every screen, and a tap updates the shared set immediately.
 */
const TTL_MS = 60_000;

let cache: { userId: string; ids: Set<string>; at: number } | null = null;
const pending = new Map<string, Promise<Set<string>>>();

export function favoriteIds(userId: string): Promise<Set<string>> {
  if (cache && cache.userId === userId && Date.now() - cache.at < TTL_MS) {
    return Promise.resolve(cache.ids);
  }
  const inFlight = pending.get(userId);
  if (inFlight) return inFlight;

  const request = (async () => {
    const { data } = await supabase.from('favorites').select('product_id').eq('user_id', userId);
    const ids = new Set(((data ?? []) as { product_id: string | null }[]).map((r) => r.product_id ?? ''));
    ids.delete('');
    cache = { userId, ids, at: Date.now() };
    return ids;
  })();

  pending.set(userId, request);
  return request.finally(() => pending.delete(userId));
}

/** Keep the shared set in step after a card is tapped. */
export function rememberFavorite(userId: string, productId: string, isFavorite: boolean) {
  if (!cache || cache.userId !== userId) return;
  if (isFavorite) cache.ids.add(productId);
  else cache.ids.delete(productId);
}

export function clearFavoriteCache() {
  cache = null;
}
