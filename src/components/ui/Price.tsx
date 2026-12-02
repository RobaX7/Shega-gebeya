import { Minus, Plus } from 'lucide-react';
import { cn, birr, formatEtb } from '@/lib/utils';

/**
 * One price rule for the whole app.
 *
 * - Always two decimals.
 * - 1 and above: bold green whole number with small superscript cents.
 * - Below 1 (e.g. 0.05): rendered plainly as "ETB 0.05" — never "0" with a
 *   tiny "05" hanging off it.
 */
export function Price({
  amount, compareAt, size = 'md', className
}: {
  amount: number;
  compareAt?: number | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const value = Number(amount) || 0;
  const fixed = value.toFixed(2);
  const [whole, cents] = fixed.split('.');
  const grouped = Number(whole).toLocaleString('en-US');
  const text = size === 'lg' ? 'text-[32px]' : size === 'sm' ? 'text-[19px]' : 'text-[24px]';
  const oldText = size === 'lg' ? 'text-[14px]' : 'text-[11.5px]';

  return (
    <span className={cn('inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-0', className)}>
      {value >= 1 ? (
        <span className={cn('tnum whitespace-nowrap font-bold leading-none tracking-tighter text-accent', text)}>
          <span className="mr-1 align-super text-[0.42em] font-semibold tracking-normal text-muted">ETB</span>
          {grouped}
          <sup className="ml-[1px] align-super text-[0.42em] font-semibold text-accent/70">{cents}</sup>
        </span>
      ) : (
        <span className={cn('tnum whitespace-nowrap font-semibold leading-none tracking-tight text-fg', text)}>
          <span className="mr-1 text-[0.68em] font-medium tracking-normal text-muted">ETB</span>
          {fixed}
        </span>
      )}
      {compareAt && compareAt > value ? (
        <span className={cn('whitespace-nowrap font-normal text-muted line-through', oldText)}>
          {value >= 1 ? birr(compareAt) : formatEtb(compareAt)}
        </span>
      ) : null}
    </span>
  );
}

/** Rounded − 1 + pill. */
export function QtyStepper({
  value, onChange, min = 1, max = 9999, step = 1, className
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div className={cn('inline-flex items-center gap-1 rounded-full bg-surface2 p-1', className)}>
      <button
        type="button"
        aria-label="Decrease quantity"
        onClick={() => onChange(clamp(value - step))}
        className="press grid h-9 w-9 place-items-center rounded-full bg-surface text-fg shadow-soft disabled:opacity-40"
        disabled={value <= min}
      >
        <Minus size={15} strokeWidth={2.4} />
      </button>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          const v = parseInt(e.target.value, 10);
          if (!Number.isNaN(v)) onChange(clamp(v));
        }}
        className="tnum w-12 bg-transparent text-center text-[15px] font-semibold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button
        type="button"
        aria-label="Increase quantity"
        onClick={() => onChange(clamp(value + step))}
        className="press grid h-9 w-9 place-items-center rounded-full bg-surface text-fg shadow-soft disabled:opacity-40"
        disabled={value >= max}
      >
        <Plus size={15} strokeWidth={2.4} />
      </button>
    </div>
  );
}

export default Price;
