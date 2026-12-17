import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Zap, Headphones } from 'lucide-react';
import { useDesktopLang } from '@/lib/desktopLang';

/**
 * Desktop hero (>=1024px): clean panel. Copy, two actions and a small trust
 * row on the left; the brand photo with the Shega bag anchored to the right
 * and blended into the card with a surface gradient, so it adapts to light
 * and dark themes.
 */
export default function DesktopHero() {
  const { t } = useDesktopLang();

  const trust = [
    { icon: Zap, label: t('trustDelivery') },
    { icon: ShieldCheck, label: t('trustWarranty') },
    { icon: Headphones, label: t('trustSupport') }
  ];

  return (
    <section className="relative hidden min-h-[440px] overflow-hidden rounded-[28px] border border-hairline/[0.07] bg-surface shadow-soft lg:block">
      <img
        src="/hero-banner.jpg"
        alt="A shopper holding a Shega Gebeya bag"
        draggable={false}
        fetchPriority="high"
        className="pointer-events-none absolute inset-y-0 right-0 h-full w-auto max-w-none select-none"
      />
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgb(var(--surface)) 0%, rgb(var(--surface)) 36%, rgb(var(--surface) / 0.94) 44%, rgb(var(--surface) / 0.55) 52%, rgb(var(--surface) / 0) 62%)'
        }}
      />

      <div className="relative z-10 flex max-w-[52%] flex-col justify-center px-12 py-12 xl:px-16">
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-hairline/[0.09] bg-surface2/80 px-3.5 py-1.5 text-[12px] font-medium text-muted backdrop-blur-sm">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          {t('heroEyebrow')}
        </span>

        <h1 className="mt-5 text-[42px] font-extrabold leading-[1.04] tracking-[-0.035em] text-fg xl:text-[52px]">
          {t('heroTitleA')}
          <br />
          <span className="text-accent">{t('heroTitleB')}</span>
        </h1>

        <p className="mt-4 max-w-[44ch] text-[15.5px] leading-relaxed text-muted">{t('heroSub')}</p>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Link
            to="/search"
            className="press group inline-flex h-12 items-center gap-2 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand shadow-float transition hover:-translate-y-0.5 hover:opacity-95"
          >
            {t('heroStart')}
            <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link
            to="/hot-deals"
            className="press inline-flex h-12 items-center gap-2 rounded-full border border-hairline/[0.12] bg-surface px-6 text-[14px] font-semibold text-fg transition hover:-translate-y-0.5 hover:bg-surface2"
          >
            {t('heroView')}
          </Link>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2.5">
          {trust.map((item) => (
            <span key={item.label} className="inline-flex items-center gap-2 text-[12.5px] font-medium text-muted">
              <item.icon size={15} className="shrink-0 text-accent" strokeWidth={2} />
              {item.label}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
