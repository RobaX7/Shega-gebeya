import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Search, Store } from 'lucide-react';
import Header from '@/components/Header';
import ProductCard from '@/components/ProductCard';
import HScroll from '@/components/HScroll';
import CategoryStrip from '@/components/CategoryStrip';
import MobileHero from '@/components/MobileHero';
import MobileCategories from '@/components/MobileCategories';
import PopupNotification from '@/components/PopupNotification';
import HomeHero from '@/components/home/HomeHero';
import Marquee from '@/components/home/Marquee';
import HomeHighlights from '@/components/home/HomeHighlights';
import Reveal from '@/components/home/Reveal';
import useSmoothScroll from '@/hooks/useSmoothScroll';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';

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

export default function Home() {
  useSmoothScroll();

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
    for (const c of (cats as CategoryInfo[]) ?? []) {
      catMap.set(c.id, c);
    }

    // FIX: Added .eq('is_listed', true) to hide Link-Only products
    const { data: prods } = await supabase
      .from('products')
      .select('*')
      .eq('is_active', true)
      .eq('is_listed', true)
      .order('created_at', { ascending: false })
      .limit(500);

    const enrichedProds: Product[] = [];
    for (const p of ((prods as Product[]) ?? [])) {
      if (p.thumbnail && !p.thumbnail.startsWith('http')) {
        try {
          const { data } = await supabase.functions.invoke('r2-download', { body: { fileKey: p.thumbnail } });
          if (data?.downloadUrl) {
            enrichedProds.push({ ...p, thumbnail: data.downloadUrl });
            continue;
          }
        } catch (err) {
          console.error('Failed to load thumbnail', err);
        }
      }
      enrichedProds.push(p);
    }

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

  useEffect(() => {
    load();
  }, [load]);

  const renderGroup = (g: Group, gi: number) => (
    <Reveal key={g.key} className="mt-7 lg:mt-6" y={22}>
      <section className="lg:rounded-[28px] lg:border lg:border-ink-900/[0.05] lg:bg-white lg:p-6">
        <div className="mb-3.5 flex items-end justify-between gap-3 lg:mb-4">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-600/60">
              {String(gi + 1).padStart(2, '0')} · Collection
            </p>
            <h2 className="mt-0.5 truncate text-[19px] font-extrabold tracking-tight text-ink-900 lg:text-[24px]">
              {g.name}
            </h2>
          </div>
          {g.key !== '__uncat__' && (
            <Link
              to={`/search?cat=${g.key}`}
              className={`${
                g.displayMode === 'carousel' ? 'inline-flex' : 'hidden lg:inline-flex'
              } h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink-900/[0.04] px-3.5 text-[12px] font-semibold text-ink-600 transition hover:bg-ink-900/[0.08] hover:text-ink-900`}
            >
              See all <ArrowUpRight size={13} />
            </Link>
          )}
        </div>

        {g.displayMode === 'carousel' ? (
          <HScroll>
            {g.products.map((p) => (
              <div key={p.id} className="shrink-0 w-[150px] lg:w-[192px]">
                <ProductCard product={p} />
              </div>
            ))}
          </HScroll>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
            {g.products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>
    </Reveal>
  );

  const empty = officialGroups.length === 0 && sellerGroups.length === 0;

  return (
    <>
      <PopupNotification />
      <Header showSearch />

      <div className="px-4 pt-3 pb-28 lg:px-6 lg:pt-4">
        <HomeHero />
        <Marquee />
        <HomeHighlights />

        <MobileCategories cats={stripCats} loading={loading} />
        <CategoryStrip cats={stripCats} />

        <section className="mt-8 lg:hidden">
          <div className="mb-3 flex items-end justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-600/70">Spotlight</p>
              <h2 className="mt-0.5 text-[19px] font-extrabold tracking-tight text-ink-900">Today&apos;s offers</h2>
            </div>
            <Link
              to="/categories"
              className="-mr-1 flex min-h-[40px] items-center gap-1 pl-2 text-[12.5px] font-semibold text-brand-700 active:opacity-70"
            >
              See all <ArrowRight size={14} strokeWidth={2.6} />
            </Link>
          </div>
          <MobileHero />
        </section>

        {loading ? (
          <div className="mt-8 space-y-8">
            {Array.from({ length: 2 }).map((_, s) => (
              <section key={s}>
                <div className="mb-3 flex items-end justify-between">
                  <div>
                    <div className="skeleton h-2.5 w-20 rounded" />
                    <div className="skeleton mt-2 h-5 w-40 rounded" />
                  </div>
                  <div className="skeleton h-9 w-24 rounded-full" />
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="overflow-hidden rounded-3xl bg-white shadow-apple lg:rounded-2xl">
                      <div className="skeleton aspect-square w-full" />
                      <div className="p-3.5">
                        <div className="skeleton h-3 w-3/4 rounded" />
                        <div className="skeleton h-3 w-1/2 rounded mt-2" />
                        <div className="skeleton h-4 w-1/3 rounded mt-2" />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : empty ? (
          <div className="mt-14 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-ink-900/[0.06] bg-white">
              <Search size={22} className="text-ink-400" />
            </div>
            <p className="mt-4 text-sm font-semibold">No products yet</p>
            <p className="mt-1 text-xs text-ink-500">New drops land soon.</p>
            <button
              onClick={load}
              className="mt-4 h-10 rounded-full bg-ink-900 px-5 text-xs font-semibold text-white transition hover:bg-ink-600"
            >
              Refresh
            </button>
          </div>
        ) : (
          <>
            {officialGroups.map((g, gi) => renderGroup(g, gi))}

            {sellerGroups.length > 0 && (
              <Reveal className="mt-11 mb-6" y={16}>
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-gradient-to-r from-transparent to-ink-900/10" />
                  <div className="flex items-center gap-2 rounded-full border border-brand-100 bg-brand-50 px-4 py-2 shadow-sm">
                    <Store size={15} className="text-brand-600" />
                    <span className="text-[12.5px] font-extrabold tracking-tight text-brand-700">Seller Marketplace</span>
                  </div>
                  <div className="h-px flex-1 bg-gradient-to-l from-transparent to-ink-900/10" />
                </div>
              </Reveal>
            )}

            {sellerGroups.map((g, gi) => renderGroup(g, gi + officialGroups.length))}
          </>
        )}

        <Reveal className="mt-10" y={22}>
          <section className="relative isolate overflow-hidden rounded-[28px] bg-[#06251a] px-6 py-8 text-white lg:px-10 lg:py-10">
            <div aria-hidden className="pointer-events-none absolute inset-0">
              <div className="absolute -right-10 -top-16 h-56 w-56 rounded-full bg-[#f5b400]/20 blur-[90px]" />
              <div className="absolute -bottom-20 left-0 h-56 w-56 rounded-full bg-brand-500/25 blur-[90px]" />
              <div className="absolute inset-0 opacity-[0.1] [background-image:linear-gradient(to_right,#fff_1px,transparent_1px),linear-gradient(to_bottom,#fff_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(70%_70%_at_30%_30%,#000,transparent)]" />
            </div>
            <div className="relative z-10 max-w-[54ch]">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#f5b400]">Open a storefront</p>
              <h2 className="mt-2 text-[22px] font-extrabold leading-tight tracking-tight lg:text-[30px]">
                Have something to sell?
              </h2>
              <p className="mt-2 text-[13px] leading-relaxed text-white/65 lg:text-[15px]">
                Reach buyers across Ethiopia with a Shega Gebeya storefront — manage products,
                orders and payouts from one dashboard.
              </p>
              <Link
                to="/become-seller"
                className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-[#f5b400] px-5 text-[13px] font-bold text-[#10331f] transition hover:-translate-y-0.5 hover:brightness-105"
              >
                Start selling <ArrowRight size={15} />
              </Link>
            </div>
          </section>
        </Reveal>
      </div>
    </>
  );
}
