import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Headphones, ShieldCheck, ShoppingBag, Wallet, Zap } from 'lucide-react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import HeroScene from './HeroScene';

gsap.registerPlugin(ScrollTrigger);

const SCENE_QUERY =
  '(min-width: 1024px) and (prefers-reduced-motion: no-preference), ' +
  '(hover: hover) and (pointer: fine) and (min-width: 800px) and (prefers-reduced-motion: no-preference)';

const CHIPS = [
  { icon: ShieldCheck, label: 'Secure payments' },
  { icon: Zap, label: 'Instant delivery' },
  { icon: Headphones, label: '24/7 support' }
];

/** Decorative rings shown whenever the WebGL scene is not running. */
function OrbitArt() {
  return (
    <div aria-hidden className="pointer-events-none absolute -right-14 top-6 h-[290px] w-[290px] opacity-70 lg:-right-6 lg:top-1/2 lg:h-[460px] lg:w-[460px] lg:-translate-y-1/2 lg:opacity-90">
      <div className="absolute inset-0 rounded-full border border-white/10" />
      <div className="absolute inset-[12%] rounded-full border border-[#f5b400]/35" />
      <div className="absolute inset-[28%] rounded-full border border-white/12" />
      <div className="absolute inset-[34%] rounded-full bg-[radial-gradient(circle_at_35%_30%,#2f9c62_0%,#0d3f28_55%,#06251a_100%)] shadow-[0_0_80px_-10px_rgba(31,157,85,0.55)]" />
      <div className="absolute inset-[34%] rounded-full border border-[#b3e5c6]/25" />
      <span className="absolute left-1/2 top-[9%] h-2 w-2 -translate-x-1/2 rounded-full bg-[#f5b400] shadow-[0_0_16px_4px_rgba(245,180,0,0.45)]" />
      <span className="absolute bottom-[20%] right-[13%] h-1.5 w-1.5 rounded-full bg-[#b3e5c6]/80" />
      <div className="absolute inset-[-10%] rounded-full bg-[radial-gradient(circle,rgba(31,157,85,0.22)_0%,transparent_62%)] blur-2xl" />
    </div>
  );
}

/**
 * Landing hero. 3D crystal + gold orbit rings on capable screens, CSS orbit art
 * everywhere else. Copy and CTAs animate in with GSAP; the section parallaxes
 * as you scroll away.
 */
