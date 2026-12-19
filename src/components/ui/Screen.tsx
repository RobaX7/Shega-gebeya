import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getScroller, getScrollTop } from '@/lib/scroll';
import GlassButton from './GlassButton';

/** Page shell: plain canvas, 20px gutters, room for the floating nav. */
export function Screen({
  children, className, navSpace = true, wide = false
}: {
  children: ReactNode;
  className?: string;
  navSpace?: boolean;
  wide?: boolean;
}) {
  return (
    <div
      className={cn(
        'min-h-screen bg-canvas text-fg',
        navSpace && 'nav-space',
        wide && 'lg:mx-auto lg:max-w-[1180px]',
        className
      )}
    >
      {children}
    </div>
  );
}

/** True once the page has scrolled past `offset` — used to blur sticky chrome. */
export function useScrolled(offset = 12) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        setScrolled(getScrollTop() > offset);
        raf = 0;
      });
    };
    onScroll();
    // The app scrolls in its own container, so listen there (window fallback).
    const scroller = getScroller();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [offset]);
  return scrolled;
}

/**
 * Screen title: iOS large-title style. One colour, 30px, weight 600.
 * No letter-spaced eyebrow above it — sentence-case titles only.
 */
export function PageTitle({
  title, muted, right, className
}: {
  title: ReactNode;
  muted?: string;
  /** Kept for compatibility with existing callers; never rendered. */
  eyebrow?: string;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-5 pt-2', className)}>
      <div className="min-w-0">
        <h1 className="text-[30px] font-semibold leading-[1.1] tracking-tight text-fg">{title}</h1>
        {muted && <p className="mt-0.5 truncate text-[13px] text-muted">{muted}</p>}
      </div>
      {right}
    </div>
  );
}

/** Section header with an optional action on the right. Sentence case only. */
export function SectionHead({
  title, action, className
}: {
  title: string;
  /** Kept for compatibility with existing callers; never rendered. */
  caption?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-3 px-5', className)}>
      <h2 className="min-w-0 truncate text-[19px] font-semibold tracking-tight text-fg">{title}</h2>
      {action}
    </div>
  );
}

/** Sticky, frosted top bar with a floating back button. */
export function TopBar({
  title, onBack, right, transparentAtTop = true
}: {
  title?: string;
  onBack?: () => void;
  right?: ReactNode;
  transparentAtTop?: boolean;
}) {
  const nav = useNavigate();
  const scrolled = useScrolled(8);

  return (
    <div
      className={cn(
        'pt-safe sticky top-0 z-30 transition-colors duration-300',
        scrolled ? 'glass-strong shadow-[0_1px_0_rgb(var(--line)/0.06)]' : transparentAtTop ? 'bg-transparent' : 'bg-canvas'
      )}
    >
      <div className="flex h-14 items-center gap-2 px-3">
        <GlassButton
          tone="light"
          onClick={onBack ?? (() => nav(-1))}
          aria-label="Back"
        >
          <ChevronLeft size={21} />
        </GlassButton>
        {title && (
          <p className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold tracking-tight text-fg">
            {title}
          </p>
        )}
        <div className={cn('flex items-center gap-2', !title && 'ml-auto')}>{right}</div>
      </div>
    </div>
  );
}

export default Screen;
