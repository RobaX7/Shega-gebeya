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
