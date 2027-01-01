import { Link } from 'react-router-dom';
import { ArrowRight, Store, BadgePercent, Landmark } from 'lucide-react';

const BENEFITS = [
  { icon: Store, label: 'Your own storefront' },
  { icon: BadgePercent, label: 'Keep 90% of each sale' },
  { icon: Landmark, label: 'Payout to Telebirr or bank' }
];

/** Simple storefront illustration, token colours so it fits light and dark. */
function SellArt() {
  return (
    <svg viewBox="0 0 280 190" className="h-[190px] w-[280px] shrink-0" aria-hidden="true">
      <circle cx="150" cy="96" r="86" fill="rgb(var(--brand))" opacity="0.10" />
      <circle cx="236" cy="40" r="22" fill="rgb(var(--brand))" opacity="0.14" />
      {/* Storefront — fixed light fills so it reads on light and dark cards */}
      <rect x="68" y="68" width="126" height="96" rx="16" fill="#EAF6EE" stroke="#1F8A4C" strokeOpacity="0.28" strokeWidth="2" />
      <path d="M58 72 L74 38 H188 L204 72 Z" fill="#2EBD6B" />
      <path d="M74 72 H204" stroke="#EAF6EE" strokeOpacity="0.6" strokeWidth="2" strokeDasharray="8 8" />
      <rect x="86" y="88" width="40" height="42" rx="8" fill="#BFE5CC" />
      <rect x="138" y="88" width="42" height="62" rx="8" fill="#8CD3A6" />
      <circle cx="171" cy="120" r="3" fill="#EAF6EE" />
      <rect x="86" y="142" width="92" height="8" rx="4" fill="#1F8A4C" opacity="0.14" />
      {/* Floating order card */}
      <rect x="180" y="100" width="84" height="58" rx="14" fill="#FFFFFF" stroke="#1F8A4C" strokeOpacity="0.3" strokeWidth="2" />
      <circle cx="202" cy="129" r="12" fill="#2EBD6B" />
      <path d="M196.5 129.5 L200.5 133.5 L208 125.5" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="220" y="118" width="32" height="7" rx="3.5" fill="#1D1D1F" opacity="0.22" />
      <rect x="220" y="131" width="22" height="6" rx="3" fill="#1D1D1F" opacity="0.12" />
      {/* Coin */}
      <circle cx="58" cy="142" r="20" fill="#F6C64A" />
      <circle cx="58" cy="142" r="14" fill="none" stroke="#D9A520" strokeWidth="2.5" />
      <path d="M58 132 V152 M53 138 H63 M53 146 H63" stroke="#8A6206" strokeWidth="2.6" strokeLinecap="round" />
      {/* Sparkles */}
      <path d="M236 78 L239 86 L247 89 L239 92 L236 100 L233 92 L225 89 L233 86 Z" fill="rgb(var(--brand))" opacity="0.55" />
      <path d="M36 62 L38 68 L44 70 L38 72 L36 78 L34 72 L28 70 L34 68 Z" fill="rgb(var(--brand))" opacity="0.4" />
    </svg>
  );
}

/** "Have something to sell" card: soft green gradient, benefits, illustration. */
export default function SellCard() {
  return (
    <section
      aria-label="Sell on MelaSeek"
      className="relative isolate overflow-hidden rounded-[24px] border border-accent/20 p-1"
      style={{
        background:
          'linear-gradient(135deg, rgb(var(--brand) / 0.16) 0%, rgb(var(--brand) / 0.06) 46%, rgb(var(--surface)) 100%)'
      }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full"
        style={{ background: 'radial-gradient(circle, rgb(var(--brand) / 0.18) 0%, transparent 68%)' }}
      />
      <div className="relative z-10 flex flex-col gap-5 p-5 desk:flex-row desk:items-center desk:justify-between desk:gap-10 desk:p-9">
        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-surface/70 px-3 py-1 text-[12px] font-semibold text-accent">
            <Store size={13} strokeWidth={2.2} /> Seller storefront
          </span>
          <h2 className="mt-3 text-[22px] font-bold leading-tight tracking-tight text-fg desk:text-[30px]">
            Have something to sell?
          </h2>
          <p className="mt-1.5 max-w-[52ch] text-[13.5px] leading-relaxed text-muted desk:text-[15px]">
            Open your shop and keep 90% of every sale. No monthly fee.
          </p>

          <ul className="mt-4 flex flex-col gap-2 desk:flex-row desk:flex-wrap desk:items-center desk:gap-x-6 desk:gap-y-2">
            {BENEFITS.map((b) => (
              <li key={b.label} className="flex items-center gap-2 text-[12.5px] font-medium text-fg desk:text-[13.5px]">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface/85 text-accent shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                  <b.icon size={16} strokeWidth={2} />
                </span>
                <span>{b.label}</span>
              </li>
            ))}
          </ul>

          <Link
            to="/become-seller"
            className="press mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand shadow-[0_8px_20px_-10px_rgb(var(--brand-solid)/0.8)] transition-transform duration-200 hover:-translate-y-0.5"
          >
            Become a seller <ArrowRight size={16} />
          </Link>
        </div>

        <div className="hidden shrink-0 desk:block">
          <SellArt />
        </div>
        <div className="flex justify-center desk:hidden">
          <div className="scale-90 origin-top -my-4">
            <SellArt />
          </div>
        </div>
      </div>
    </section>
  );
}
