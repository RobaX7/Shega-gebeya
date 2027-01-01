import { Link } from 'react-router-dom';
import { ArrowRight, Send, ShieldCheck, PackageCheck } from 'lucide-react';

const STEPS = [
  { icon: Send, title: 'Send offer', body: 'Agree on the price in chat.' },
  { icon: ShieldCheck, title: 'Pay into escrow', body: 'Your money is held safely.' },
  { icon: PackageCheck, title: 'Get it', body: 'Confirm, then the seller is paid.' }
];

/**
 * "Make a safe deal" feature card. Describes only the real flow: an offer in
 * chat, money held in escrow, then release after the buyer confirms.
 */
export default function SafeDealCard() {
  return (
    <section className="relative isolate overflow-hidden rounded-[24px] border border-accent/20 bg-surface p-4 desk:p-6">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(120deg, rgb(var(--brand) / 0.14) 0%, rgb(var(--brand) / 0.05) 42%, transparent 78%)'
        }}
      />
      <div className="relative z-10 flex flex-col gap-3 desk:flex-row desk:items-center desk:justify-between desk:gap-6">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/12 px-2.5 py-1 text-[11.5px] font-semibold text-accent">
            <ShieldCheck size={13} strokeWidth={2.2} /> Escrow protected
          </span>
          <h2 className="mt-2 text-[19px] font-bold leading-tight tracking-tight text-fg desk:text-[24px]">
            Make a safe deal
          </h2>
          <p className="mt-1 max-w-[58ch] text-[12.5px] leading-relaxed text-muted desk:text-[14px]">
            Send an offer, pay into escrow, and get your item before the seller is paid.
          </p>
        </div>
        <Link
          to="/deals?new=deal"
          className="press inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-solid px-5 text-[14px] font-semibold text-onbrand shadow-[0_8px_20px_-10px_rgb(var(--brand-solid)/0.8)] transition-transform duration-200 hover:-translate-y-0.5"
        >
          Start a deal <ArrowRight size={15} />
        </Link>
      </div>

      <ol className="relative z-10 mt-4 grid grid-cols-3 gap-2 desk:mt-5 desk:gap-3">
        {STEPS.map((s, i) => (
          <li
            key={s.title}
            className="flex flex-col items-center gap-1.5 rounded-[16px] border border-edge bg-surface/80 px-2 py-3 text-center desk:flex-row desk:items-center desk:gap-3 desk:rounded-[18px] desk:px-4 desk:py-3.5 desk:text-left"
          >
            <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent/12 text-accent desk:h-10 desk:w-10">
              <s.icon size={17} strokeWidth={2.1} />
              <span className="tnum absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-solid text-[9px] font-bold text-onbrand ring-2 ring-surface">
                {i + 1}
              </span>
            </span>
            <span className="min-w-0">
              <span className="block text-[12px] font-semibold leading-tight text-fg desk:text-[14px]">{s.title}</span>
              <span className="mt-0.5 block text-[10.5px] leading-snug text-muted desk:text-[12.5px]">{s.body}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
