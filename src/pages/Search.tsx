import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, X, ChevronLeft, ChevronDown, Folder, Package, SlidersHorizontal, LayoutGrid, Rows3, ArrowUpDown, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product, Category } from '@/lib/types';
import ProductCard from '@/components/ProductCard';
import ProductCardDesktop from '@/components/ProductCardDesktop';
import DesktopFooter from '@/components/DesktopFooter';
import { useDesktopLang } from '@/lib/desktopLang';
import ProductImage from '@/components/ui/ProductImage';
import { categoryIcon } from '@/lib/categoryIcons';
import { Price } from '@/components/ui/Price';
import Skeleton, { SkeletonCard } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Sheet from '@/components/ui/Sheet';
import OfflineBanner from '@/components/OfflineBanner';
import { Screen } from '@/components/ui/Screen';
import { cn, discountPct } from '@/lib/utils';
import { normalizeFileKey } from '@/lib/media';
import { publicProducts } from '@/lib/productVisibility';

type SortKey = 'new' | 'price-asc' | 'price-desc' | 'discount';
type View = 'grid' | 'list';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'new', label: 'Newest' },
  { key: 'price-asc', label: 'Price: low to high' },
  { key: 'price-desc', label: 'Price: high to low' },
  { key: 'discount', label: 'Biggest discount' }
];

