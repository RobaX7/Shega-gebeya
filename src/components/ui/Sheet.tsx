import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Bottom sheet with a drag handle. Closes on backdrop tap / Escape.
 * Slides up with the spring curve; body scroll is locked while open.
 */
export default function Sheet({
  open, onClose, title, children, footer, className
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    // Height follows the visible area, so a sheet with a text field stays above
    // the keyboard instead of being covered by it.
    <div
      className="fixed inset-x-0 top-0 z-[60] flex items-end justify-center"
      style={{ height: 'var(--app-height, 100dvh)' }}
    >
      <div className="fade-in absolute inset-0 bg-scrim/55" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'sheet-in relative w-full max-w-lg rounded-t-[28px] bg-surface px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-2.5 shadow-float',
          className
        )}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-surface3" />
        {title && (
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-[19px] font-semibold tracking-tight text-fg">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="press grid h-9 w-9 place-items-center rounded-full bg-surface2 text-muted"
            >
              <X size={17} />
            </button>
          </div>
        )}
        <div className="max-h-[min(70vh,calc(var(--app-height,100dvh)-72px))] overflow-y-auto overscroll-contain">
          {children}
        </div>
        {footer && <div className="mt-4">{footer}</div>}
      </div>
    </div>
  );
}
