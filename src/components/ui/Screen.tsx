import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import GlassButton from './GlassButton';

/** Page shell: warm canvas, 16px gutters, room for the floating nav. */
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
        setScrolled(window.scrollY > offset);
        raf = 0;
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [offset]);
  return scrolled;
}

/**
 * Two-tone screen title: line 1 dark, line 2 muted grey.
 * `title` is the dark line, `muted` the grey one.
 */
export function PageTitle({
  title, muted, eyebrow, right, className
}: {
  title: string;
  muted?: string;
  eyebrow?: string;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-4 pt-2', className)}>
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{eyebrow}</p>
        )}
        <h1 className="text-[30px] font-light leading-[1.08] tracking-tighter text-fg">{title}</h1>
        {muted && <p className="text-[30px] font-light leading-[1.08] tracking-tighter text-faint">{muted}</p>}
      </div>
      {right}
    </div>
  );
}

/** Section header with a small action on the right. */
export function SectionHead({
  title, caption, action, className
}: {
  title: string;
  caption?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-3 flex items-end justify-between gap-3 px-4', className)}>
      <div className="min-w-0">
        {caption && <p className="mb-0.5 text-[11px] font-medium uppercase tracking-[0.14em] text-faint">{caption}</p>}
        <h2 className="truncate text-[20px] font-semibold tracking-tight text-fg">{title}</h2>
      </div>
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
          tone={scrolled || !transparentAtTop ? 'light' : 'light'}
          onClick={onBack ?? (() => nav(-1))}
          aria-label="Back"
        >
          <ChevronLeft size={21} />
        </GlassButton>
        {title && (
          <p className={cn('min-w-0 flex-1 truncate text-center text-[15px] font-semibold tracking-tight', scrolled ? 'text-fg' : 'text-fg')}>
            {title}
          </p>
        )}
        <div className={cn('flex items-center gap-2', !title && 'ml-auto')}>{right}</div>
      </div>
    </div>
  );
}

export default Screen;
