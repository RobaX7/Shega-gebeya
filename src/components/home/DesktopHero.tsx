import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShoppingBag, Wallet } from 'lucide-react';
import { DEFAULT_DESKTOP_IMAGE, useHeroSlides } from '@/lib/heroes';

/**
 * Desktop hero (>=1024px): 360px tall, photo on the right shown whole (no
 * crop), live HTML copy on the left, two pill buttons side by side. The admin
 * changes the photo in Admin → Hero images; the built-in photo shows until then.
 */
export default function DesktopHero() {
  const { slides: custom, loading } = useHeroSlides('desktop');
  const customSrc = custom?.[0]?.src ?? null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [customSrc]);

  // While the first fetch runs, show the field only, never the built-in photo,
  // so an old image does not flash before the admin's image appears.
  const waiting = loading && custom === null;
  const src = waiting ? null : !failed && customSrc ? customSrc : DEFAULT_DESKTOP_IMAGE;

  return (
    <section className="relative isolate hidden h-[360px] overflow-hidden rounded-[20px] bg-[#0B1712] text-white desk:block">
      {src && (
        <img
          src={src}
          onError={() => setFailed(true)}
          alt=""
          loading="eager"
          decoding="async"
          draggable={false}
          className="pointer-events-none absolute inset-y-0 right-0 h-full w-auto max-w-[68%] select-none object-contain object-right"
        />
      )}
      {/* Fade the photo's left edge into the dark field so the copy stays readable. */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg,#0B1712 0%,#0B1712 34%,rgba(11,23,18,0.88) 42%,rgba(11,23,18,0) 58%)'
        }}
      />

      <div className="relative z-10 flex h-full flex-col justify-center gap-6 px-12 xl:px-14">
        <div className="max-w-[46%]">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[13px] font-medium text-white/85">
            Global digital marketplace
          </span>

          <h1 className="mt-4 text-[44px] font-bold leading-[1.06] tracking-[-0.03em]">
            Everything digital.
            <br />
            Delivered in minutes.
          </h1>

          <p className="mt-3 max-w-[46ch] text-[15px] leading-relaxed text-white/70">
            AI tools, game top-ups, subscriptions and seller services. Pay with Telebirr or CBE.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            to="/categories"
            className="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full bg-[#14803C] px-6 text-[15px] font-semibold text-white transition-transform duration-200 hover:-translate-y-0.5"
          >
            <ShoppingBag size={17} strokeWidth={2.2} />
            Browse marketplace
            <ArrowRight size={16} />
          </Link>
          <Link
            to="/wallet"
            className="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full border border-white/25 bg-white/[0.06] px-5 text-[15px] font-semibold text-white transition-transform duration-200 hover:-translate-y-0.5 hover:bg-white/[0.12]"
          >
            <Wallet size={17} />
            Top up wallet
          </Link>
        </div>
      </div>
    </section>
  );
}
