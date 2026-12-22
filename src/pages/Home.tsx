import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Camera, Mic, Search, Store, WifiOff } from 'lucide-react';
import ProductCard from '@/components/ProductCard';
import ProductCardDesktop from '@/components/ProductCardDesktop';
import HScroll from '@/components/HScroll';
import HeroBanner from '@/components/home/HeroBanner';
import DesktopHero from '@/components/home/DesktopHero';
import Marquee from '@/components/home/Marquee';
import CategoryStrip from '@/components/CategoryStrip';
import CategoryStripDesktop from '@/components/CategoryStripDesktop';
import HomeHighlights from '@/components/home/HomeHighlights';
import HomeHighlightsDesktop from '@/components/home/HomeHighlightsDesktop';
import PopupNotification from '@/components/PopupNotification';
import Reveal from '@/components/home/Reveal';
import useSmoothScroll from '@/hooks/useSmoothScroll';
import { usePageMeta } from '@/hooks/usePageMeta';
import OfflineBanner from '@/components/OfflineBanner';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton, { SkeletonCard } from '@/components/ui/Skeleton';
import ProductImage from '@/components/ui/ProductImage';
import { categoryIcon } from '@/lib/categoryIcons';
import { SectionHead } from '@/components/ui/Screen';
import { HotDealsTitle, HotFlame } from '@/components/ui/HotFlame';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { Price } from '@/components/ui/Price';
import { discountPct, productSlug } from '@/lib/utils';
import type { Product } from '@/lib/types';
import { publicProducts } from '@/lib/productVisibility';
import { cacheAge, readCache, writeCache } from '@/lib/cache';

/** Last home payload, so the app opens on the previous screen instantly. */
const HOME_CACHE_KEY = 'home_products';
/** A catalogue this fresh is reused as it is: no request, no data use. */
const HOME_FRESH_MS = 10 * 60 * 1000;

interface CategoryInfo {
  id: string;
  image_url?: string | null;
  parent_id?: string | null;
  name: string;
  position: number;
  is_active: boolean;
  display_mode: 'grid' | 'carousel' | null;
}

