import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShoppingBag, Wallet } from 'lucide-react';
import { DEFAULT_DESKTOP_IMAGE, useHeroSlides } from '@/lib/heroes';

/**
 * Desktop hero (>=1024px): the hero photo on the right, live HTML copy on the
 * dark green field on the left. The admin changes the photo in Admin → Hero
 * images; the built-in photo shows until then.
 */
export default function DesktopHero() {
  const { slides: custom, loading } = useHeroSlides('desktop');
  const customSrc = custom?.[0]?.src ?? null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [customSrc]);

  // While the first fetch runs, show the green field only, never the built-in
  // photo, so an old image does not flash before the admin's image appears.
  const waiting = loading && custom === null;
  const src = waiting ? null : !failed && customSrc ? customSrc : DEFAULT_DESKTOP_IMAGE;

  return (
    <section className="relative isolate hidden h-[clamp(340px,30vw,440px)] overflow-hidden rounded-[32px] bg-[#04140e] text-white shadow-[0_28px_70px_-40px_rgba(4,44,28,0.9)] lg:block">
      {src && (
        <img
          src={src}
          onError={() => setFailed(true)}
          alt=""
          width={800}
          height={440}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          draggable={false}
          className="pointer-events-none absolute inset-y-0 right-0 h-full w-auto max-w-none select-none"
        />
      )}
      {/* Fade the photo's left edge into the dark green so the text stays readable. */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg,#04140e 0%,#04140e 30%,rgba(4,20,14,0.86) 40%,rgba(4,20,14,0) 56%)'
        }}
      />
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#04140e]/80 to-transparent" />

      <div className="relative z-10 flex h-full flex-col justify-between px-12 py-10 xl:px-14">
        <div className="max-w-[42%]">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-white/80 backdrop-blur">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#f5b400] opacity-70" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#f5b400]" />
            </span>
            Global digital marketplace
          </span>

          <h1 className="mt-3 text-[clamp(32px,3.4vw,50px)] font-extrabold leading-[1.04] tracking-[-0.03em]">
            Everything digital.
            <br />
            <span className="bg-gradient-to-r from-[#f5b400] via-[#ffd766] to-[#b3e5c6] bg-clip-text text-transparent">
              Delivered instantly.
            </span>
          </h1>

          <p className="mt-3 max-w-[44ch] text-[15px] leading-relaxed text-white/70">
            AI tools, game top-ups, subscriptions and seller services — instant delivery,
            paid with Telebirr or CBE.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            to="/categories"
            className="group inline-flex h-[48px] items-center gap-2 whitespace-nowrap rounded-full bg-[#f5b400] px-6 text-[14px] font-bold text-[#10331f] shadow-[0_14px_30px_-14px_rgba(245,180,0,0.85)] transition hover:-translate-y-0.5 hover:brightness-105"
          >
            <ShoppingBag size={17} strokeWidth={2.4} />
            Browse marketplace
            <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link
            to="/wallet"
            className="inline-flex h-[48px] items-center gap-2 whitespace-nowrap rounded-full border border-white/20 bg-white/[0.06] px-5 text-[14px] font-semibold text-white backdrop-blur transition hover:-translate-y-0.5 hover:bg-white/[0.12]"
          >
            <Wallet size={17} />
            Top up wallet
          </Link>
        </div>
      </div>
    </section>
  );
}
