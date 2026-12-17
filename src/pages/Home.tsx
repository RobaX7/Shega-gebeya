import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Camera, Mic, Search, Store } from 'lucide-react';
import ProductCard from '@/components/ProductCard';
import HScroll from '@/components/HScroll';
import HeroBanner from '@/components/home/HeroBanner';
import DesktopHome from '@/components/home/DesktopHome';
import CategoryStrip from '@/components/CategoryStrip';
import HomeHighlights from '@/components/home/HomeHighlights';
import PopupNotification from '@/components/PopupNotification';
import Reveal from '@/components/home/Reveal';
import useSmoothScroll from '@/hooks/useSmoothScroll';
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
import { discountPct } from '@/lib/utils';
import type { Product } from '@/lib/types';
import { publicProducts } from '@/lib/productVisibility';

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

  const [officialGroups, setOfficialGroups] = useState<Group[]>([]);
  const [sellerGroups, setSellerGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [stripCats, setStripCats] = useState<{ key: string; name: string; image: string | null }[]>([]);

  const load = useCallback(async () => {
    setLoading(true);

    const { data: cats } = await supabase
      .from('categories')
      .select('id, name, position, is_active, display_mode, image_url, parent_id');

    setStripCats(
      ((cats as CategoryInfo[]) ?? [])
        .filter((c) => c.is_active !== false && !c.parent_id)
        .sort((a, b) => a.position - b.position)
        .map((c) => ({ key: c.id, name: c.name, image: c.image_url ?? null }))
    );

    const catMap = new Map<string, CategoryInfo>();
    for (const c of (cats as CategoryInfo[]) ?? []) catMap.set(c.id, c);

    // Only listed products (Link-Only products stay hidden)
    const { data: prods } = await supabase
      .from('products')
      .select('*')
      .eq('is_active', true)
      .eq('is_listed', true)
      .order('created_at', { ascending: false })
      .limit(500);

    // References (https URL or R2 key) are resolved once, inside the shared
    // ProductImage. Resolving them here, one product at a time, was what made
    // a cold Home paint grey boxes for seconds.
    const enrichedProds: Product[] = publicProducts(prods as Product[]);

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
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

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
      <DesktopHome
        officialGroups={officialGroups}
        sellerGroups={sellerGroups}
        stripCats={stripCats}
        hotDeals={hotDeals}
        loading={loading}
        empty={empty}
        onRefresh={load}
      />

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
              className="press flex h-11 w-full items-center gap-2.5 rounded-full border border-hairline/[0.06] bg-surface px-4 text-left"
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
                  className="press inline-flex h-8 shrink-0 items-center rounded-full border border-hairline/[0.06] bg-surface px-3.5 text-[12.5px] font-medium text-fg"
                >
                  <HotFlame size={14} /> Hot deals
                </Link>
                {stripCats.map((c) => (
                  <Link
                    key={c.key}
                    to={`/search?cat=${c.key}`}
                    className="press inline-flex h-8 shrink-0 items-center rounded-full border border-hairline/[0.06] bg-surface px-3.5 text-[12.5px] font-medium text-fg"
                  >
                    {c.name}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Hero banner carousel */}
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
                to={`/product/${deal.p.id}`}
                className="press flex items-center gap-3 overflow-hidden rounded-[20px] border border-hairline/[0.06] bg-surface p-2.5"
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
            <section className="overflow-hidden rounded-[20px] border border-hairline/[0.06] bg-surface p-5">
              <h2 className="text-[19px] font-semibold leading-tight tracking-tight text-fg">
                Have something to sell?
              </h2>
              <p className="mt-1.5 max-w-[42ch] text-[13.5px] leading-relaxed text-muted">
                Reach buyers across Ethiopia. Manage products, orders and payouts from one dashboard.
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
