import { useLayoutEffect, useRef, type ReactNode } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

type Props = {
  children: ReactNode;
  className?: string;
  /** Vertical offset in px before the element settles. */
  y?: number;
  delay?: number;
};

/** Fades and lifts its content in the first time it scrolls into view. */
export default function Reveal({ children, className, y = 26, delay = 0 }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // The app scrolls inside #app-scroll, so the trigger watches that element.
    const scroller = document.getElementById('app-scroll') ?? undefined;

    const ctx = gsap.context(() => {
      gsap.set(el, { opacity: 0, y });
      const tween = gsap.to(el, {
        opacity: 1,
        y: 0,
        duration: 0.8,
        delay,
        ease: 'power3.out',
        scrollTrigger: { trigger: el, start: 'top 90%', once: true, scroller }
      });
      return () => tween.kill();
    }, el);

    return () => ctx.revert();
  }, [y, delay]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
