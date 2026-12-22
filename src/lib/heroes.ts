import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { resolveMediaUrl } from '@/lib/media';

/**
 * Home page hero images.
 *
 * The admin picks them in Admin → Hero images. They live in the `hero_slides`
 * table (see supabase/migrations/20261218000000_hero_slides.sql). When the
 * table is empty or missing, the built-in images stay live, so the home page
 * never goes blank.
 */
export type HeroPlacement = 'mobile' | 'desktop';

export interface HeroSlideRow {
  id: string;
  placement: HeroPlacement;
  image: string;
  link: string | null;
  label: string | null;
  position: number;
  is_active: boolean;
}

export interface HeroSlide {
  src: string;
  to: string;
  label: string;
}

export const DEFAULT_MOBILE_SLIDES: HeroSlide[] = [
  { src: '/hero-1-shop.webp', to: '/categories', label: 'Shop smarter, live better' },
  { src: '/hero-2-etb.webp', to: '/search', label: 'Pay for international subscriptions in one place' },
  { src: '/hero-3-track.webp', to: '/orders', label: 'Track your orders and get fast support' }
];

export const DEFAULT_DESKTOP_IMAGE = '/hero-banner.jpg';

/** True when the hero_slides table has not been created yet. */
export function heroTableMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  return /could not find the table|relation .*hero_slides.* does not exist/i.test(error.message ?? '');
}

/** Local files in /public pass through; stored R2 keys are resolved. */
async function heroImageUrl(ref: string): Promise<string | null> {
  const raw = (ref ?? '').trim();
  if (!raw) return null;
  if (raw.startsWith('/')) return raw;
  return resolveMediaUrl(raw);
}

/** Last known slides per placement, kept in memory for the session. */
const slidesCache = new Map<HeroPlacement, HeroSlide[] | null>();

/** Call after the admin changes hero rows, so the home page loads fresh data. */
export function clearHeroSlidesCache() {
  slidesCache.clear();
}

export interface HeroSlidesState {
  /** null means the built-in images apply; [] means a deliberately empty hero. */
  slides: HeroSlide[] | null;
  /** True while the first fetch is still running and nothing is cached yet. */
  loading: boolean;
}

/**
 * Active rows for one placement, already turned into something an <img> can
 * load.
 *
 * - slides null with loading true: the fetch is still running. The caller
 *   shows a placeholder, never the built-in image, so an old image does not
 *   flash before the admin's image appears.
 * - slides null with loading false: the table is missing/unreadable or still
 *   empty (never set up). The caller shows the built-in images.
 * - slides []: the admin has removed or hidden every slide for this placement.
 *   The caller shows nothing (a deliberate empty hero).
 */
export function useHeroSlides(placement: HeroPlacement): HeroSlidesState {
  const [slides, setSlides] = useState<HeroSlide[] | null>(() =>
    slidesCache.has(placement) ? slidesCache.get(placement) ?? null : null
  );
  const [loading, setLoading] = useState<boolean>(() => !slidesCache.has(placement));

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase
        .from('hero_slides')
        .select('id, placement, image, link, label, position, is_active')
        .order('position', { ascending: true });

      if (!alive) return;
      if (error || !data) {
        // Keep whatever was cached; with no cache, fall back to the built-in images.
        if (!slidesCache.has(placement)) setSlides(null);
        setLoading(false);
        return;
      }

      if (data.length === 0) {
        slidesCache.set(placement, null);
        setSlides(null);
        setLoading(false);
        return;
      }

      const active = (data as HeroSlideRow[]).filter(
        (r) => r.placement === placement && r.is_active
      );
      if (active.length === 0) {
        slidesCache.set(placement, []);
        setSlides([]);
        setLoading(false);
        return;
      }

      const resolved = await Promise.all(
        active.map(async (row) => ({
          src: (await heroImageUrl(row.image)) ?? '',
          to: row.link || '/',
          label: row.label || ''
        }))
      );
      if (!alive) return;
      const next = resolved.filter((s) => s.src);
      slidesCache.set(placement, next);
      setSlides(next);
      setLoading(false);
    })();

    return () => {
      alive = false;
    };
  }, [placement]);

  return { slides, loading };
}
