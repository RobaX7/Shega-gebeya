import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

// Full-bleed banner slides (2:1). Change `to` to point a banner anywhere.
const SLIDES = [
  { img: '/hero-1-shop.webp', to: '/categories', alt: 'Shop Smarter. Live Better. Discover amazing products at the best prices. Shop now' },
  { img: '/hero-2-etb.webp', to: '/wallet', alt: 'Pay with ETB for international subscriptions. Use Ethiopian Birr and enjoy your favorite services worldwide' },
  { img: '/hero-3-track.webp', to: '/orders', alt: 'Track your orders and get fast support, 24/7' }
];
const AUTOPLAY_MS = 5000;

/** Phone-only promo carousel (hidden on desktop, where DesktopHero is used). Swipe, tap dots, or let it autoplay. */
export default function MobileHero() {
  const ref = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const [idx, setIdx] = useState(0);

  const go = (i: number) => {
    const el = ref.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };
  const onScroll = () => {
    const el = ref.current;
    if (el && el.clientWidth) setIdx(Math.round(el.scrollLeft / el.clientWidth));
  };

  // Gentle autoplay. Stops for good once the person touches it; off for reduced-motion users.
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => {
      const el = ref.current;
      if (!el || touched.current || document.hidden) return;
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % SLIDES.length;
      el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
    }, AUTOPLAY_MS);
    return () => clearInterval(t);
  }, []);

  return (
    <section className="lg:hidden relative" aria-roledescription="carousel" aria-label="Promotions">
      <div
        ref={ref}
        onScroll={onScroll}
        onPointerDown={() => { touched.current = true; }}
        className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar rounded-[28px] shadow-[0_12px_28px_-14px_rgba(6,58,36,0.55)] bg-[#0b4a2c]"
      >
        {SLIDES.map((s, i) => (
          <Link
            key={s.to}
            to={s.to}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${SLIDES.length}`}
            tabIndex={i === idx ? 0 : -1}
            className="relative block shrink-0 w-full snap-center aspect-[2/1] overflow-hidden rounded-[28px] active:opacity-95"
          >
            <img src={s.img} alt={s.alt} draggable={false} decoding="async" className="block w-full h-full object-cover select-none" />
          </Link>
        ))}
      </div>

      {/* dots sit under the card so they never cover the banner artwork */}
      <div className="flex items-center justify-center mt-1.5">
        {SLIDES.map((s, i) => (
          <button
            key={s.to}
            type="button"
            onClick={() => { touched.current = true; go(i); }}
            aria-label={`Go to slide ${i + 1}`}
            aria-current={i === idx}
            className="h-6 px-[5px] flex items-center"
          >
            <span className={`block h-2 rounded-full transition-all duration-300 ${i === idx ? 'w-5 bg-[#f38806]' : 'w-2 bg-[#c3c7c4]'}`} />
          </button>
        ))}
      </div>
    </section>
  );
}
