import { supabase } from '@/lib/supabase';

export const chatTime = (iso?: string | null) => {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

export const chatDay = (iso?: string | null) => {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
};

const cache = new Map<string, string | null>();

/** Turn an R2 key (or a plain http url) into something an <img> can use. */
export async function resolveAvatar(key?: string | null): Promise<string | null> {
  if (!key) return null;
  if (/^https?:\/\//i.test(key)) return key;
  if (cache.has(key)) return cache.get(key) ?? null;
  try {
    const { data } = await supabase.functions.invoke('r2-download', { body: { fileKey: key } });
    const url = (data?.downloadUrl as string) || null;
    cache.set(key, url);
    return url;
  } catch {
    cache.set(key, null);
    return null;
  }
}
