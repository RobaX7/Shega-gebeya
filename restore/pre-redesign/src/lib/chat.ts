import { supabase } from '@/lib/supabase';

/** Only the official Shega account and Robel carry the verified badge. */
export const VERIFIED_USERNAMES = ['shega', 'robel'];

export const isVerifiedUser = (username?: string | null) =>
  !!username && VERIFIED_USERNAMES.includes(username.trim().toLowerCase());

export const chatTime = (iso?: string | null) => {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

export const chatDay = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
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
