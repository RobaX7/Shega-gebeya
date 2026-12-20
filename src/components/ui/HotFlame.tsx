import { useId, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Flame for "Hot deals". A gradient SVG with a glow looks hotter than the
 * plain 🔥 emoji, and it keeps the brand colours on every platform.
 */
export function HotFlame({ size = 20, className }: { size?: number; className?: string }) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ref = useRef<SVGSVGElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) setVisible(e.isIntersecting);
      },
      { threshold: 0.1 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const outer = `flame-${raw}`;
  const inner = `core-${raw}`;

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      ref={ref}
      className={cn('hot-flame shrink-0', className)}
      style={{ animationPlayState: visible ? 'running' : 'paused' }}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={outer} x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFD166" />
          <stop offset="0.45" stopColor="#FF8A00" />
          <stop offset="1" stopColor="#E02E00" />
        </linearGradient>
        <linearGradient id={inner} x1="12" y1="10" x2="12" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFF6C9" />
          <stop offset="1" stopColor="#FFB800" />
        </linearGradient>
      </defs>
      <path
        d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5Z"
        fill={`url(#${outer})`}
      />
      <path
        d="M12 19.2a3.1 3.1 0 0 1-3.1-3.1c0-1.7 1.4-2.7 2.1-4.4.5 1.4 1.4 2 2.4 3.1 1 1.1 1.7 2 1.7 3.3a3.1 3.1 0 0 1-3.1 3.1Z"
        fill={`url(#${inner})`}
      />
    </svg>
  );
}

/** The "Hot deals" wordmark: bold text plus the flame, sized to catch the eye. */
export function HotDealsTitle({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const lg = size === 'lg';
  return (
    <span className={cn('inline-flex items-center gap-2', lg ? 'text-[30px]' : 'text-[25px]')}>
      <span className={cn('tracking-tight text-fg', lg ? 'font-bold' : 'font-extrabold')}>Hot deals</span>
      <HotFlame size={lg ? 30 : 26} className="mb-[2px]" />
    </span>
  );
}

export default HotFlame;
