import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Empty / error / offline state: soft icon chip, two-tone copy, one action. */
export default function EmptyState({
  icon, title, body, action, className, tone = 'neutral'
}: {
  icon: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
  className?: string;
  tone?: 'neutral' | 'danger';
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-14 text-center', className)}>
      <div
        className={cn(
          'grid h-16 w-16 place-items-center rounded-[22px]',
          tone === 'danger' ? 'bg-danger/10 text-danger' : 'bg-surface2 text-muted'
        )}
      >
        {icon}
      </div>
      <h2 className="mt-4 text-[19px] font-semibold tracking-tight text-fg">{title}</h2>
      {body && <p className="mt-1.5 max-w-[34ch] text-[14px] leading-relaxed text-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
