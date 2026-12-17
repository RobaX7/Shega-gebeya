import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, ArrowUpRight, ChevronDown, Quote, Search, Store
} from 'lucide-react';
import ProductCardDesktop from '@/components/ProductCardDesktop';
import DesktopHero from '@/components/home/DesktopHero';
import DesktopFooter from '@/components/DesktopFooter';
import Reveal from '@/components/home/Reveal';
import EmptyState from '@/components/ui/EmptyState';
import { categoryIcon } from '@/lib/categoryIcons';
import { useDesktopLang } from '@/lib/desktopLang';
import { discountPct } from '@/lib/utils';
import type { Product } from '@/lib/types';

interface Group {
  key: string;
  name: string;
  displayMode: 'grid' | 'carousel';
  position: number;
  image: string | null;
  products: Product[];
}

interface StripCat {
  key: string;
  name: string;
  image: string | null;
}

interface Props {
  officialGroups: Group[];
  sellerGroups: Group[];
  stripCats: StripCat[];
  hotDeals: Product[];
  loading: boolean;
  empty: boolean;
  onRefresh: () => void;
}

/**
 * Desktop storefront (>=1024px). One clean storefront flow on the shared
 * tokens: hero, brand marquee, new arrivals, top categories, trending, the
 * catalogue by category, bulk banner, stats, testimonials, how it works, FAQ,
 * seller call-to-action and footer.
 */