export default function Search() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const catId = params.get('cat');

  const [q, setQ] = useState('');
  const [subCats, setSubCats] = useState<Category[]>([]);
  const [category, setCategory] = useState<Category | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [catResults, setCatResults] = useState<Product[]>([]);
  const [catIds, setCatIds] = useState<string[]>([]);
  const [found, setFound] = useState<Product[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [topCats, setTopCats] = useState<Category[]>([]);
  const [sort, setSort] = useState<SortKey>('new');
  const [view, setView] = useState<View>('grid');
  const [sortOpen, setSortOpen] = useState(false);
  const { t } = useDesktopLang();
  const [browse, setBrowse] = useState<Product[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // SEQUENTIAL FETCH TO AVOID RATE LIMITS
  const enrichThumbnails = async (prods: Product[]) => {
    const result: Product[] = [];
    for (const p of prods) {
      const thumbKey = normalizeFileKey(p.thumbnail);
      if (thumbKey && !thumbKey.startsWith('http')) {
        try {
          const { data } = await supabase.functions.invoke('r2-download', { body: { fileKey: thumbKey } });
          if (data?.downloadUrl) {
            result.push({ ...p, thumbnail: data.downloadUrl });
            continue;
          }
        } catch (err) {
          console.error('Failed to load thumbnail', err);
        }
      }
      result.push(p);
    }
    return result;
  };

  useEffect(() => {
    supabase.from('categories').select('*').eq('is_active', true).is('parent_id', null).order('position')
      .then(({ data }) => setTopCats((data as Category[]) ?? []));
  }, []);

  // Desktop shop: when no category and no search term, show the catalogue.
  useEffect(() => {
    if (catId || q.trim()) return;
    let alive = true;
    setBrowseLoading(true);
    supabase
      .from('products')
      .select('*')
      .eq('is_active', true)
      .eq('is_listed', true)
      .order('created_at', { ascending: false })
      .limit(60)
      .then(({ data }) => {
        if (!alive) return;
        setBrowse(publicProducts(data));
        setBrowseLoading(false);
      });
    return () => { alive = false; };
  }, [catId, q]);

  useEffect(() => {
    if (!catId) {
      setCategory(null);
      setSubCats([]);
      setCatResults([]);
      setCatIds([]);
      return;
    }
    setCatIds([]);
    setLoading(true);
    setError(false);

    (async () => {
      try {
        const { data: cat } = await supabase.from('categories').select('*').eq('id', catId).maybeSingle();
        setCategory(cat);

        const { data: children } = await supabase.from('categories').select('*').eq('parent_id', catId).eq('is_active', true).order('name');

        if (children && children.length > 0) {
          setSubCats(children);
          setCatResults([]);
        } else {
          setSubCats([]);
          const { data: prods } = await supabase.from('products').select('*').eq('category_id', catId).eq('is_active', true).order('created_at', { ascending: false });
          setCatResults(await enrichThumbnails(publicProducts(prods)));
        }

        const ids = new Set<string>([catId]);
        let frontier = [catId];
        for (let depth = 0; depth < 4 && frontier.length; depth++) {
          const { data: kids } = await supabase.from('categories').select('id').in('parent_id', frontier).eq('is_active', true);
          frontier = (kids ?? []).map((k: { id: string }) => k.id).filter((id: string) => !ids.has(id));
          frontier.forEach((id) => ids.add(id));
        }
        setCatIds(Array.from(ids));
      } catch {
        setError(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [catId]);

  useEffect(() => {
    const raw = q.trim();
    if (!raw) { setFound([]); setSearchBusy(false); return; }
    if (catId && catIds.length === 0) { setSearchBusy(true); return; }

    setSearchBusy(true);
    const t = setTimeout(async () => {
      const term = raw.replace(/[%_,()]/g, '');
      let query = supabase.from('products').select('*').eq('is_active', true)
        .or(`name.ilike.%${term}%,description.ilike.%${term}%,brand.ilike.%${term}%`);
      if (catId) query = query.in('category_id', catIds);
      const { data, error: err } = await query.limit(60);
      if (err) setError(true);

      setFound(await enrichThumbnails(publicProducts(data)));
      setSearchBusy(false);
    }, 280);
    return () => clearTimeout(t);
  }, [q, catId, catIds]);

  const exitCategory = () => {
    params.delete('cat');
    setParams(params, { replace: true });
    setQ('');
  };

  const sortList = (list: Product[]) => {
    const copy = [...list];
    if (sort === 'price-asc') copy.sort((a, b) => Number(a.price) - Number(b.price));
    if (sort === 'price-desc') copy.sort((a, b) => Number(b.price) - Number(a.price));
    if (sort === 'discount') copy.sort((a, b) => {
      const da = discountPct(Number(a.price), a.compare_at_price ? Number(a.compare_at_price) : null);
      const db = discountPct(Number(b.price), b.compare_at_price ? Number(b.compare_at_price) : null);
      return db - da;
    });
    return copy;
  };

  const offFound = sortList(found.filter((p) => !(p as any).is_seller_product));
  const sellFound = sortList(found.filter((p) => (p as any).is_seller_product));
  const offCat = sortList(catResults.filter((p) => !(p as any).is_seller_product));
  const sellCat = sortList(catResults.filter((p) => (p as any).is_seller_product));
  const offBrowse = sortList(browse.filter((p) => !(p as any).is_seller_product));
  const sellBrowse = sortList(browse.filter((p) => (p as any).is_seller_product));

  // Desktop shop derived state
  const searching = !!q.trim();
  const hasCategory = !!catId;
  const showSubCats = hasCategory && subCats.length > 0 && !searching;
  const desktopBusy = searching ? searchBusy : hasCategory ? loading : browseLoading;
  const desktopOfficial = searching ? offFound : hasCategory ? offCat : offBrowse;
  const desktopSellers = searching ? sellFound : hasCategory ? sellCat : sellBrowse;
  const desktopCount = desktopOfficial.length + desktopSellers.length;
  const chip = (active: boolean) =>
    cn(
      'press h-9 rounded-full px-4 text-[12.5px] font-semibold transition',
      active
        ? 'bg-solid text-onbrand shadow-soft'
        : 'border border-hairline/[0.08] bg-surface text-muted hover:text-fg'
    );

  const resultCount = found.length || catResults.length;
  const showResults = q.trim() ? found.length > 0 : catResults.length > 0;

  const Grid = ({ official, sellers }: { official: Product[]; sellers: Product[] }) => (
    <div className="space-y-5">
      {official.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 product-grid">
          {official.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      )}

      {official.length > 0 && sellers.length > 0 && (
        <div className="flex items-center gap-2 pt-1">
          <span className="h-px flex-1 bg-hairline/10" />
          <span className="rounded-full bg-surface2 px-3 py-1 text-[11px] font-semibold text-muted">Seller listings</span>
          <span className="h-px flex-1 bg-hairline/10" />
        </div>
      )}

      {sellers.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 product-grid">
          {sellers.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      )}
    </div>
  );

  const List = ({ official, sellers }: { official: Product[]; sellers: Product[] }) => (
    <div className="space-y-2">
      {[...official, ...sellers].map((p) => (
        <Link key={p.id} to={`/product/${p.id}`} className="press card flex items-center gap-3 p-2.5">
          <ProductImage
            src={p.thumbnail || p.images?.[0] || null}
            fallbackSrc={p.images?.[0] || null}
            icon={categoryIcon(p.name || '')}
            className="h-16 w-16 shrink-0"
            rounded="rounded-tile"
            eager
          />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[13.5px] font-medium leading-snug text-fg">{p.name}</p>
            <p className="mt-0.5 truncate text-[11.5px] text-muted">{p.brand || 'Digital product'}</p>
            <div className="mt-1"><Price amount={Number(p.price)} size="sm" /></div>
          </div>
        </Link>
      ))}
    </div>
  );

  return (
    <>
      {/* ================= DESKTOP SHOP VIEW ================= */}
      <div className="hidden pb-6 pt-8 lg:block">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">{t('navShop')}</p>
            <h1 className="mt-2 truncate text-[40px] font-extrabold leading-none tracking-[-0.035em] text-fg">
              {hasCategory && category ? category.name : searching ? `Results for “${q.trim()}”` : t('footerShopAll')}
            </h1>
            <p className="mt-2.5 text-[14px] text-muted">
              {showSubCats
                ? `${subCats.length} ${t('navCategories').toLowerCase()}`
                : desktopBusy
                  ? 'Loading products…'
                  : `${desktopCount} ${t('statProducts').toLowerCase()}`}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-[340px] items-center gap-2.5 rounded-full border border-hairline/[0.09] bg-surface px-4 shadow-soft transition focus-within:border-accent/50">
              <SearchIcon size={16} className="shrink-0 text-faint" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={category ? `Search in ${category.name}` : 'Search products, brands'}
                className="min-w-0 flex-1 bg-transparent text-[13.5px] text-fg outline-none placeholder:text-faint"
              />
              {q && (
                <button onClick={() => setQ('')} aria-label="Clear" className="press grid h-5 w-5 shrink-0 place-items-center rounded-full bg-surface3">
                  <X size={12} className="text-muted" />
                </button>
              )}
            </div>

            <div className="relative">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                aria-label="Sort products"
                className="h-11 appearance-none rounded-full border border-hairline/[0.09] bg-surface pl-4 pr-9 text-[13px] font-semibold text-fg shadow-soft outline-none transition hover:bg-surface2 focus:border-accent/50"
              >
                {SORTS.map((s) => (
                  <option key={s.key} value={s.key}>{s.label}</option>
                ))}
              </select>
              <ChevronDown size={15} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted" />
            </div>
          </div>
        </div>

        {/* Category filter chips */}
        {topCats.length > 0 && (
          <div className="mt-7 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setQ('');
                params.delete('cat');
                setParams(params, { replace: true });
              }}
              className={chip(!catId)}
            >
              {t('footerShopAll')}
            </button>
            {topCats.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  params.set('cat', c.id);
                  setParams(params, { replace: true });
                }}
                className={chip(catId === c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}

        {hasCategory && subCats.length > 0 && !searching && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[12px] font-medium text-faint">{category?.name}:</span>
            {subCats.map((c) => (
              <button key={c.id} type="button" onClick={() => setParams({ cat: c.id })} className={chip(false)}>
                {c.name}
              </button>
            ))}
          </div>
        )}

        {error && !desktopBusy ? (
          <div className="mt-10">
            <EmptyState
              tone="danger"
              icon={<Package size={24} />}
              title="Something went wrong"
              body="We could not reach the shop. Check your connection and search again."
              action={
                <button onClick={() => setQ(q)} className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand">
                  Retry
                </button>
              }
            />
          </div>
        ) : desktopBusy ? (
          <div className="mt-8 grid grid-cols-4 gap-5 xl:grid-cols-5">
            {Array.from({ length: 10 }).map((_, i) => (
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
        ) : showSubCats ? (
          <div className="mt-8 grid grid-cols-4 gap-4">
            {subCats.map((c) => (
              <button
                key={c.id}
                onClick={() => setParams({ cat: c.id })}
                className="press flex items-center gap-3.5 rounded-2xl border border-hairline/[0.07] bg-surface p-4 text-left shadow-soft transition hover:-translate-y-1 hover:shadow-lift"
              >
                <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent/10 text-accent">
                  {c.image_url ? <img src={c.image_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Folder size={19} />}
                </span>
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold tracking-tight text-fg">{c.name}</span>
              </button>
            ))}
          </div>
        ) : desktopCount === 0 ? (
          <div className="mt-10">
            <EmptyState
              icon={<SearchIcon size={24} />}
              title={searching ? `No results for “${q.trim()}”` : hasCategory ? 'Nothing here yet' : 'The shelves are being stocked'}
              body={searching ? 'Check the spelling or try a more general word.' : 'New products land here every week. Check back in a moment.'}
              action={
                searching || hasCategory ? (
                  <button
                    onClick={() => {
                      setQ('');
                      params.delete('cat');
                      setParams(params, { replace: true });
                    }}
                    className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand"
                  >
                    {t('footerShopAll')}
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="mt-8 space-y-6">
            {desktopOfficial.length > 0 && (
              <div className="grid grid-cols-4 gap-5 xl:grid-cols-5">
                {desktopOfficial.map((p, i) => (
                  <ProductCardDesktop key={p.id} product={p} showQty eager={i < 5} />
                ))}
              </div>
            )}

            {desktopOfficial.length > 0 && desktopSellers.length > 0 && (
              <div className="flex items-center gap-3 pt-1">
                <span className="h-px flex-1 bg-hairline/[0.08]" />
                <span className="rounded-full bg-surface2 px-3 py-1 text-[11px] font-semibold text-muted">{t('sellerMarketplace')}</span>
                <span className="h-px flex-1 bg-hairline/[0.08]" />
              </div>
            )}

            {desktopSellers.length > 0 && (
              <div className="grid grid-cols-4 gap-5 xl:grid-cols-5">
                {desktopSellers.map((p, i) => (
                  <ProductCardDesktop key={p.id} product={p} showQty eager={i < 5} />
                ))}
              </div>
            )}
          </div>
        )}

        <DesktopFooter />
      </div>

      {/* ================= MOBILE VIEW (unchanged) ================= */}
      <div className="lg:hidden">
    <Screen>
      {/* Sticky search chrome */}
      <div className="pt-safe glass-strong sticky top-0 z-30 shadow-[0_1px_0_rgb(var(--line)/0.06)]">
        <div className="flex items-center gap-2 px-5 py-2">
          <button
            onClick={() => (catId ? exitCategory() : nav(-1))}
            aria-label="Back"
            className="press grid h-10 w-10 shrink-0 place-items-center rounded-full text-fg"
          >
            <ChevronLeft size={22} />
          </button>

          <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-surface2 px-3.5">
            <SearchIcon size={16} className="shrink-0 text-faint" />
            <input
              ref={searchInputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={category ? `Search in ${category.name}` : 'Search products, brands'}
              className="min-w-0 flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-faint"
            />
            {q && (
              <button onClick={() => setQ('')} aria-label="Clear" className="press grid h-5 w-5 place-items-center rounded-full bg-surface3">
                <X size={12} className="text-muted" />
              </button>
            )}
          </div>

          <button
            onClick={() => setSortOpen(true)}
            aria-label="Sort and filters"
            className="press grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 text-fg"
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>

        {/* Category shortcut chips */}
        {!catId && topCats.length > 0 && (
          <div className="overflow-x-auto px-5 pb-2.5 no-scrollbar">
            <div className="flex items-center gap-2">
              {topCats.slice(0, 14).map((c) => (
                <button
                  key={c.id}
                  onClick={() => setParams({ cat: c.id })}
                  className="press h-8 shrink-0 rounded-full bg-surface2 px-3.5 text-[12.5px] font-medium text-fg"
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <OfflineBanner />

      <div className="px-5 pt-3">
        {catId && !q && (
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {subCats.length > 0 ? <Folder size={15} className="text-accent" /> : <Package size={15} className="text-accent" />}
              <h1 className="truncate text-[17px] font-semibold tracking-tight text-fg">{category?.name ?? 'Category'}</h1>
            </div>
            {(showResults || loading) && (
              <div className="flex shrink-0 items-center gap-1 rounded-full bg-surface2 p-1">
                <button
                  onClick={() => setView('grid')}
                  aria-label="Grid view"
                  className={cn('press grid h-7 w-7 place-items-center rounded-full', view === 'grid' ? 'bg-surface text-fg' : 'text-muted')}
                >
                  <LayoutGrid size={13} />
                </button>
                <button
                  onClick={() => setView('list')}
                  aria-label="List view"
                  className={cn('press grid h-7 w-7 place-items-center rounded-full', view === 'list' ? 'bg-surface text-fg' : 'text-muted')}
                >
                  <Rows3 size={13} />
                </button>
              </div>
            )}
          </div>
        )}

        {q.trim() && !searchBusy && found.length > 0 && (
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[12.5px] text-muted">
              <span className="tnum font-semibold text-fg">{found.length}</span> result{found.length === 1 ? '' : 's'} for “{q.trim()}”
            </p>
            <button
              onClick={() => setSortOpen(true)}
              className="press inline-flex items-center gap-1 rounded-full bg-surface2 px-3 py-1.5 text-[12px] font-medium text-fg"
            >
              <ArrowUpDown size={12} /> {SORTS.find((s) => s.key === sort)?.label}
            </button>
          </div>
        )}

        {/* States */}
        {(searchBusy || (loading && !q)) && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        )}

        {error && !searchBusy && (
          <EmptyState
            tone="danger"
            icon={<Package size={24} />}
            title="Something went wrong"
            body="We could not reach the shop. Check your connection and search again."
            action={
              <button onClick={() => setQ(q)} className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand">
                Retry
              </button>
            }
          />
        )}

        {!error && !searchBusy && !loading && (
          <>
            {catId ? (
              q.trim() ? (
                found.length === 0 ? (
                  <EmptyState
                    icon={<SearchIcon size={24} />}
                    title={`No matches in ${category?.name ?? 'this category'}`}
                    body="Try a shorter word, or remove the category filter."
                    action={
                      <button onClick={exitCategory} className="press h-12 rounded-full bg-surface2 px-6 text-[14px] font-semibold text-fg">
                        Search everything
                      </button>
                    }
                  />
                ) : view === 'grid' ? (
                  <Grid official={offFound} sellers={sellFound} />
                ) : (
                  <List official={offFound} sellers={sellFound} />
                )
              ) : subCats.length > 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {subCats.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setParams({ cat: c.id })}
                      className="press card flex items-center gap-3 p-3 text-left"
                    >
                      <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-accent/10 text-accent">
                        {c.image_url ? <img src={c.image_url} alt="" className="h-full w-full object-cover" /> : <Folder size={17} />}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-fg">{c.name}</span>
                    </button>
                  ))}
                </div>
              ) : catResults.length === 0 ? (
                <EmptyState
                  icon={<Package size={24} />}
                  title="Nothing here yet"
                  body="This category has no active products right now."
                  action={
                    <Link to="/categories" className="press inline-flex h-12 items-center rounded-full bg-surface2 px-6 text-[14px] font-semibold text-fg">
                      Browse categories
                    </Link>
                  }
                />
              ) : view === 'grid' ? (
                <Grid official={offCat} sellers={sellCat} />
              ) : (
                <List official={offCat} sellers={sellCat} />
              )
            ) : (
              q.trim() ? (
                found.length === 0 ? (
                  <EmptyState
                    icon={<SearchIcon size={24} />}
                    title={`No results for “${q.trim()}”`}
                    body="Check the spelling or try a more general word."
                  />
                ) : view === 'grid' ? (
                  <Grid official={offFound} sellers={sellFound} />
                ) : (
                  <List official={offFound} sellers={sellFound} />
                )
              ) : (
                <div className="pt-6">
                  <p className="text-[13px] text-muted">Popular right now</p>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {topCats.slice(0, 8).map((c, i) => (
                      <button
                        key={c.id}
                        onClick={() => setParams({ cat: c.id })}
                        className="press card flex items-center gap-3 p-3 text-left"
                      >
                        <span
                          className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full text-accent"
                          style={{ background: `rgb(var(--brand) / ${0.08 + (i % 4) * 0.03})` }}
                        >
                          {c.image_url ? <img src={c.image_url} alt="" className="h-full w-full object-cover" /> : <Folder size={17} />}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-fg">{c.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )
            )}
          </>
        )}
      </div>

      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="Sort results">
        <div className="space-y-1">
          {SORTS.map((s) => (
            <button
              key={s.key}
              onClick={() => { setSort(s.key); setSortOpen(false); }}
              className="press flex w-full items-center justify-between rounded-tile px-3 py-3 text-left"
            >
              <span className={cn('text-[14px]', sort === s.key ? 'font-semibold text-fg' : 'text-muted')}>{s.label}</span>
              {sort === s.key && <Check size={16} className="text-accent" />}
            </button>
          ))}
        </div>
      </Sheet>
    </Screen>
      </div>
    </>
  );
}
