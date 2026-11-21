import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...args: ClassValue[]) => twMerge(clsx(args));

export const birr = (n: number) =>
  new Intl.NumberFormat('en-ET', { style: 'currency', currency: 'ETB', maximumFractionDigits: 2 }).format(n || 0);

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
