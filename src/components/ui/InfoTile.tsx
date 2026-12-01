import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Info tile: a plain bordered tile with a small grey label and a bold value.
 * Text only — no decorative icons.
 */
export default function InfoTile({
  label, value, tone = 'neutral', className, onClick
}: {
  /** Accepted for compatibility; decorative icons are not rendered. */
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
        'min-w-0 flex-1 rounded-tile border border-hairline/[0.08] px-3 py-2.5 text-left',
        onClick && 'press',
        className
      )}
    >
      <span className="block truncate text-[11px] font-medium leading-none text-muted">{label}</span>
      <span className={cn('mt-1.5 block truncate text-[13px] font-semibold tracking-tight', toneClass)}>
        {value}
      </span>
    </Tag>
  );
}
