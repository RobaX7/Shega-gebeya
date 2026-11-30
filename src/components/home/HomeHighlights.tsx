import { ShieldCheck, Wallet, Zap, MessageCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const items: { icon: LucideIcon; label: string }[] = [
  { icon: Zap, label: 'Instant delivery' },
  { icon: ShieldCheck, label: 'Escrow protected' },
  { icon: Wallet, label: 'Telebirr · CBE' },
  { icon: MessageCircle, label: '24h support' }
];

/**
 * A single slim trust strip — four compact icon + label items in one row.
 * On very narrow phones it scrolls sideways instead of wrapping into a grid.
 */
export default function HomeHighlights() {
  return (
    <section aria-label="Why shop here" className="mt-6 px-4">
      <div className="-mx-4 overflow-x-auto px-4 no-scrollbar">
        <div className="flex items-center gap-2">
          {items.map(({ icon: Icon, label }) => (
            <span
              key={label}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-surface pl-1.5 pr-3.5 text-[11.5px] font-medium text-muted shadow-soft ring-1 ring-inset ring-hairline/[0.06]"
            >
              <span className="grid h-6 w-6 place-items-center rounded-full bg-accent/12 text-accent">
                <Icon size={13} strokeWidth={2.2} />
              </span>
              {label}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
