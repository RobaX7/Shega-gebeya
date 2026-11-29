import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Bento info tile: tiny icon + label on top, value underneath.
 * Used for delivery / returns / rating / stock style facts.
 */
export default function InfoTile({
  icon, label, value, tone = 'neutral', className, onClick
}: {
  icon?: ReactNode;
  label: string;
  value: string;
  tone?: 'neutral' | 'ok' | 'warn' | 'danger';
  className?: string;
  onClick?: () => void;
}) {
  const toneClass =
    tone === 'ok' ? 'text-ok'
    : tone === 'warn' ? 'text-warn'
    : tone === 'danger' ? 'text-danger'
    : 'text-fg';

  const Tag = onClick ? 'button' : 'div';

  return (
    <Tag
      onClick={onClick}
      className={cn(
        'min-w-0 flex-1 rounded-tile bg-surface2 px-3 py-2.5 text-left',
        onClick && 'press',
        className
      )}
    >
      <span className="flex items-center gap-1 text-[11px] font-medium leading-none text-muted">
        {icon}
        <span className="truncate">{label}</span>
      </span>
      <span className={cn('mt-1.5 block truncate text-[13px] font-semibold tracking-tight', toneClass)}>
        {value}
      </span>
    </Tag>
  );
}
