import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Camera, Mic, Search, Store, Sparkles } from 'lucide-react';
import Header from '@/components/Header';
import ProductCard from '@/components/ProductCard';
import HScroll from '@/components/HScroll';
import CategoryStrip from '@/components/CategoryStrip';
import HomeHighlights from '@/components/home/HomeHighlights';
import PopupNotification from '@/components/PopupNotification';
import Reveal from '@/components/home/Reveal';
import useSmoothScroll from '@/hooks/useSmoothScroll';
import OfflineBanner from '@/components/OfflineBanner';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton, { SkeletonCard } from '@/components/ui/Skeleton';
import { SectionHead } from '@/components/ui/Screen';
import { Price } from '@/components/ui/Price';
import { useAuth } from '@/context/AuthContext';
import { cn, discountPct } from '@/lib/utils';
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

  // The compact search only pins while scrolling up. Scrolling down hides it,
  // so it can never sit on top of a section title you are reading.
  const [pinSearch, setPinSearch] = useState(true);
  useEffect(() => {
    let lastY = window.scrollY;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        const y = window.scrollY;
        const goingUp = y < lastY - 2;
        // Always visible at the top of the page; while deep in the list it only
        // comes back when you scroll up.
        setPinSearch(y < 120 || goingUp);
        lastY = y;
        raf = 0;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);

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

  useEffect(() => { load(); }, [load]);

  const allProducts = [...officialGroups, ...sellerGroups].flatMap((g) => g.products);
  const newest = allProducts.slice(0, 10);
  const deal = allProducts
    .map((p) => ({ p, off: discountPct(Number(p.price), p.compare_at_price ? Number(p.compare_at_price) : null) }))
    .filter((x) => x.off >= 15)
    .sort((a, b) => b.off - a.off)[0];

  const firstName = (profile?.full_name || '').trim().split(' ')[0];
  const empty = officialGroups.length === 0 && sellerGroups.length === 0;

  const renderGroup = (g: Group, gi: number) => (
    <Reveal key={g.key} className="mt-7" y={18}>
      <section>
        <SectionHead
          caption={`${g.products.length} item${g.products.length === 1 ? '' : 's'}`}
          title={g.name}
          action={
            g.key !== '__uncat__' ? (
              <Link
                to={`/search?cat=${g.key}`}
                className="press inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-surface2 px-3.5 text-[12.5px] font-semibold text-fg"
              >
                See all <ArrowUpRight size={13} />
              </Link>
            ) : null
          }
        />

        {g.displayMode === 'carousel' ? (
          <div className="pr-4">
            <HScroll>
              {g.products.map((p) => (
                <div key={p.id} className="w-[154px] shrink-0 lg:w-[200px]">
                  <ProductCard product={p} />
                </div>
              ))}
            </HScroll>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 px-4 product-grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {g.products.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        )}
      </section>
    </Reveal>
  );

  return (
    <>
      <PopupNotification />
      <Header />
      <OfflineBanner />

      <div className="nav-space">
        {/* Greeting */}
        <div className="px-4 pt-1">
          <h1 className="text-[30px] font-light leading-[1.1] tracking-tighter text-fg">
            {greeting()}{firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="text-[30px] font-light leading-[1.1] tracking-tighter text-muted lg:text-[22px]">
            Pick up where you left off
          </p>
        </div>

        {/*
          Search pins under the header instead of floating over the page as a
          fixed overlay. It stays in normal flow, so it can never cover a
          section title it has not scrolled past yet.
        */}
        <div
          className={cn(
            'sticky top-[calc(env(safe-area-inset-top)+56px)] z-20 mt-4 bg-canvas/95 px-4 py-2 backdrop-blur-xl transition-transform duration-300 ease-ios lg:hidden',
            pinSearch ? 'translate-y-0' : 'pointer-events-none -translate-y-[130%]'
          )}
          aria-hidden={!pinSearch}
        >
          <button
            type="button"
            onClick={() => nav('/search')}
            className="press flex h-12 w-full items-center gap-3 rounded-full bg-surface px-4 text-left shadow-soft ring-1 ring-inset ring-hairline/[0.06]"
          >
            <Search size={18} className="shrink-0 text-muted" />
            <span className="flex-1 truncate text-[14.5px] text-muted">Search products, brands…</span>
            <Camera size={18} className="shrink-0 text-muted" />
            <Mic size={18} className="shrink-0 text-muted" />
          </button>
        </div>

        {/* Category chips */}
        <div className="mt-2 px-4">
          <div className="-mx-4 overflow-x-auto px-4 no-scrollbar">
            <div className="flex items-center gap-2">
              <Link
                to="/categories"
                className="press inline-flex h-9 shrink-0 items-center rounded-full bg-fg px-4 text-[13px] font-semibold text-canvas"
              >
                All
              </Link>
              {stripCats.map((c) => (
                <Link
                  key={c.key}
                  to={`/search?cat=${c.key}`}
                  className="press inline-flex h-9 shrink-0 items-center rounded-full bg-surface2 px-4 text-[13px] font-medium text-fg"
                >
                  {c.name}
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* Featured deal — compact, tinted, one action */}
        {deal && (
          <div className="mt-5 px-4">
            <Link
              to={`/product/${deal.p.id}`}
              className="press flex items-center gap-3 overflow-hidden rounded-bento bg-surface p-2.5 shadow-soft"
            >
              <div className="h-[76px] w-[76px] shrink-0 overflow-hidden rounded-tile bg-surface2">
                {deal.p.thumbnail ? (
                  <img src={deal.p.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center text-faint"><Sparkles size={18} /></div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-accent">
                  {deal.off}% off today
                </p>
                <p className="mt-0.5 line-clamp-2 text-[14px] font-medium leading-snug text-fg">{deal.p.name}</p>
                <div className="mt-1"><Price amount={Number(deal.p.price)} size="sm" /></div>
              </div>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface2 text-fg">
                <ArrowRight size={16} />
              </span>
            </Link>
          </div>
        )}

        <HomeHighlights />
        <CategoryStrip cats={stripCats} />

        {/* New arrivals rail */}
        {!loading && newest.length > 0 && (
          <section className="mt-7">
            <SectionHead
              caption="Fresh in the shop"
              title="New arrivals"
              action={
                <Link
                  to="/categories"
                  className="press inline-flex h-9 items-center gap-1 rounded-full bg-surface2 px-3.5 text-[12.5px] font-semibold text-fg"
                >
                  Browse <ArrowUpRight size={13} />
                </Link>
              }
            />
            <div className="pr-4">
              <HScroll>
                {newest.map((p) => (
                  <div key={p.id} className="w-[154px] shrink-0 lg:w-[200px]">
                    <ProductCard product={p} />
                  </div>
                ))}
              </HScroll>
            </div>
          </section>
        )}

        {loading ? (
          <div className="mt-7 space-y-8 px-4">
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
                className="press h-12 rounded-full bg-accent px-6 text-[14px] font-semibold text-onbrand"
              >
                Refresh
              </button>
            }
          />
        ) : (
          <>
            {officialGroups.map((g, gi) => renderGroup(g, gi))}

            {sellerGroups.length > 0 && (
              <div className="mx-4 mt-9 flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-accent/10 text-accent">
                  <Store size={15} />
                </span>
                <div>
                  <p className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-faint">Independent</p>
                  <p className="text-[17px] font-semibold tracking-tight text-fg">Seller marketplace</p>
                </div>
              </div>
            )}

            {sellerGroups.map((g, gi) => renderGroup(g, gi + officialGroups.length))}
          </>
        )}

        {/* Start selling */}
        <Reveal className="mt-9 px-4" y={16}>
          <section className="overflow-hidden rounded-bento bg-surface p-5 shadow-soft">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-accent">Open a storefront</p>
            <h2 className="mt-1.5 text-[22px] font-light leading-tight tracking-tighter text-fg">
              Have something to sell?
            </h2>
            <p className="mt-1.5 max-w-[42ch] text-[13.5px] leading-relaxed text-muted">
              Reach buyers across Ethiopia. Manage products, orders and payouts from one dashboard.
            </p>
            <Link
              to="/become-seller"
              className="press mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-[13.5px] font-semibold text-onbrand"
            >
              Start selling <ArrowRight size={15} />
            </Link>
          </section>
        </Reveal>
      </div>
    </>
  );
}