export default function HomeHero() {
  const sectionRef = useRef<HTMLElement>(null);
  const progressRef = useRef(0);
  const [sceneOn, setSceneOn] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(SCENE_QUERY);
    const apply = () => setSceneOn(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // Scroll triggers follow the app's scroll container, not the window.
    const scroller = document.getElementById('app-scroll') ?? undefined;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.from('[data-hero="eyebrow"]', { y: 16, opacity: 0, duration: 0.6 })
        .from('[data-hero="line"]', { yPercent: 115, duration: 1, stagger: 0.08 }, '-=0.35')
        .from('[data-hero="sub"]', { y: 14, opacity: 0, duration: 0.7 }, '-=0.62')
        .from('[data-hero="cta"]', { y: 14, opacity: 0, duration: 0.55, stagger: 0.07 }, '-=0.5')
        .from('[data-hero="chip"]', { y: 12, opacity: 0, duration: 0.5, stagger: 0.06 }, '-=0.42')
        .from('[data-hero="art"]', { opacity: 0, scale: 0.92, duration: 1.3 }, '-=1.15');

      gsap.to('[data-hero="content"]', {
        y: -58,
        opacity: 0.12,
        ease: 'none',
        scrollTrigger: { trigger: section, start: 'top top', end: 'bottom top', scrub: true, scroller }
      });
      gsap.to('[data-hero="art"]', {
        scale: 1.08,
        ease: 'none',
        scrollTrigger: { trigger: section, start: 'top top', end: 'bottom top', scrub: true, scroller }
      });
      ScrollTrigger.create({
        trigger: section,
        start: 'top top',
        end: 'bottom top',
        scroller,
        onUpdate: (self) => {
          progressRef.current = self.progress;
        }
      });
    }, section);

    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={sectionRef}
      className="relative isolate mt-1 overflow-hidden rounded-[28px] bg-[#04140e] text-white shadow-[0_28px_70px_-40px_rgba(4,44,28,0.9)] lg:mt-2 lg:rounded-[36px]"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(115%_90%_at_0%_0%,#0c3f27_0%,#072a1b_46%,#04140e_100%)]" />
        <div className="absolute -left-24 top-1/3 h-[360px] w-[360px] rounded-full bg-brand-500/25 blur-[110px]" />
        <div className="absolute -right-16 -top-24 h-[300px] w-[300px] rounded-full bg-[#f5b400]/20 blur-[120px]" />
        <div className="absolute inset-0 opacity-[0.12] [background-image:linear-gradient(to_right,#ffffff_1px,transparent_1px),linear-gradient(to_bottom,#ffffff_1px,transparent_1px)] [background-size:72px_72px] [mask-image:radial-gradient(75%_65%_at_45%_35%,#000_0%,transparent_100%)]" />
      </div>

      <div
        data-hero="art"
        className={
          sceneOn
            ? 'pointer-events-none absolute inset-y-0 right-0 hidden w-[58%] lg:block'
            : 'pointer-events-none absolute inset-0'
        }
      >
        {sceneOn ? <HeroScene progressRef={progressRef} /> : <OrbitArt />}
      </div>

      <div
        data-hero="content"
        className="relative z-10 px-5 pb-7 pt-8 sm:px-7 lg:px-14 lg:pb-14 lg:pt-16"
      >
        <div className="lg:max-w-[60%]">
          <span
            data-hero="eyebrow"
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-white/75 backdrop-blur lg:text-[11px]"
          >
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#f5b400] opacity-70" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#f5b400]" />
            </span>
            Ethiopia&apos;s digital marketplace
          </span>

          <h1 className="mt-5 text-[clamp(31px,4.6vw,60px)] font-extrabold leading-[1.02] tracking-[-0.035em]">
            <span className="block overflow-hidden pb-[0.06em]">
              <span data-hero="line" className="block">
                Everything digital.
              </span>
            </span>
            <span className="block overflow-hidden pb-[0.06em]">
              <span data-hero="line" className="block">
                One marketplace.
              </span>
            </span>
            <span className="block overflow-hidden pb-[0.06em]">
              <span
                data-hero="line"
                className="block bg-gradient-to-r from-[#f5b400] via-[#ffd766] to-[#b3e5c6] bg-clip-text text-transparent"
              >
                Paid in Birr.
              </span>
            </span>
          </h1>

          <p
            data-hero="sub"
            className="mt-4 max-w-[48ch] text-[13.5px] leading-relaxed text-white/70 lg:mt-5 lg:text-[17px]"
          >
            AI tools, game top-ups, subscriptions and seller services — check out with
            Telebirr or CBE and get instant digital delivery.
          </p>

          <div
            data-hero="cta"
            className="mt-6 flex flex-col items-stretch gap-2.5 sm:flex-row sm:flex-wrap sm:items-center lg:mt-8 lg:gap-3"
          >
            <Link
              to="/categories"
              className="group inline-flex h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#f5b400] px-5 text-[13.5px] font-bold text-[#10331f] shadow-[0_14px_30px_-14px_rgba(245,180,0,0.85)] transition hover:-translate-y-0.5 hover:brightness-105 sm:w-auto lg:h-[54px] lg:px-7 lg:text-[15px]"
            >
              <ShoppingBag size={17} strokeWidth={2.4} />
              Browse marketplace
              <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              to="/wallet"
              className="inline-flex h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/20 bg-white/[0.06] px-4 text-[13.5px] font-semibold text-white backdrop-blur transition hover:-translate-y-0.5 hover:bg-white/[0.12] sm:w-auto lg:h-[54px] lg:px-6 lg:text-[15px]"
            >
              <Wallet size={17} />
              Top up wallet
            </Link>
          </div>
        </div>

        <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/10 pt-4 text-[11.5px] text-white/60 lg:mt-14 lg:gap-x-8 lg:pt-5 lg:text-[13px]">
          {CHIPS.map(({ icon: Icon, label }) => (
            <span key={label} data-hero="chip" className="inline-flex items-center gap-1.5">
              <Icon size={14} className="text-[#f5b400]" strokeWidth={2.2} />
              {label}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
