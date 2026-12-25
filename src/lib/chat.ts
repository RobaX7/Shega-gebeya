/** Only the official Shega account and Robel carry the verified badge. */
export const VERIFIED_USERNAMES = ['shega', 'robel'];

/** MelaSeek Support (username "shega") — the account every chat can fall back to. */
export const SUPPORT_USER_ID = '9d4132af-cd65-47e6-882b-3dde2d9e6c96';
export const SUPPORT_NAME = 'MelaSeek Support';

export const isVerifiedUser = (username?: string | null) =>
  !!username && VERIFIED_USERNAMES.includes(username.trim().toLowerCase());

export const chatTime = (iso?: string | null) => {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

/**
 * How long ago something happened, in the language receipts use:
 * "just now", "4 min ago", "3 hours ago", "2 days ago". Relative on purpose
 * — a clock reading can never tell you whether the other side just opened the
 * thread or opened it an hour ago.
 */
export const timeAgo = (iso?: string | null, now = Date.now()) => {
  if (!iso) return 'just now';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'just now';
  const mins = Math.floor(Math.max(0, now - then) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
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

/**
 * Turn an R2 key (or a plain http url) into something an <img> can use.
 * Kept as a thin alias so every existing caller now uses the same resolver as
 * the shared profile hook (`resolveAvatarUrl`).
 */
export { resolveAvatarUrl as resolveAvatar } from '@/lib/profile';