export default function DesktopHome({
  officialGroups, sellerGroups, stripCats, hotDeals, loading, empty, onRefresh
}: Props) {
  const { t } = useDesktopLang();
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const allProducts = [...officialGroups, ...sellerGroups].flatMap((g) => g.products);

  const newArrivals = [...allProducts]
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
    .slice(0, 10);

  const trending = (hotDeals.length > 0
    ? [...hotDeals]
    : [...allProducts].sort((a, b) => {
        const da = discountPct(Number(a.price), a.compare_at_price ? Number(a.compare_at_price) : null);
        const db = discountPct(Number(b.price), b.compare_at_price ? Number(b.compare_at_price) : null);
        return db - da;
      })
  ).slice(0, 10);

  const brandSet = new Set<string>();
  for (const p of allProducts) {
    const b = (p.brand || '').trim();
    if (b) brandSet.add(b);
  }
  for (const c of stripCats) {
    if (brandSet.size >= 10) break;
    if (c.name) brandSet.add(c.name);
  }
  const brands = Array.from(brandSet).slice(0, 14);

  const inStockCount = allProducts.filter((p) => p.stock > 0).length;

  const countByName = new Map<string, number>();
  for (const g of [...officialGroups, ...sellerGroups]) {
    if (g.key === '__uncat__') continue;
    countByName.set(g.name, (countByName.get(g.name) || 0) + g.products.length);
  }
  const topCategories = stripCats
    .map((c) => ({ ...c, count: countByName.get(c.name) || 0 }))
    .filter((c) => c.count > 0)
    .slice(0, 8);

  const faqs = [
    { q: t('faq1Q'), a: t('faq1A') },
    { q: t('faq2Q'), a: t('faq2A') },
    { q: t('faq3Q'), a: t('faq3A') },
    { q: t('faq4Q'), a: t('faq4A') }
  ];

  const testimonials = [
    { quote: t('t1'), name: t('t1Name'), role: t('t1Role') },
    { quote: t('t2'), name: t('t2Name'), role: t('t2Role') },
    { quote: t('t3'), name: t('t3Name'), role: t('t3Role') }
  ];

  const steps = [
    { n: '01', title: t('step1Title'), sub: t('step1Sub') },
    { n: '02', title: t('step2Title'), sub: t('step2Sub') },
    { n: '03', title: t('step3Title'), sub: t('step3Sub') }
  ];

  const renderGroup = (g: Group, gi: number) => (
    <Reveal key={g.key} className="mt-12" y={20}>
      <section aria-label={g.name}>
        <div className="mb-5 flex items-end justify-between gap-4">
          <h3 className="text-[24px] font-bold tracking-tight text-fg">{g.name}</h3>
          {g.key !== '__uncat__' && (
            <Link
              to={`/search?cat=${g.key}`}
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent transition hover:opacity-75"
            >
              {t('viewAll')} <ArrowUpRight size={14} />
            </Link>
          )}
        </div>

        {g.displayMode === 'carousel' ? (
          <div className="flex gap-5 overflow-x-auto pb-2 no-scrollbar">
            {g.products.map((p, i) => (
              <div key={p.id} className="w-[240px] shrink-0">
                <ProductCardDesktop product={p} eager={gi === 0 && i < 5} />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-5 xl:grid-cols-5">
            {g.products.map((p, i) => (
              <ProductCardDesktop key={p.id} product={p} eager={gi === 0 && i < 5} />
            ))}
          </div>
        )}
      </section>
    </Reveal>
  );

  return (
    <div className="hidden pb-6 pt-6 lg:block">
      <DesktopHero />

      {/* Infinite brand strip — grayscale, slow marquee */}
      {brands.length > 0 && (
        <section aria-label={t('brandsTitle')} className="mt-14">
          <p className="text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">
            {t('brandsTitle')}
          </p>
          <div className="relative mt-5 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)] [-webkit-mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]">
            <div
              className="flex w-max animate-marquee items-center gap-12 pr-12 hover:[animation-play-state:paused]"
              style={{ animationDuration: '42s' }}
            >
              {[0, 1].map((copy) => (
                <div key={copy} aria-hidden={copy === 1} className="flex shrink-0 items-center gap-12 pr-12">
                  {brands.map((b) => (
                    <span
                      key={b}
                      className="whitespace-nowrap text-[19px] font-bold tracking-tight text-muted grayscale transition-colors hover:text-fg"
                    >
                      {b}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {loading ? (
        <div className="mt-14 space-y-12">
          {[0, 1].map((s) => (
            <section key={s}>
              <div className="mb-6 flex items-center justify-between">
                <div className="skeleton h-7 w-48 rounded-lg" />
                <div className="skeleton h-4 w-16 rounded-lg" />
              </div>
              <div className="grid grid-cols-4 gap-5 xl:grid-cols-5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="overflow-hidden rounded-2xl border border-hairline/[0.07] bg-surface shadow-soft">
                    <div className="skeleton aspect-square w-full" />
                    <div className="space-y-2 p-4">
                      <div className="skeleton h-3 w-1/2 rounded" />
                      <div className="skeleton h-4 w-5/6 rounded" />
                      <div className="skeleton h-5 w-1/3 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : empty ? (
        <div className="mt-14">
          <EmptyState
            icon={<Search size={24} />}
            title="The shelves are being stocked"
            body="New products land here every week. Check back in a moment."
            action={
              <button
                onClick={onRefresh}
                className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand"
              >
                Refresh
              </button>
            }
          />
        </div>
      ) : (
        <>
          {/* New arrivals */}
          <Reveal className="mt-14" y={22}>
            <section aria-label={t('newArrivals')}>
              <div className="mb-6 flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-[30px] font-extrabold tracking-[-0.03em] text-fg">{t('newArrivals')}</h2>
                </div>
                <Link
                  to="/search"
                  className="inline-flex items-center gap-1 pb-1 text-[13px] font-semibold text-accent transition hover:opacity-75"
                >
                  {t('viewAll')} <ArrowUpRight size={14} />
                </Link>
              </div>
              <div className="grid grid-cols-4 gap-5 xl:grid-cols-5">
                {newArrivals.map((p, i) => (
                  <ProductCardDesktop key={p.id} product={p} eager={i < 5} />
                ))}
              </div>
            </section>
          </Reveal>

          {/* Top categories */}
          {topCategories.length > 0 && (
            <Reveal className="mt-16" y={22}>
              <section aria-label={t('topCategories')}>
                <div className="mb-6 flex items-end justify-between gap-4">
                  <h2 className="text-[30px] font-extrabold tracking-[-0.03em] text-fg">{t('topCategories')}</h2>
                  <Link
                    to="/categories"
                    className="inline-flex items-center gap-1 pb-1 text-[13px] font-semibold text-accent transition hover:opacity-75"
                  >
                    {t('viewAll')} <ArrowUpRight size={14} />
                  </Link>
                </div>
                <div className="grid grid-cols-4 gap-4 xl:grid-cols-4">
                  {topCategories.map((c) => {
                    const Icon = categoryIcon(c.name, c.key);
                    return (
                      <Link
                        key={c.key}
                        to={`/search?cat=${c.key}`}
                        className="group flex items-center gap-3.5 rounded-2xl border border-hairline/[0.07] bg-surface p-4 shadow-soft transition duration-300 hover:-translate-y-1 hover:border-hairline/[0.12] hover:shadow-lift"
                      >
                        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent transition-transform duration-300 group-hover:scale-105">
                          <Icon size={21} strokeWidth={1.9} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14.5px] font-semibold tracking-tight text-fg">{c.name}</span>
                          <span className="mt-0.5 block text-[12px] text-muted">{c.count} {c.count === 1 ? 'item' : t('items')}</span>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            </Reveal>
          )}

          {/* Trending this week */}
          {trending.length > 0 && (
            <Reveal className="mt-16" y={22}>
              <section aria-label={t('trending')}>
                <div className="mb-6 flex items-end justify-between gap-4">
                  <h2 className="text-[30px] font-extrabold tracking-[-0.03em] text-fg">{t('trending')}</h2>
                  <Link
                    to="/hot-deals"
                    className="inline-flex items-center gap-1 pb-1 text-[13px] font-semibold text-accent transition hover:opacity-75"
                  >
                    {t('viewAll')} <ArrowUpRight size={14} />
                  </Link>
                </div>
                <div className="grid grid-cols-4 gap-5 xl:grid-cols-5">
                  {trending.map((p) => (
                    <ProductCardDesktop key={p.id} product={p} />
                  ))}
                </div>
              </section>
            </Reveal>
          )}

          {/* Catalogue by category — keeps every product reachable */}
          <Reveal className="mt-16" y={18}>
            <h2 className="text-[30px] font-extrabold tracking-[-0.03em] text-fg">{t('shopByCategory')}</h2>
          </Reveal>
          {officialGroups.map((g, gi) => renderGroup(g, gi))}

          {sellerGroups.length > 0 && (
            <Reveal className="mt-14" y={16}>
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent/10 text-accent">
                  <Store size={18} strokeWidth={1.9} />
                </span>
                <h2 className="text-[26px] font-bold tracking-tight text-fg">{t('sellerMarketplace')}</h2>
              </div>
            </Reveal>
          )}
          {sellerGroups.map((g, gi) => renderGroup(g, gi + officialGroups.length))}

          {/* Bulk deals banner */}
          <Reveal className="mt-16" y={22}>
            <section className="relative isolate flex items-center justify-between gap-10 overflow-hidden rounded-[24px] bg-[#04140e] px-12 py-11 text-white">
              <div aria-hidden className="pointer-events-none absolute inset-0">
                <div className="absolute inset-0 bg-[radial-gradient(110%_120%_at_0%_0%,#0d452b_0%,#072a1b_48%,#04140e_100%)]" />
                <div className="absolute -right-16 -top-24 h-72 w-72 rounded-full bg-[#f5b400]/15 blur-[110px]" />
              </div>
              <div className="relative z-10 max-w-[52ch]">
                <h2 className="text-[34px] font-extrabold leading-tight tracking-[-0.03em]">{t('bulkTitle')}</h2>
                <p className="mt-2 max-w-[46ch] text-[15px] leading-relaxed text-white/70">{t('bulkSub')}</p>
              </div>
              <Link
                to="/search"
                className="press relative z-10 inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-white px-6 text-[14px] font-semibold text-[#04140e] transition hover:-translate-y-0.5 hover:opacity-95"
              >
                {t('bulkCta')} <ArrowRight size={16} />
              </Link>
            </section>
          </Reveal>

          {/* Stats row */}
          <Reveal className="mt-8" y={18}>
            <section className="grid grid-cols-3 gap-4">
              {[
                { label: t('statProducts'), value: allProducts.length },
                { label: t('statCategories'), value: stripCats.length },
                { label: t('statInStock'), value: inStockCount }
              ].map((s) => (
                <div
                  key={s.label}
                  className="rounded-2xl border border-hairline/[0.07] bg-surface px-7 py-6 shadow-soft"
                >
                  <p className="tnum text-[38px] font-extrabold leading-none tracking-[-0.04em] text-fg">
                    {s.value.toLocaleString('en-US')}
                  </p>
                  <p className="mt-2 text-[13px] font-medium text-muted">{s.label}</p>
                </div>
              ))}
            </section>
          </Reveal>

          {/* Testimonials */}
          <Reveal className="mt-16" y={22}>
            <section aria-label={t('testimonialsTitle')}>
              <h2 className="text-[30px] font-extrabold tracking-[-0.03em] text-fg">{t('testimonialsTitle')}</h2>
              <div className="mt-6 grid grid-cols-3 gap-5">
                {testimonials.map((item) => (
                  <figure
                    key={item.name}
                    className="flex h-full flex-col rounded-2xl border border-hairline/[0.07] bg-surface p-6 shadow-soft transition duration-300 hover:-translate-y-1 hover:shadow-lift"
                  >
                    <Quote size={18} className="text-accent" />
                    <blockquote className="mt-4 flex-1 text-[14.5px] leading-relaxed text-fg">
                      “{item.quote}”
                    </blockquote>
                    <figcaption className="mt-5 flex items-center gap-3 border-t border-hairline/[0.07] pt-4">
                      <span className="grid h-9 w-9 place-items-center rounded-full bg-accent/10 text-[13px] font-bold text-accent">
                        {item.name.charAt(0)}
                      </span>
                      <span>
                        <span className="block text-[13px] font-semibold text-fg">{item.name}</span>
                        <span className="block text-[11.5px] text-muted">{item.role}</span>
                      </span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          </Reveal>

          {/* How it works */}
          <Reveal className="mt-16" y={22}>
            <section aria-label={t('howTitle')}>
              <h2 className="text-[30px] font-extrabold tracking-[-0.03em] text-fg">{t('howTitle')}</h2>
              <div className="mt-6 grid grid-cols-3 gap-5">
                {steps.map((s) => (
                  <div
                    key={s.n}
                    className="rounded-2xl border border-hairline/[0.07] bg-surface p-7 shadow-soft transition duration-300 hover:-translate-y-1 hover:shadow-lift"
                  >
                    <span className="inline-grid h-11 w-11 place-items-center rounded-xl bg-accent/10 text-[13px] font-extrabold text-accent">
                      {s.n}
                    </span>
                    <h3 className="mt-4 text-[18px] font-bold tracking-tight text-fg">{s.title}</h3>
                    <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{s.sub}</p>
                  </div>
                ))}
              </div>
            </section>
          </Reveal>

          {/* FAQ */}
          <Reveal className="mt-16" y={22}>
            <section aria-label={t('faqTitle')} className="grid grid-cols-[0.72fr_1.28fr] gap-12">
              <div>
                <h2 className="text-[30px] font-extrabold leading-tight tracking-[-0.03em] text-fg">{t('faqTitle')}</h2>
                <p className="mt-2.5 max-w-[28ch] text-[14px] leading-relaxed text-muted">{t('faq4A')}</p>
              </div>
              <div className="rounded-2xl border border-hairline/[0.07] bg-surface px-7 shadow-soft">
                {faqs.map((f, i) => {
                  const open = openFaq === i;
                  return (
                    <div key={f.q} className="border-b border-hairline/[0.07] last:border-0">
                      <button
                        type="button"
                        onClick={() => setOpenFaq(open ? null : i)}
                        aria-expanded={open}
                        className="flex w-full items-center justify-between gap-4 py-5 text-left"
                      >
                        <span className="text-[15px] font-semibold tracking-tight text-fg">{f.q}</span>
                        <ChevronDown
                          size={18}
                          className={`shrink-0 text-muted transition-transform duration-300 ${open ? 'rotate-180 text-accent' : ''}`}
                        />
                      </button>
                      {open && (
                        <p className="fade-in pb-5 pr-8 text-[14px] leading-relaxed text-muted">{f.a}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </Reveal>

          {/* Seller call-to-action */}
          <Reveal className="mt-16" y={22}>
            <section className="relative isolate flex items-center justify-between gap-10 overflow-hidden rounded-[24px] bg-[#04140e] px-12 py-10 text-white">
              <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_130%_at_100%_0%,#0d452b_0%,#072a1b_50%,#04140e_100%)]" />
              <div className="relative z-10 max-w-[56ch]">
                <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11.5px] font-medium text-white/80">
                  <Store size={13} className="text-[#b3e5c6]" /> {t('sellerMarketplace')}
                </span>
                <h2 className="mt-3 text-[30px] font-extrabold tracking-[-0.03em]">{t('startSelling')}</h2>
                <p className="mt-2 text-[14.5px] leading-relaxed text-white/70">{t('startSellingSub')}</p>
              </div>
              <Link
                to="/become-seller"
                className="press relative z-10 inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-white px-6 text-[14px] font-semibold text-[#04140e] transition hover:-translate-y-0.5 hover:opacity-95"
              >
                {t('startSellingCta')} <ArrowRight size={16} />
              </Link>
            </section>
          </Reveal>
        </>
      )}

      <DesktopFooter />
    </div>
  );
}
