import { cn } from '@/lib/utils';

const ITEMS = [
  { title: 'Instant delivery', sub: 'Digital goods arrive right after payment.' },
  { title: 'Escrow protected', sub: 'Money stays safe until the order is done.' },
  { title: 'Telebirr and CBE', sub: 'Top up with the methods you already use.' },
  { title: 'Order support', sub: 'Talk to support straight from the order.' }
];

/**
 * Desktop trust strip: one flat hairline panel, four text columns split by
 * hairlines. No icons, no coloured tiles — the same calm tone as mobile.
 */
export default function HomeHighlightsDesktop() {
  return (
    <section
      aria-label="Why shop here"
      className="mt-4 grid grid-cols-4 rounded-[20px] border border-hairline/[0.06] bg-surface py-4"
    >
      {ITEMS.map((it, i) => (
        <div key={it.title} className={cn('px-5', i > 0 && 'border-l border-hairline/[0.06]')}>
          <p className="text-[13.5px] font-semibold leading-tight tracking-tight text-fg">{it.title}</p>
          <p className="mt-0.5 text-[12px] leading-snug text-muted">{it.sub}</p>
        </div>
      ))}
    </section>
  );
}
