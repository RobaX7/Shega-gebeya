import { cn } from '@/lib/utils';

export interface SegmentItem<T extends string = string> {
  key: T;
  label: string;
  count?: number;
}

/** Scrollable pill tabs. Active pill slides on the surface track. */
export default function Segmented<T extends string>({
  items, value, onChange, className
}: {
  items: SegmentItem<T>[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cn('-mx-4 overflow-x-auto px-4 no-scrollbar', className)}>
      <div className="inline-flex items-center gap-1 rounded-full bg-surface2 p-1">
        {items.map((item) => {
          const active = item.key === value;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onChange(item.key)}
              aria-pressed={active}
              className={cn(
                'press h-9 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold transition-colors duration-200',
                active ? 'bg-surface text-fg shadow-soft' : 'text-muted'
              )}
            >
              {item.label}
              {typeof item.count === 'number' && (
                <span className={cn('ml-1.5 tnum text-[11px]', active ? 'text-muted' : 'text-faint')}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
