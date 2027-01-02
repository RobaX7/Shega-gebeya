import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid, Package, Search as SearchIcon } from 'lucide-react';
import { assignCategoryIcons, categoryIcon } from '@/lib/categoryIcons';
import { supabase } from '@/lib/supabase';
import type { Category, Product } from '@/lib/types';
import { Screen, PageTitle } from '@/components/ui/Screen';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import ProductCardDesktop from '@/components/ProductCardDesktop';
import { discountPct, cn } from '@/lib/utils';
import { publicProducts } from '@/lib/productVisibility';
import { usePageMeta } from '@/hooks/usePageMeta';

type SortKey = 'new' | 'price-asc' | 'price-desc' | 'discount';

export default function Categories() {
  usePageMeta({
    title: 'Browse Categories | MelaSeek',
    description: 'Browse all product categories on MelaSeek, the global digital marketplace.',
    canonical: 'https://melaseek.com/categories',
    robots: 'index, follow',
  });
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // Desktop catalogue (loaded only when needed).
  const [products, setProducts] = useState<Product[]>([]);
  const [prodLoading, setProdLoading] = useState(true);
  const [selectedCat, setSelectedCat] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('new');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');

  const load = () => {
    setLoading(true);
    setError(false);
    supabase
      .from('categories')
      .select('*')
      .eq('is_active', true)
      .is('parent_id', null)
      .order('position')
      .then(({ data, error: err }) => {
        if (err) setError(true);
        setCats((data as Category[]) ?? []);
        setLoading(false);
      });
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    let alive = true;
    setProdLoading(true);
    supabase
      .from('products')
      .select('*')
      .eq('is_active', true)
      .eq('is_listed', true)
      .order('created_at', { ascending: false })
      .limit(300)
      .then(({ data, error: err }) => {
        if (!alive) return;
        if (err) setError(true);
        setProducts(publicProducts(data));
        setProdLoading(false);
      });
    return () => { alive = false; };
  }, []);

  // One glyph per category, resolved by name/slug — never by list position.
  const icons = useMemo(
    () => assignCategoryIcons(cats.map((c) => ({ id: c.id, name: c.name }))),
    [cats]
  );

  const shown = useMemo(() => {
    const min = minPrice === '' ? null : Number(minPrice);
    const max = maxPrice === '' ? null : Number(maxPrice);
    let list = products.filter((p) => {
      if (selectedCat && p.category_id !== selectedCat) return false;
      const price = Number(p.price);
      if (min !== null && !Number.isNaN(min) && price < min) return false;
      if (max !== null && !Number.isNaN(max) && price > max) return false;
      return true;
    });
    if (sort === 'price-asc') list = [...list].sort((a, b) => Number(a.price) - Number(b.price));
    if (sort === 'price-desc') list = [...list].sort((a, b) => Number(b.price) - Number(a.price));
    if (sort === 'discount') {
      list = [...list].sort((a, b) =>
        discountPct(Number(b.price), b.compare_at_price ? Number(b.compare_at_price) : null) -
        discountPct(Number(a.price), a.compare_at_price ? Number(a.compare_at_price) : null)
      );
    }
    return list;
  }, [products, selectedCat, sort, minPrice, maxPrice]);

  return (
    <>
      {/* ================= DESKTOP VIEW (>=1024px) ================= */}
      <div className="hidden desk:block">
        <div className="d-page px-6 pt-8 pb-16">
          <header className="mb-6">
            <h1 className="d-title">Browse</h1>
            <p className="mt-1 text-[15px] text-muted">Every category and product in one place.</p>
          </header>

          <div className="grid grid-cols-[240px_minmax(0,1fr)] items-start gap-8">
            {/* Sidebar: all categories with icons */}
            <aside className="d-card sticky top-[88px] max-h-[calc(100vh-112px)] overflow-y-auto p-2 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedCat(null)}
                className={cn(
                  'flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[15px] font-medium transition-colors',
                  selectedCat === null ? 'bg-accent/10 font-semibold text-accent' : 'text-fg hover:bg-surface2'
                )}
              >
                <LayoutGrid size={17} className="shrink-0" />
                All products
              </button>
              {loading
                ? Array.from({ length: 7 }).map((_, i) => (
                    <div key={i} className="flex h-11 items-center gap-2.5 px-3">
                      <Skeleton className="h-4 w-4 rounded" />
                      <Skeleton className="h-3 w-28 rounded" />
                    </div>
                  ))
                : cats.map((c) => {
                    const Icon = icons[c.id] ?? LayoutGrid;
                    const active = selectedCat === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCat(c.id)}
                        aria-current={active ? 'true' : undefined}
                        className={cn(
                          'flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[15px] font-medium transition-colors',
                          active ? 'bg-accent/10 font-semibold text-accent' : 'text-fg hover:bg-surface2'
                        )}
                      >
                        <Icon size={17} className="shrink-0 text-accent" />
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      </button>
                    );
                  })}
            </aside>

            {/* Right: filters + product grid */}
            <section aria-label="Products">
              <div className="d-card mb-4 flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="text-[15px] font-semibold text-fg">
                  {prodLoading ? 'Loading…' : `${shown.length} product${shown.length === 1 ? '' : 's'}`}
                </span>
                {selectedCat && (
                  <button
                    type="button"
                    onClick={() => setSelectedCat(null)}
                    className="rounded-full bg-surface2 px-3 py-1 text-[13px] font-medium text-muted hover:text-fg"
                  >
                    Clear category
                  </button>
                )}
                <span className="flex-1" />
                <label className="flex items-center gap-1.5 text-[13px] text-muted">
                  Price
                  <input
                    type="number"
                    inputMode="numeric"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    placeholder="Min"
                    aria-label="Minimum price"
                    className="h-9 w-[84px] rounded-full bg-surface2 px-3 text-[13px] text-fg outline-none placeholder:text-faint"
                  />
                  <span>–</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    placeholder="Max"
                    aria-label="Maximum price"
                    className="h-9 w-[84px] rounded-full bg-surface2 px-3 text-[13px] text-fg outline-none placeholder:text-faint"
                  />
                </label>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  aria-label="Sort products"
                  className="h-9 rounded-full bg-surface2 px-3 text-[13px] font-medium text-fg outline-none"
                >
                  <option value="new">Newest</option>
                  <option value="price-asc">Price: low to high</option>
                  <option value="price-desc">Price: high to low</option>
                  <option value="discount">Biggest discount</option>
                </select>
              </div>

              {prodLoading ? (
                <div className="grid grid-cols-4 gap-4">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="overflow-hidden rounded-[20px] border border-edge bg-surface">
                      <div className="skeleton aspect-square w-full" />
                      <div className="space-y-2 p-4">
                        <div className="skeleton h-3 w-4/5 rounded" />
                        <div className="skeleton h-3 w-1/2 rounded" />
                        <div className="skeleton mt-3 h-5 w-1/3 rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : error && cats.length === 0 ? (
                <EmptyState
                  tone="danger"
                  icon={<LayoutGrid size={24} />}
                  title="Could not load the shop"
                  body="Check your connection and try again."
                  action={
                    <button onClick={load} className="d-btn d-btn-primary">
                      Try again
                    </button>
                  }
                />
              ) : shown.length === 0 ? (
                <EmptyState
                  icon={<SearchIcon size={24} />}
                  title="No products match these filters"
                  body="Try a wider price range, or pick another category."
                  action={
                    <button
                      onClick={() => { setSelectedCat(null); setMinPrice(''); setMaxPrice(''); }}
                      className="d-btn d-btn-ghost"
                    >
                      Clear filters
                    </button>
                  }
                />
              ) : (
                <div className="grid grid-cols-4 gap-4">
                  {shown.map((p) => (
                    <ProductCardDesktop key={p.id} product={p} />
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* ================= MOBILE + TABLET VIEW (unchanged) ================= */}
      <div className="desk:hidden">
        <Screen navSpace>
          <div className="page-glow" aria-hidden />
          <PageTitle title="Browse" className="relative pt-4" />

          <div className="relative px-5 pt-5">
            {loading ? (
              <div className="grid grid-cols-4 gap-x-3 gap-y-6 sm:grid-cols-5">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="flex flex-col items-center gap-2">
                    <Skeleton className="h-16 w-16 rounded-full" />
                    <Skeleton className="h-2.5 w-12" />
                  </div>
                ))}
              </div>
            ) : error ? (
              <EmptyState
                tone="danger"
                icon={<LayoutGrid size={24} />}
                title="Could not load categories"
                body="Check your connection and try again."
                action={
                  <button onClick={load} className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand">
                    Try again
                  </button>
                }
              />
            ) : cats.length === 0 ? (
              <EmptyState
                icon={<Package size={24} />}
                title="No categories yet"
                body="The shop is being set up. Check back soon."
              />
            ) : (
              <div className="grid grid-cols-4 gap-x-2 gap-y-6 sm:grid-cols-5">
                {cats.map((c) => {
                  const Icon = icons[c.id] ?? LayoutGrid;
                  return (
                    <Link
                      key={c.id}
                      to={`/search?cat=${c.id}`}
                      className="press flex flex-col items-center gap-2 text-center"
                    >
                      <span className="cat-circle grid h-16 w-16 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                        <Icon size={24} strokeWidth={1.8} />
                      </span>
                      <span className="line-clamp-2 text-[11.5px] font-medium leading-tight text-fg">{c.name}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </Screen>
      </div>
    </>
  );
}
