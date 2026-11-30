import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Tone = 'light' | 'ink';

/**
 * Circular translucent button that floats on top of imagery
 * (back / favourite / share). 44px target, 1px inner highlight.
 */
export default function GlassButton({
  children, tone = 'light', className, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; children: ReactNode }) {
  return (
    <button
      type="button"
      className={cn(
        'press grid h-11 w-11 shrink-0 place-items-center rounded-full',
        tone === 'light'
          ? 'glass text-fg shadow-[inset_0_0_0_1px_rgb(var(--line)/0.08)]'
          : 'glass-ink text-onink',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
