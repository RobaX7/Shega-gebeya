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
  { src: '/hero-2-etb.webp', to: '/search', label: 'Pay with ETB for international subscriptions' },
  { src: '/hero-3-track.webp', to: '/orders', label: 'Track your orders and get fast support' }
];

export const DEFAULT_DESKTOP_IMAGE = '/hero-banner.jpg';

/** True when the hero_slides table has not been created yet. */
export function heroTableMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  return /could not find the table|relation .*hero_slides.* does not exist/i.test(error.message ?? '');
}

/**
 * Active rows for one placement, already turned into something an <img> can
 * load. Returns null when there is no usable custom slide.
 */
export function useHeroSlides(placement: HeroPlacement): HeroSlide[] | null {
  const [slides, setSlides] = useState<HeroSlide[] | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase
        .from('hero_slides')
        .select('id, placement, image, link, label, position, is_active')
        .eq('placement', placement)
        .eq('is_active', true)
        .order('position', { ascending: true });

      if (!alive) return;
      if (error || !data || data.length === 0) {
        setSlides(null);
        return;
      }

      const resolved = await Promise.all(
        (data as HeroSlideRow[]).map(async (row) => ({
          src: (await resolveMediaUrl(row.image)) ?? '',
          to: row.link || '/',
          label: row.label || ''
        }))
      );
      if (!alive) return;
      const list = resolved.filter((s) => s.src);
      setSlides(list.length > 0 ? list : null);
    })();

    return () => {
      alive = false;
    };
  }, [placement]);

  return slides;
}
