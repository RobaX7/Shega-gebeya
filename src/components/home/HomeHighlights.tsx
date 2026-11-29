import { ShieldCheck, Wallet, Zap, MessageCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const items: { icon: LucideIcon; label: string; value: string }[] = [
  { icon: Zap, label: 'Delivery', value: 'Instant' },
  { icon: ShieldCheck, label: 'Escrow', value: 'Protected' },
  { icon: Wallet, label: 'Pay with', value: 'Telebirr · CBE' },
  { icon: MessageCircle, label: 'Support', value: 'Chat sellers' }
];

/** Bento trust tiles: tiny icon + label, value underneath. */
export default function HomeHighlights() {
  return (
    <section aria-label="Why shop here" className="mt-5 px-4">
      <div className="grid grid-cols-2 gap-2.5">
        {items.map(({ icon: Icon, label, value }) => (
          <div key={label} className="rounded-tile bg-surface p-3.5 shadow-soft">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-accent/10 text-accent">
              <Icon size={15} strokeWidth={2.2} />
            </span>
            <p className="mt-2.5 text-[11px] font-medium text-muted">{label}</p>
            <p className="text-[13.5px] font-semibold tracking-tight text-fg">{value}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
