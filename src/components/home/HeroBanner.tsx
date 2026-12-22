import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { DEFAULT_MOBILE_SLIDES, useHeroSlides } from '@/lib/heroes';

/**
 * The brand banner carousel. The admin changes the slides in Admin → Hero
 * images; until then the built-in artwork shows. The frame is a 190px band
 * with a 20px radius, no shadow, no coloured block behind it, so the first
 * product cards are visible without scrolling.
 */
export default function HeroBanner() {
  const { slides: custom, loading } = useHeroSlides('mobile');
  // While the first fetch runs, show a quiet placeholder, not the built-in art.
  const slides = custom ?? (loading ? null : DEFAULT_MOBILE_SLIDES);
  const count = slides?.length ?? 0;
  const signature = (slides ?? []).map((s) => s.src).join('|');

  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  // A new set of slides starts from the first one.
  useEffect(() => {
    setIndex(0);
    trackRef.current?.scrollTo({ left: 0 });
  }, [signature]);

  useEffect(() => {
    if (paused || count < 2) return;
    const id = window.setInterval(() => {
      const track = trackRef.current;
      if (!track) return;
      const current = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      const next = (current + 1) % count;
      track.scrollTo({ left: next * track.clientWidth, behavior: 'smooth' });
    }, 5200);
    return () => window.clearInterval(id);
  }, [paused, count]);

  const goTo = (i: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' });
  };

  if (slides === null) {
    return (
      <section aria-label="Featured" className="mt-4 px-5">
        <div className="h-[190px] w-full rounded-[20px] bg-surface2" />
      </section>
    );
  }

  // The admin removed or hid every phone slide: show no hero band.
  if (count === 0) return null;

  return (
    <section aria-label="Featured" className="mt-4 px-5">
      <div className="relative">
        <div
          ref={trackRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
            const clamped = Math.min(count - 1, Math.max(0, i));
            if (clamped !== index) setIndex(clamped);
          }}
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
          onPointerLeave={() => setPaused(false)}
          className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-[20px]"
        >
          {slides.map((s, i) => (
            <Link
              key={`${s.src}-${i}`}
              to={s.to}
              className="relative h-[190px] w-full shrink-0 snap-center overflow-hidden bg-surface2"
              aria-label={s.label || `Banner ${i + 1}`}
            >
              <img
                src={s.src}
                alt={s.label || `Banner ${i + 1}`}
                width={1200}
                height={380}
                loading={i === 0 ? 'eager' : 'lazy'}
                decoding="async"
                draggable={false}
                className="h-full w-full object-cover"
              />
            </Link>
          ))}
        </div>

        {/* Pagination: small pills, one per slide. */}
        {count > 1 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex items-center justify-center gap-1.5">
            {slides.map((s, i) => (
              <button
                key={`${s.src}-${i}`}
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
        )}
      </div>
    </section>
  );
}
