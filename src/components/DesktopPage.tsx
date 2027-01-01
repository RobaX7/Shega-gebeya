import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Shared desktop (>=1024px) page frame: 1200px container, 34px page title,
 * optional subtitle and right-side actions. The caller's own mobile markup
 * stays hidden on desktop via `desk:hidden`.
 */
export default function DesktopPage({
  title,
  subtitle,
  actions,
  children,
  className,
  contentClassName
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <div className={cn('hidden desk:block', className)}>
      <div className="d-page px-6 pb-20 pt-8">
        <header className="mb-6 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="d-title">{title}</h1>
            {subtitle ? <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
        <div className={contentClassName}>{children}</div>
      </div>
    </div>
  );
}
