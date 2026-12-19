import { useEffect } from 'react';

/**
 * Smooth scrolling for the landing page only (Lenis + GSAP ScrollTrigger).
 * Skipped on touch devices and for reduced-motion users, where native
 * momentum scrolling is better. Everything is torn down on unmount so the
 * rest of the app keeps plain browser scrolling.
 */
export default function useSmoothScroll() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    let disposed = false;
    let cleanup: (() => void) | null = null;

    (async () => {
      try {
        const [{ default: Lenis }, { default: gsap }, { ScrollTrigger }] = await Promise.all([
          import('lenis'),
          import('gsap'),
          import('gsap/ScrollTrigger')
        ]);
        if (disposed) return;

        gsap.registerPlugin(ScrollTrigger);

        // The document is locked; the app scrolls in #app-scroll.
        const wrapper = document.getElementById('app-scroll') ?? undefined;

        const lenis = new Lenis({
          wrapper,
          content: wrapper,
          lerp: 0.09,
          smoothWheel: true,
          wheelMultiplier: 1,
          touchMultiplier: 1.5
        });

        const onScroll = () => ScrollTrigger.update();
        lenis.on('scroll', onScroll);

        const raf = (time: number) => lenis.raf(time * 1000);
        gsap.ticker.add(raf);
        gsap.ticker.lagSmoothing(0);

        ScrollTrigger.refresh();

        cleanup = () => {
          lenis.off('scroll', onScroll);
          gsap.ticker.remove(raf);
          gsap.ticker.lagSmoothing(500, 33);
          lenis.destroy();
        };
      } catch {
        /* smooth scrolling is a garnish — never break the page over it */
      }
    })();

    return () => {
      disposed = true;
      cleanup?.();
      cleanup = null;
    };
  }, []);
}
