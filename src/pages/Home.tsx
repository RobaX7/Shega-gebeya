import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Search, Store } from 'lucide-react';
import Header from '@/components/Header';
import ProductCard from '@/components/ProductCard';
import HScroll from '@/components/HScroll';
import DesktopHero from '@/components/DesktopHero';
import TrustStrip from '@/components/TrustStrip';
import CategoryStrip from '@/components/CategoryStrip';
import MobileHero from '@/components/MobileHero';
import MobileCategories from '@/components/MobileCategories';
import PopupNotification from '@/components/PopupNotification';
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

const ACCENTS = [
  { bar: 'bg-green-500', link: 'lg:text-green-700' },
  { bar: 'bg-blue-500', link: 'lg:text-blue-700' },
  { bar: 'bg-purple-500', link: 'lg:text-purple-700' },
  { bar: 'bg-amber-500', link: 'lg:text-amber-700' },
  { bar: 'bg-rose-500', link: 'lg:text-rose-700' },
  { bar: 'bg-teal-500', link: 'lg:text-teal-700' }
];

export default function Home() {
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
    <section key={g.key} className="mt-6 first:mt-2 lg:first:mt-6 lg:bg-white lg:rounded-3xl lg:border lg:border-ink-900/[0.06] lg:p-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[15px] font-bold tracking-tight lg:text-[20px] lg:flex lg:items-center lg:gap-2">
          <span className={`hidden lg:block w-1 h-5 rounded-full ${ACCENTS[gi % ACCENTS.length].bar}`} />
          {g.name}
        </h2>
        {g.key !== '__uncat__' && (
          <Link
            to={`/search?cat=${g.key}`}
            className={`${g.displayMode === 'carousel' ? '' : 'hidden lg:flex '}text-[12px] lg:text-[13px] font-semibold text-brand-600 ${ACCENTS[gi % ACCENTS.length].link} flex items-center gap-0.5 active:opacity-70 lg:hover:underline`}
          >
            See all <ChevronRight size={12} />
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
  );

  return (
    <>
      <PopupNotification />
      <Header showSearch />

      <div className="px-4 pt-4 pb-28">
        <MobileHero />
        <MobileCategories cats={stripCats} loading={loading} />
        <DesktopHero thumbs={officialGroups.flatMap((g) => g.products.slice(0, 1)).map((p) => p.thumbnail).filter((t): t is string => !!t)} />
        <TrustStrip />
        <CategoryStrip cats={stripCats} />

        {loading ? (
          <div className="space-y-8">
            {Array.from({ length: 2 }).map((_, s) => (
              <section key={s}>
                <div className="skeleton h-4 w-32 rounded mb-3" />
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="bg-white rounded-2xl overflow-hidden shadow-card">
                      <div className="skeleton aspect-square w-full" />
                      <div className="p-3">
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
        ) : officialGroups.length === 0 && sellerGroups.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-16 h-16 rounded-2xl bg-white border border-ink-900/[0.06] flex items-center justify-center mx-auto">
              <Search size={22} className="text-ink-400" />
            </div>
            <p className="mt-4 font-semibold text-sm">No products yet</p>
            <p className="text-xs text-ink-500 mt-1">New drops land soon.</p>
            <button onClick={load} className="mt-4 h-9 px-4 rounded-xl bg-ink-900 text-white text-xs font-semibold">Refresh</button>
          </div>
        ) : (
          <>
            {officialGroups.map((g, gi) => renderGroup(g, gi))}

            {sellerGroups.length > 0 && (
              <div className="mt-12 mb-6 flex items-center gap-4">
                <div className="h-px bg-ink-900/10 flex-1"></div>
                <div className="flex items-center gap-2 px-5 py-2.5 bg-brand-50 rounded-full border border-brand-100 shadow-sm">
                  <Store size={18} className="text-brand-600" />
                  <span className="text-[15px] font-extrabold text-brand-700 tracking-tight">Seller Marketplace</span>
                </div>
                <div className="h-px bg-ink-900/10 flex-1"></div>
              </div>
            )}

            {sellerGroups.map((g, gi) => renderGroup(g, gi + officialGroups.length))}
          </>
        )}
      </div>
    </>
  );
}
