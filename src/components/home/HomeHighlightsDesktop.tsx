import { Zap, ShieldCheck, CreditCard, Headset } from 'lucide-react';
import { cn } from '@/lib/utils';

const ITEMS = [
  { title: 'Instant delivery', sub: 'Files arrive right after payment.', icon: Zap },
  { title: 'Escrow protected', sub: 'Money is safe until delivery.', icon: ShieldCheck },
  { title: 'Telebirr and CBE', sub: 'Top up the way you pay.', icon: CreditCard },
  { title: 'Order support', sub: 'Talk to support from the order.', icon: Headset }
];

/**
 * Desktop trust strip: ONE row of 4 items, 72px high, each with an icon.
 */
export default function HomeHighlightsDesktop() {
  return (
    <section
      aria-label="Why shop here"
      className="grid h-[72px] grid-cols-4 items-center rounded-[20px] border border-edge bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      {ITEMS.map((it, i) => (
        <div
          key={it.title}
          className={cn('flex h-full min-w-0 items-center gap-3 px-5', i > 0 && 'border-l border-edge')}
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
            <it.icon size={17} strokeWidth={2} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold leading-tight text-fg">{it.title}</span>
            <span className="mt-0.5 block truncate text-[13px] leading-tight text-muted">{it.sub}</span>
          </span>
        </div>
      ))}
    </section>
  );
}