interface Group {
  key: string;
  name: string;
  displayMode: 'grid' | 'carousel';
  position: number;
  image: string | null;
  products: Product[];
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function Home() {
  useSmoothScroll();
  const nav = useNavigate();
  const { profile } = useAuth();
  usePageMeta({
    title: 'MelaSeek | Global Digital Marketplace',
    description: 'Discover MelaSeek, a global digital marketplace for AI products, game top-ups, digital services and more. Buy worldwide, pay with your wallet.',
    canonical: 'https://melaseek.com/',
    robots: 'index, follow',
  });

  const [officialGroups, setOfficialGroups] = useState<Group[]>([]);
  const [sellerGroups, setSellerGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  // Set when the read fails and nothing is on the device (usually no internet).
  const [netError, setNetError] = useState(false);
  const [stripCats, setStripCats] = useState<{ key: string; name: string; image: string | null }[]>([]);

  /** Turn raw rows into the home layout (used by both the cache and the fetch). */
  const apply = useCallback((cats: CategoryInfo[] | null, prods: Product[] | null) => {
    setStripCats(
      ((cats as CategoryInfo[]) ?? [])
        .filter((c) => c.is_active !== false && !c.parent_id)
        .sort((a, b) => a.position - b.position)
        .map((c) => ({ key: c.id, name: c.name, image: c.image_url ?? null }))
    );

    const catMap = new Map<string, CategoryInfo>();
    for (const c of cats ?? []) catMap.set(c.id, c);

    // References (https URL or R2 key) are resolved once, inside the shared
    // ProductImage. Resolving them here, one product at a time, was what made
    // a cold Home paint grey boxes for seconds.
    // Only listed products (Link-Only products stay hidden)
    const enrichedProds: Product[] = publicProducts(prods ?? []);

    const offBuckets = new Map<string, Group>();
    const sellBuckets = new Map<string, Group>();

    for (const p of enrichedProds) {
      const catId = p.category_id ?? null;
      const cat = catId ? catMap.get(catId) : null;
      if (cat && cat.is_active === false) continue;

      const key = catId ?? '__uncat__';
      const name = cat?.name ?? 'Uncategorized';
      const dm: 'grid' | 'carousel' = cat?.display_mode === 'carousel' ? 'carousel' : 'grid';
      const position = cat?.position ?? 9999;
      const targetBuckets = (p as any).is_seller_product ? sellBuckets : offBuckets;

      if (!targetBuckets.has(key)) {
        targetBuckets.set(key, { key, name, displayMode: dm, position, image: cat?.image_url ?? null, products: [] });
      }
      targetBuckets.get(key)!.products.push(p);
    }

    const sortGroups = (map: Map<string, Group>) => Array.from(map.values()).sort((a, b) => {
      if (a.key === '__uncat__') return 1;
      if (b.key === '__uncat__') return -1;
      return a.position - b.position;
    });

    setOfficialGroups(sortGroups(offBuckets));
    setSellerGroups(sortGroups(sellBuckets));
  }, []);

  const load = useCallback(async () => {
    const [{ data: cats, error: catsError }, { data: prods, error: prodsError }] = await Promise.all([
      supabase
        .from('categories')
        .select('id, name, position, is_active, display_mode, image_url, parent_id'),
      // Only listed products (Link-Only products stay hidden)
      supabase
        .from('products')
        .select('*')
        .eq('is_active', true)
        .eq('is_listed', true)
        .order('created_at', { ascending: false })
        .limit(500)
    ]);

    if (catsError || prodsError) {
      // Nothing fetched and nothing cached: say the truth instead of claiming
      // the shelves are empty.
      if (!cats && !prods) setNetError(true);
      setLoading(false);
      return;
    }

    setNetError(false);
    apply(cats as CategoryInfo[] | null, prods as Product[] | null);
    writeCache(HOME_CACHE_KEY, { cats: cats ?? [], prods: prods ?? [] });
    setLoading(false);
  }, [apply]);

  useEffect(() => {
    // Paint the last known screen first. A recent copy is used as it is, so
    // opening the app again does not download the catalogue again.
    const cached = readCache<{ cats: CategoryInfo[]; prods: Product[] }>(HOME_CACHE_KEY);
    if (cached) {
      apply(cached.cats, cached.prods);
      setLoading(false);
      const age = cacheAge(HOME_CACHE_KEY);
      if (age !== null && age < HOME_FRESH_MS) return;
    }
    load();
  }, [apply, load]);

  const allProducts = [...officialGroups, ...sellerGroups].flatMap((g) => g.products);
  // Hot deals: the admin picks these in Admin → Products. No list, no rail.
  const hotDeals = allProducts.filter((p) => p.is_featured).slice(0, 12);
  // Deal of the day: the product an admin pinned. Until one is pinned, the
  // biggest discount wins, so the card is never empty.
  const pinnedDeal = allProducts.find((p) => (p as any).deal_of_day);
  const autoDeal = allProducts
    .map((p) => ({ p, off: discountPct(Number(p.price), p.compare_at_price ? Number(p.compare_at_price) : null) }))
    .filter((x) => x.off >= 15)
    .sort((a, b) => b.off - a.off)[0];
  const deal = pinnedDeal
    ? {
        p: pinnedDeal,
        off: discountPct(
          Number(pinnedDeal.price),
          pinnedDeal.compare_at_price ? Number(pinnedDeal.compare_at_price) : null
        ),
      }
    : autoDeal;

  const firstName = (profile?.full_name || '').trim().split(' ')[0];
  const empty = officialGroups.length === 0 && sellerGroups.length === 0;

  // Desktop (>=1024px): wide layout on the same calm tokens as the mobile app.
  const renderDesktopGroup = (g: Group, gi: number) => (
    <Reveal key={g.key} className="mt-9" y={22}>
      <section aria-label={g.name}>
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="min-w-0 truncate text-[22px] font-semibold tracking-tight text-fg">{g.name}</h2>
          {g.key !== '__uncat__' && (
            <Link
              to={`/search?cat=${g.key}`}
              className="press inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-accent transition hover:opacity-80"
            >
              See all <ArrowUpRight size={14} />
            </Link>
          )}
        </div>

        {g.displayMode === 'carousel' ? (
          <div className="flex gap-[18px] overflow-x-auto pb-2 no-scrollbar">
            {g.products.map((p, i) => (
              <div key={p.id} className="w-[196px] shrink-0">
                <ProductCardDesktop product={p} eager={gi === 0 && i < 8} />
              </div>
            ))}
          </div>
        ) : (
          <div className="product-grid grid">
            {g.products.map((p, i) => (
              <ProductCardDesktop key={p.id} product={p} eager={gi === 0 && i < 8} />
            ))}
          </div>
        )}
      </section>
    </Reveal>
  );

  const renderGroup = (g: Group) => (
    <Reveal key={g.key} className="mt-7" y={18}>
      <section className="anchor-header">
        <SectionHead
          title={g.name}
          action={
            g.key !== '__uncat__' ? (
              <Link
                to={`/search?cat=${g.key}`}
                className="press inline-flex h-8 shrink-0 items-center gap-1 text-[12.5px] font-semibold text-accent"
              >
                See all <ArrowUpRight size={13} />
              </Link>
            ) : null
          }
        />

        {g.displayMode === 'carousel' ? (
          <HScroll>
            {g.products.map((p) => (
              <div key={p.id} className="rail-item snap-start">
                <ProductCard product={p} eager />
              </div>
            ))}
          </HScroll>
        ) : (
          <div className="grid grid-cols-2 gap-3 px-5 product-grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {g.products.map((p, i) => <ProductCard key={p.id} product={p} eager={i < 8} />)}
          </div>
        )}
      </section>
    </Reveal>
  );

  return (
    <>
      <PopupNotification />
      <OfflineBanner />

      {/* ================= DESKTOP VIEW ================= */}
      <div className="hidden lg:block pt-4 pb-28">
        <DesktopHero />
        <Marquee />
        <HomeHighlightsDesktop />
        <CategoryStripDesktop cats={stripCats} />

        {loading ? (
          <div className="mt-9 space-y-10">
            {Array.from({ length: 2 }).map((_, s) => (
              <section key={s}>
                <div className="mb-4 flex items-center justify-between">
                  <div className="skeleton h-6 w-44 rounded-lg" />
                  <div className="skeleton h-4 w-14 rounded-lg" />
                </div>
                <div className="product-grid grid">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="overflow-hidden rounded-[24px] border border-edge bg-surface">
                      <div className="skeleton aspect-square w-full" />
                      <div className="space-y-2 p-3.5">
                        <div className="skeleton h-3 w-4/5 rounded" />
                        <div className="skeleton h-3 w-1/2 rounded" />
                        <div className="skeleton mt-3 h-5 w-1/3 rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : empty && netError ? (
          <EmptyState
            icon={<WifiOff size={24} />}
            title="You are not connected to the internet"
            body="Connect to the internet to load products. Your last items stay on this device."
            action={
              <button
                onClick={load}
                className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand"
              >
                Try again
              </button>
            }
          />
        ) : empty ? (
          <EmptyState
            icon={<Search size={24} />}
            title="The shelves are being stocked"
            body="New products land here every week. Check back in a moment."
            action={
              <button
                onClick={load}
                className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand"
              >
                Refresh
              </button>
            }
          />
        ) : (
          <>
            {officialGroups.map((g, gi) => renderDesktopGroup(g, gi))}

            {sellerGroups.length > 0 && (
              <Reveal className="mt-12" y={16}>
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-accent/10 text-accent">
                    <Store size={17} strokeWidth={1.8} />
                  </span>
                  <h2 className="text-[22px] font-semibold tracking-tight text-fg">Seller marketplace</h2>
                </div>
              </Reveal>
            )}

            {sellerGroups.map((g, gi) => renderDesktopGroup(g, gi + officialGroups.length))}
          </>
        )}

        <Reveal className="mt-12" y={22}>
          <section className="relative isolate overflow-hidden rounded-[28px] bg-[#04140e] px-12 py-12 text-white">
            <div aria-hidden className="pointer-events-none absolute inset-0">
              <div className="absolute inset-0 bg-[radial-gradient(115%_90%_at_0%_0%,#0c3f27_0%,#072a1b_46%,#04140e_100%)]" />
              <div className="absolute -right-10 -top-20 h-64 w-64 rounded-full bg-[#f5b400]/20 blur-[110px]" />
              <div className="absolute -bottom-24 left-10 h-64 w-64 rounded-full bg-brand-500/25 blur-[110px]" />
              <div className="absolute inset-0 opacity-[0.1] [background-image:linear-gradient(to_right,#fff_1px,transparent_1px),linear-gradient(to_bottom,#fff_1px,transparent_1px)] [background-size:64px_64px] [mask-image:radial-gradient(70%_70%_at_25%_30%,#000,transparent)]" />
            </div>
            <div className="relative z-10 flex items-center justify-between gap-10">
              <div className="max-w-[54ch]">
                <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11.5px] font-medium text-white/75 backdrop-blur">
                  <Store size={14} className="text-[#f5b400]" strokeWidth={2} /> Seller storefront
                </span>
                <h2 className="mt-4 text-[32px] font-semibold leading-tight tracking-tight">
                  Have something to sell?
                </h2>
                <p className="mt-2 text-[15px] leading-relaxed text-white/65">
                  Reach buyers worldwide. Manage products, orders and payouts from one dashboard.
                </p>
              </div>
              <Link
                to="/become-seller"
                className="press inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-[#f5b400] px-6 text-[14px] font-bold text-[#10331f] transition hover:-translate-y-0.5 hover:brightness-105"
              >
                Start selling <ArrowRight size={16} />
              </Link>
            </div>
          </section>
        </Reveal>
      </div>

      {/* ================= MOBILE VIEW (unchanged) ================= */}
      <div className="lg:hidden">
      <div className="nav-space relative">
        <div className="page-glow" aria-hidden />

        <div className="relative">
          {/* Greeting — the one place a two-tone light title is allowed. */}
          <div className="px-5 pt-6">
            <h1 className="text-[30px] font-semibold leading-[1.1] tracking-tight text-fg">
              {greeting()}{firstName ? `, ${firstName}` : ''}
            </h1>
            <p className="text-[30px] font-semibold leading-[1.1] tracking-tight text-muted lg:text-[22px]">
              Pick up where you left off
            </p>
          </div>

          {/* Search — in normal flow, so it can never cover a section title. */}
          <div className="mt-4 px-5">
            <button
              type="button"
              onClick={() => nav('/search')}
              className="press flex h-11 w-full items-center gap-2.5 rounded-full border border-edge bg-surface px-4 text-left"
            >
              <Search size={17} className="shrink-0 text-faint" />
              <span className="flex-1 truncate text-[14px] text-muted">Search products, brands…</span>
              <Camera size={17} className="shrink-0 text-muted" />
              <Mic size={17} className="shrink-0 text-muted" />
            </button>
          </div>

          {/* Category shortcuts — text chips, no icons, green active state. */}
          <div className="mt-3">
            <div className="overflow-x-auto px-5 scroll-pl-5 no-scrollbar">
              <div className="flex items-center gap-2">
                <Link
                  to="/categories"
                  className="press inline-flex h-8 shrink-0 items-center rounded-full bg-solid px-3.5 text-[12.5px] font-semibold text-onbrand"
                >
                  All
                </Link>
                <Link
                  to="/hot-deals"
                  className="press inline-flex h-8 shrink-0 items-center rounded-full border border-edge bg-surface px-3.5 text-[12.5px] font-medium text-fg"
                >
                  <HotFlame size={14} /> Hot deals
                </Link>
                {stripCats.map((c) => (
                  <Link
                    key={c.key}
                    to={`/search?cat=${c.key}`}
                    className="press inline-flex h-8 shrink-0 items-center rounded-full border border-edge bg-surface px-3.5 text-[12.5px] font-medium text-fg"
                  >
                    {c.name}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Hero banner: carousel, managed in Admin → Hero images */}
          <HeroBanner />

          {/* Browse categories icon row */}
          <CategoryStrip cats={stripCats} />

          {/* Hot deals rail — the products an admin marked as hot. */}
          {!loading && hotDeals.length > 0 && (
            <section className="anchor-header mt-6">
              <div className="mb-3 flex items-end justify-between gap-3 px-5">
                <h2 className="min-w-0 truncate text-[26px] font-extrabold leading-none">
                  <HotDealsTitle />
                </h2>
                <Link
                  to="/hot-deals"
                  className="press inline-flex h-8 shrink-0 items-center gap-1 text-[12.5px] font-semibold text-accent"
                >
                  See all <ArrowUpRight size={13} />
                </Link>
              </div>
              <HScroll>
                {hotDeals.map((p) => (
                  <div key={p.id} className="rail-item snap-start">
                    <ProductCard product={p} eager />
                  </div>
                ))}
              </HScroll>
            </section>
          )}

          {/* Slim trust strip, below the first carousel */}
          <HomeHighlights />

          {/* Deal of the day — one compact promo, kept from the old home */}
          {deal && (
            <div className="mt-6 px-5">
              <Link
                to={`/product/${productSlug(deal.p)}`}
                className="press flex items-center gap-3 overflow-hidden rounded-[20px] border border-edge bg-surface p-2.5"
              >
                <ProductImage
                  src={deal.p.thumbnail || deal.p.images?.[0] || null}
                  fallbackSrc={deal.p.images?.[0] || null}
                  icon={categoryIcon(deal.p.name || '')}
                  className="h-[64px] w-[64px] shrink-0"
                  rounded="rounded-[14px]"
                  eager
                />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-deal">
                    <span className="rounded-full bg-deal px-1.5 py-0.5 text-[10px] font-semibold text-ondeal">−{deal.off}%</span>
                    Deal of the day
                  </p>
                  <p className="mt-1 line-clamp-1 text-[14px] font-medium leading-snug text-fg">{deal.p.name}</p>
                  <div className="mt-1"><Price amount={Number(deal.p.price)} size="sm" /></div>
                </div>
                <ArrowRight size={16} className="shrink-0 text-faint" />
              </Link>
            </div>
          )}

          {loading ? (
            <div className="mt-7 space-y-8 px-5">
              {[0, 1].map((s) => (
                <section key={s}>
                  <div className="mb-3 space-y-2">
                    <Skeleton className="h-2.5 w-20" />
                    <Skeleton className="h-5 w-36" />
                  </div>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                    {[0, 1, 2, 3].map((i) => <SkeletonCard key={i} />)}
                  </div>
                </section>
              ))}
            </div>
          ) : empty && netError ? (
            <EmptyState
              icon={<WifiOff size={24} />}
              title="You are not connected to the internet"
              body="Connect to the internet to load products. Your last items stay on this device."
              action={
                <button
                  onClick={load}
                  className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand"
                >
                  Try again
                </button>
              }
            />
          ) : empty ? (
            <EmptyState
              icon={<Search size={24} />}
              title="The shelves are being stocked"
              body="New products land here every week. Check back in a moment."
              action={
                <button
                  onClick={load}
                  className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand"
                >
                  Refresh
                </button>
              }
            />
          ) : (
            <>
              {officialGroups.map((g) => renderGroup(g))}

              {sellerGroups.length > 0 && (
                <div className="mx-5 mt-9 flex items-center gap-2.5">
                  <Store size={17} className="shrink-0 text-accent" />
                  <p className="text-[17px] font-semibold tracking-tight text-fg">Seller marketplace</p>
                </div>
              )}

              {sellerGroups.map((g) => renderGroup(g))}
            </>
          )}

          {/* Start selling */}
          <Reveal className="mt-9 px-5" y={16}>
            <section className="overflow-hidden rounded-[20px] border border-edge bg-surface p-5">
              <h2 className="text-[19px] font-semibold leading-tight tracking-tight text-fg">
                Have something to sell?
              </h2>
              <p className="mt-1.5 max-w-[42ch] text-[13.5px] leading-relaxed text-muted">
                Reach buyers worldwide. Manage products, orders and payouts from one dashboard.
              </p>
              <Link
                to="/become-seller"
                className="press mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-solid px-5 text-[13.5px] font-semibold text-onbrand"
              >
                Start selling <ArrowRight size={15} />
              </Link>
            </section>
          </Reveal>
        </div>
      </div>
      </div>
    </>
  );
}
