import { Link } from 'react-router-dom';
import { ArrowRight, ShoppingCart, Wallet, ShieldCheck, Zap, Headphones, Heart } from 'lucide-react';

const TRUST = [
  { icon: ShieldCheck, a: 'Secure & Reliable', b: 'Transactions' },
  { icon: Zap, a: 'Fast & Easy', b: 'Ordering' },
  { icon: Headphones, a: '24/7 Customer', b: 'Support' },
  { icon: Heart, a: 'Supporting', b: 'Local Business' }
];

/** Desktop-only hero (>=1024px). Photo is /public/hero-banner.jpg; all text and buttons are live HTML. */
export default function DesktopHero(_props: { thumbs?: string[] }) {
  return (
    <section
      className="hidden lg:block relative overflow-hidden rounded-3xl text-white shadow-[0_20px_50px_-20px_rgba(1,40,25,0.6)] h-[clamp(300px,27vw,370px)]"
      style={{ background: 'linear-gradient(90deg,#011a15 0%,#012a1e 42%,#07522b 100%)' }}
    >
      {/* photo, fades into the green on its left edge */}
      <img
        src="/hero-banner.jpg"
        alt=""
        className="absolute right-0 top-0 h-full w-auto max-w-none select-none pointer-events-none"
        style={{
          WebkitMaskImage: 'linear-gradient(90deg,transparent 0%,#000 26%)',
          maskImage: 'linear-gradient(90deg,transparent 0%,#000 26%)'
        }}
      />

      <div className="relative z-10 h-full flex flex-col justify-between pl-[3.2%] pr-6 py-[2.2%]">
        <div>
          <h1 className="text-[clamp(28px,3.2vw,52px)] leading-[1.08] font-extrabold tracking-tight max-w-[62%]">
            Digital marketplace for
            <br />
            <span className="relative inline-block text-[#f5b400]">
              a better
              <svg viewBox="0 0 220 10" className="absolute left-0 -bottom-1 w-full" fill="none" preserveAspectRatio="none">
                <path d="M2 7 C 60 1, 150 1, 218 5" stroke="#f5b400" strokeWidth="3" strokeLinecap="round" />
              </svg>
            </span>{' '}
            Ethiopia.
          </h1>
          <p className="mt-[1.2%] text-[clamp(14px,1.45vw,21px)] text-white/85">Buy, sell, and grow — all in one place.</p>

          <div className="mt-[2.2%] flex items-center gap-4">
            <Link
              to="/categories"
              className="h-[clamp(44px,3.9vw,56px)] px-[clamp(20px,2vw,30px)] rounded-full bg-[#f5b400] text-[#12301f] font-bold text-[clamp(14px,1.2vw,17px)] flex items-center gap-2.5 hover:brightness-105 hover:-translate-y-0.5 transition shadow-[0_10px_24px_-8px_rgba(245,180,0,0.7)]"
            >
              <ShoppingCart size={19} strokeWidth={2.4} /> Browse Categories <ArrowRight size={18} />
            </Link>
            <Link
              to="/wallet"
              className="h-[clamp(44px,3.9vw,56px)] px-[clamp(20px,2vw,28px)] rounded-full border border-[#f5b400]/60 bg-[#07391f]/70 text-white font-semibold text-[clamp(14px,1.2vw,17px)] flex items-center gap-2.5 hover:bg-[#0a4a29] hover:-translate-y-0.5 transition"
            >
              <Wallet size={19} /> Top up Wallet
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-y-2 max-w-[66%]">
          {TRUST.map(({ icon: Icon, a, b }, i) => (
            <div key={a} className={`flex items-center gap-3 pr-[clamp(10px,1.6vw,26px)] ${i > 0 ? 'pl-[clamp(10px,1.6vw,26px)] border-l border-white/20' : ''}`}>
              <Icon size={26} className="text-[#f5b400] shrink-0" strokeWidth={2} />
              <span className="text-[clamp(11px,0.95vw,14px)] leading-tight text-white/90">
                {a}
                <br />
                {b}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
