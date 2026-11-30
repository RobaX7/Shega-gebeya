import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

/**
 * The brand banner carousel — the original "Shop Smarter. Live Better."
 * artwork, restyled into the new system: 28px radius, soft shadow, no heavy
 * block behind it, pagination as small pills. Native scroll-snap gives the
 * swipe for free; a timer advances it while nobody is touching it.
 */
const SLIDES = [
  { src: '/hero-1-shop.webp', to: '/categories', label: 'Shop smarter, live better' },
  { src: '/hero-2-etb.webp', to: '/search', label: 'Pay with ETB for international subscriptions' },
  { src: '/hero-3-track.webp', to: '/orders', label: 'Track your orders and get fast support' }
];

export default function HeroBanner() {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      const track = trackRef.current;
      if (!track) return;
      const current = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      const next = (current + 1) % SLIDES.length;
      track.scrollTo({ left: next * track.clientWidth, behavior: 'smooth' });
    }, 5200);
    return () => window.clearInterval(id);
  }, [paused]);

  const goTo = (i: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' });
  };

  return (
    <section aria-label="Featured" className="mt-4 px-4">
      <div className="relative">
        <div
          ref={trackRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
            const clamped = Math.min(SLIDES.length - 1, Math.max(0, i));
            if (clamped !== index) setIndex(clamped);
          }}
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
          onPointerLeave={() => setPaused(false)}
          className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-bento shadow-soft"
        >
          {SLIDES.map((s) => (
            <Link
              key={s.src}
              to={s.to}
              className="relative aspect-[2/1] w-full shrink-0 snap-center overflow-hidden bg-brand2"
              aria-label={s.label}
            >
              <img
                src={s.src}
                alt={s.label}
                draggable={false}
                className="h-full w-full object-cover"
              />
            </Link>
          ))}
        </div>

        {/* Pagination: small pills, one per slide. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex items-center justify-center gap-1.5">
          {SLIDES.map((s, i) => (
            <button
              key={s.src}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`Go to banner ${i + 1}`}
              aria-current={i === index}
              className={cn(
                'pointer-events-auto h-1.5 rounded-full transition-all duration-300',
                i === index ? 'w-5 bg-white' : 'w-1.5 bg-white/60'
              )}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
