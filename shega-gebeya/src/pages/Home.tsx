import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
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

interface ProductWithCat extends Product {
  category?: CategoryInfo | null;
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
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [stripCats, setStripCats] = useState<{ key: string; name: string; image: string | null }[]>([]);

  const load = useCallback(async () => {
    setLoading(true);

    // 1. Fetch ALL categories (active + inactive) for name/order lookup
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

    // 2. Fetch EVERY active product (with its category joined if possible)
    const { data: prods } = await supabase
      .from('products')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(500);

    // 3. Group products by their actual category_id
    const buckets = new Map<string, Group>();

    for (const p of ((prods as Product[]) ?? [])) {
      const catId = p.category_id ?? null;
      const cat = catId ? catMap.get(catId) : null;

      // Skip products whose category is inactive — but only if the category exists
      // If the category doesn't exist at all, keep the product under "Uncategorized"
      if (cat && cat.is_active === false) continue;

      const key = catId ?? '__uncat__';
      const name = cat?.name ?? 'Uncategorized';
      const dm: 'grid' | 'carousel' =
        cat?.display_mode === 'carousel' ? 'carousel' : 'grid';
      const position = cat?.position ?? 9999;

      if (!buckets.has(key)) {
        buckets.set(key, { key, name, displayMode: dm, position, image: cat?.image_url ?? null, products: [] });
      }
      buckets.get(key)!.products.push(p);
    }

    const list = Array.from(buckets.values()).sort((a, b) => {
      if (a.key === '__uncat__') return 1;
      if (b.key === '__uncat__') return -1;
      return a.position - b.position;
    });

    setGroups(list);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <PopupNotification />
      <Header showSearch />

      <div className="px-4 pt-4 pb-28">
        <MobileHero />
        <MobileCategories cats={stripCats} loading={loading} />
        <DesktopHero thumbs={groups.flatMap((g) => g.products.slice(0, 1)).map((p) => p.thumbnail).filter((t): t is string => !!t)} />
        <TrustStrip />
        <CategoryStrip cats={stripCats} />

        {loading ? (
          <div className="space-y-8">
            {Array.from({ length: 2 }).map((_, s) => (
              <section key={s}>
                <div className="skeleton h-4 w-32 rounded mb-3" />
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div
                      key={i}
                      className="bg-white rounded-2xl overflow-hidden shadow-card"
                    >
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
        ) : groups.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-16 h-16 rounded-2xl bg-white border border-ink-900/[0.06] flex items-center justify-center mx-auto">
              <Search size={22} className="text-ink-400" />
            </div>
            <p className="mt-4 font-semibold text-sm">No products yet</p>
            <p className="text-xs text-ink-500 mt-1">New drops land soon.</p>
            <button
              onClick={load}
              className="mt-4 h-9 px-4 rounded-xl bg-ink-900 text-white text-xs font-semibold"
            >
              Refresh
            </button>
          </div>
        ) : (
          groups.map((g, gi) => (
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
          ))
        )}
      </div>
    </>
  );
}
