import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...args: ClassValue[]) => twMerge(clsx(args));

export const birr = (n: number) =>
  new Intl.NumberFormat('en-ET', { style: 'currency', currency: 'ETB', maximumFractionDigits: 2 }).format(n || 0);

/** One price string, always two decimals: "ETB 1,299.00". */
export const formatEtb = (n: number) =>
  `ETB ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Split a price into the big part and the two superscript cents. */
export const priceParts = (n: number) => {
  const fixed = (Number(n) || 0).toFixed(2);
  const [whole, cents] = fixed.split('.');
  return { whole: Number(whole).toLocaleString('en-US'), cents, fixed, under1: (Number(n) || 0) < 1 };
};

/**
 * Short, human-readable order code: "SG-7K4M-9Q2X".
 * Derived from the order UUID with a stable hash, so it never needs a column,
 * a migration or a backfill: the same order shows the same code everywhere.
 */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const hash53 = (str: string) => {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
};

export const orderCode = (id?: string | null) => {
  if (!id) return '';
  let n = hash53(id);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out = CODE_ALPHABET[n % 32] + out;
    n = Math.floor(n / 32);
  }
  return `SG-${out.slice(0, 4)}-${out.slice(4)}`;
};

/** Short form of a deal id for people and support: "#A1B2C3D4". */
export const dealCode = (id?: string | null) =>
  id ? `#${id.replace(/-/g, '').slice(0, 8).toUpperCase()}` : '';

/** What a person pastes for a deal short id: no "#", no dashes, lower case. */
export const normalizeDealCode = (value: string) =>
  value.trim().replace(/^#/, '').replace(/-/g, '').toLowerCase();

/** Normalise what a customer pastes into support ("sg 7k4m 9q2x") for matching. */
export const normalizeOrderCode = (value: string) =>
  value.toUpperCase().replace(/[\s-]/g, '');

/** Username rules: 3–20 chars, lowercase letters/numbers/underscore, starts with a letter. */
export const USERNAME_RE = /^[a-z][a-z0-9_]{2,19}$/;
export const usernameError = (value: string): string | null => {
  if (!value) return 'Choose a username';
  if (!/^[a-z]/.test(value)) return 'Must start with a letter';
  if (!/^[a-z0-9_]+$/.test(value)) return 'Only lowercase letters, numbers and _';
  if (value.length < 3) return 'At least 3 characters';
  if (value.length > 20) return 'At most 20 characters';
  return null;
};

/**
 * Member IDs are always six digits, no leading zero: 100000–999999.
 * Shown as one plain number ("123462") — never spaced or dashed, so what the
 * screen shows is exactly what the copy button puts on the clipboard.
 */
export const formatMemberId = (id?: string | null) => id || '';

export const discountPct = (price: number, compare: number | null) => {
  if (!compare || compare <= price) return 0;
  return Math.round(((compare - price) / compare) * 100);
};

export const initials = (name?: string | null, email?: string | null) => {
  const src = (name || email || '?').trim();
  return src.slice(0, 1).toUpperCase();
};

export const debounce = <T extends (...a: any[]) => void>(fn: T, ms = 300) => {
  let t: any;
  return (...args: Parameters<T>) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};

export const slugify = (s: string | null | undefined): string => {
  const out = String(s || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return out || 'product';
};

export const productSlug = (p: { id: string; name?: string | null; slug?: string | null }): string =>
  (p.slug && String(p.slug).trim()) ? String(p.slug).trim() : `${slugify(p.name || 'product')}-${p.id}`;

export const productIdFromSlug = (s: string | null | undefined): string => {
  const m = String(s || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  return m ? m[0] : String(s || '');
};
