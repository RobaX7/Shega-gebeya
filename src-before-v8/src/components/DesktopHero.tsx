import { Link } from 'react-router-dom';
import { ArrowRight, Wallet } from 'lucide-react';

/** Desktop-only hero. Uses real product thumbnails, nothing invented. */
export default function DesktopHero({ thumbs }: { thumbs: string[] }) {
  const tiles = thumbs.slice(0, 4);
  const tilt = ['-rotate-6 translate-y-3', 'rotate-3 -translate-y-3', '-rotate-3 translate-y-4', 'rotate-6 -translate-y-2'];

  return (
    <section className="hidden lg:flex relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-100 via-brand-50 to-white border border-brand-200 text-ink-900 px-12 py-11 items-center justify-between">
      <div className="absolute -right-20 -top-24 w-96 h-96 rounded-full bg-brand-300/40 blur-3xl" />

      <div className="relative max-w-3xl">
        <h1 className="text-[44px] leading-[1.08] font-extrabold tracking-tight">
          Digital subscriptions and boosts, paid from your wallet.
        </h1>
        <p className="mt-4 text-[17px] text-ink-500 leading-relaxed max-w-2xl">
          Pick a product, check out in seconds, and follow every order in My Products.
        </p>
        <div className="mt-7 flex items-center gap-3">
          <Link to="/categories" className="h-12 px-6 rounded-full bg-brand-600 text-white font-bold text-[15px] flex items-center gap-2 hover:bg-brand-700 transition shadow-md">
            Browse categories <ArrowRight size={16} />
          </Link>
          <Link to="/wallet" className="h-12 px-6 rounded-full bg-blue-600 text-white font-semibold text-[15px] flex items-center gap-2 hover:bg-blue-700 transition shadow-md">
            <Wallet size={16} /> Top up wallet
          </Link>
        </div>
      </div>

      {tiles.length > 0 && (
        <div className="relative hidden xl:flex items-center -space-x-5 pr-6">
          {tiles.map((src, i) => (
            <img
              key={i}
              src={src}
              alt=""
              className={`w-36 h-36 rounded-3xl object-cover bg-ink-900 ring-4 ring-white shadow-apple-lg ${tilt[i % tilt.length]}`}
            />
          ))}
        </div>
      )}
    </section>
  );
}
