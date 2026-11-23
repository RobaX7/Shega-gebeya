import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, X, ChevronLeft, Folder, Package, LayoutGrid } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product, Category } from '@/lib/types';
import HScroll from '@/components/HScroll';
import ProductCard from '@/components/ProductCard';

const CHIPS = [
  'bg-green-50 border-green-200 text-green-800',
  'bg-blue-50 border-blue-200 text-blue-800',
  'bg-purple-50 border-purple-200 text-purple-800',
  'bg-amber-50 border-amber-200 text-amber-800',
  'bg-rose-50 border-rose-200 text-rose-800',
  'bg-teal-50 border-teal-200 text-teal-800'
];

export default function Search() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const catId = params.get('cat');
  
  const [q, setQ] = useState('');
  const [subCats, setSubCats] = useState<Category[]>([]);
  const [category, setCategory] = useState<Category | null>(null);
  const [loading, setLoading] = useState(false);
  const [catResults, setCatResults] = useState<Product[]>([]);
  const [catIds, setCatIds] = useState<string[]>([]);
  const [found, setFound] = useState<Product[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [topCats, setTopCats] = useState<Category[]>([]);

  useEffect(() => {
    supabase.from('categories').select('*').eq('is_active', true).is('parent_id', null).order('position').then(({ data }) => setTopCats((data as Category[]) ?? []));
  }, []);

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
    
    (async () => {
      const { data: cat } = await supabase.from('categories').select('*').eq('id', catId).maybeSingle();
      setCategory(cat);

      const { data: children } = await supabase.from('categories').select('*').eq('parent_id', catId).eq('is_active', true).order('name');
      
      if (children && children.length > 0) {
        setSubCats(children);
        setCatResults([]);
      } else {
        setSubCats([]);
        const { data: prods } = await supabase.from('products').select('*').eq('category_id', catId).eq('is_active', true).order('created_at', { ascending: false });
        setCatResults(prods || []);
      }

      // every category id inside this one (sub-folders, sub-sub-folders…) so search can stay inside it
      const ids = new Set<string>([catId]);
      let frontier = [catId];
      for (let depth = 0; depth < 4 && frontier.length; depth++) {
        const { data: kids } = await supabase.from('categories').select('id').in('parent_id', frontier).eq('is_active', true);
        frontier = (kids ?? []).map((k: { id: string }) => k.id).filter((id: string) => !ids.has(id));
        frontier.forEach((id) => ids.add(id));
      }
      setCatIds(Array.from(ids));
      setLoading(false);
    })();
  }, [catId]);

  // Search: whole store, or only inside the open category (and its sub-folders)
  useEffect(() => {
    const raw = q.trim();
    if (!raw) { setFound([]); setSearchBusy(false); return; }
    if (catId && catIds.length === 0) { setSearchBusy(true); return; } // category ids still loading

    setSearchBusy(true);
    const t = setTimeout(async () => {
      const term = raw.replace(/[%_,()]/g, '');
      let query = supabase.from('products').select('*').eq('is_active', true)
        .or(`name.ilike.%${term}%,description.ilike.%${term}%,brand.ilike.%${term}%`);
      if (catId) query = query.in('category_id', catIds);
      const { data } = await query.limit(60);
      setFound(data ?? []);
      setSearchBusy(false);
    }, 280);
    return () => clearTimeout(t);
  }, [q, catId, catIds]);

  const exitCategory = () => {
    params.delete('cat');
    setParams(params, { replace: true });
    setQ('');
  };

  // Determine if it's a carousel
  const isCarousel = false; // Forced to grid for folders

  return (
    <div className="min-h-screen bg-white lg:bg-transparent pb-28">
      <Header desktopOnly />
      <div className="sticky top-0 z-30 bg-ink-50 safe-top rounded-b-[32px] shadow-[0_4px_24px_rgba(0,0,0,0.02)] lg:static lg:bg-transparent lg:shadow-none lg:rounded-none lg:pt-4">
        <div className="px-3 pt-3 pb-2">
          <div className="bg-brand-500 rounded-[28px] shadow-apple-lg overflow-hidden lg:bg-transparent lg:shadow-none lg:max-w-3xl lg:mx-auto">
            <div className="px-4 py-3 flex items-center gap-2 min-w-0">
              <div className="flex-1 min-w-0 h-11 flex items-center gap-2 px-4 rounded-full bg-white shadow-sm lg:h-14 lg:px-6 lg:shadow-apple lg:border lg:border-ink-900/10">
                <SearchIcon size={16} className="text-ink-400 shrink-0" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={category ? `Search in ${category.name}…` : 'Search products…'}
                  className="flex-1 min-w-0 w-full bg-transparent outline-none text-sm lg:text-[16px] text-ink-900 placeholder:text-ink-400"
                />
                {q && <button onClick={() => setQ('')} className="w-6 h-6 rounded-full bg-ink-900/10 flex items-center justify-center shrink-0"><X size={12} className="text-ink-700" /></button>}
              </div>
              {catId ? (
                <button onClick={exitCategory} className="h-11 px-3 text-white lg:text-ink-900 text-[13px] font-semibold active:opacity-70 transition shrink-0 flex items-center gap-1">
                  <ChevronLeft size={14} /> Back
                </button>
              ) : (
                <button onClick={() => nav(-1)} className="h-11 w-[68px] shrink-0 text-white lg:text-ink-900 text-[13px] font-semibold active:opacity-70 transition">Cancel</button>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="px-4 pt-5">
        {catId && (
          <>
            <div className="flex items-center gap-2 mb-4">
              {subCats.length > 0 ? <Folder size={16} className="text-brand-600" /> : <Package size={16} className="text-brand-600" />}
              <h1 className="text-[18px] font-bold tracking-tight">{category?.name ?? 'Category'}</h1>
            </div>

            {q.trim() ? (
              searchBusy ? (
                <p className="text-sm text-ink-500">Searching…</p>
              ) : found.length === 0 ? (
                <p className="text-sm text-ink-500">No results for “{q.trim()}” in {category?.name ?? 'this category'}</p>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
                  {found.map((p) => <ProductCard key={p.id} product={p} />)}
                </div>
              )
            ) : loading ? (
               <p className="text-sm text-ink-500">Loading...</p>
            ) : subCats.length > 0 ? (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
                {subCats.map(c => (
                  <button key={c.id} onClick={() => setParams({ cat: c.id })} className="bg-white rounded-2xl shadow-card p-4 flex flex-col items-center justify-center gap-2 border border-ink-900/[0.06] active:scale-95 transition">
                    <div className="w-12 h-12 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
                       {c.image_url ? <img src={c.image_url} className="w-full h-full object-cover rounded-xl" /> : <Folder size={20} />}
                    </div>
                    <span className="text-sm font-bold text-ink-900">{c.name}</span>
                  </button>
                ))}
              </div>
            ) : catResults.length === 0 ? (
              <div className="mt-16 text-center">
                <div className="w-16 h-16 rounded-2xl bg-white border border-ink-900/[0.06] flex items-center justify-center mx-auto"><Package size={22} className="text-ink-400" /></div>
                <p className="mt-4 font-semibold text-sm">Nothing here yet</p>
              </div>
            ) : isCarousel ? (
              <HScroll>
                {catResults.map((p) => (
                  <div key={p.id} className="shrink-0 w-[150px] lg:w-[192px]">
                    <ProductCard product={p} />
                  </div>
                ))}
              </HScroll>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
                {catResults.map((p) => <ProductCard key={p.id} product={p} />)}
              </div>
            )}
          </>
        )}

        {!catId && (
          <>
            {searchBusy ? (
               <p className="text-sm text-ink-500">Searching...</p>
            ) : q && found.length === 0 ? (
              <p className="text-sm text-ink-500">No results for "{q}"</p>
            ) : (
              <>
                {q && found.length > 0 && (
                  <p className="hidden lg:block text-[13px] text-ink-400 mb-4">
                    {found.length} result{found.length === 1 ? '' : 's'} for “{q}”
                  </p>
                )}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
                  {found.map((p) => <ProductCard key={p.id} product={p} />)}
                </div>
              </>
            )}

            {/* Desktop only: empty state */}
            {!q && !searchBusy && (
              <div className="hidden lg:block max-w-3xl mx-auto text-center mt-6">
                <div className="w-16 h-16 rounded-2xl bg-green-100 text-green-700 flex items-center justify-center mx-auto">
                  <SearchIcon size={26} />
                </div>
                <h2 className="mt-5 text-[26px] font-bold tracking-tight">What are you looking for?</h2>
                <p className="mt-1.5 text-[14px] text-ink-400">Type a product name or brand, or jump into a category.</p>
                {topCats.length > 0 && (
                  <div className="mt-7 flex flex-wrap justify-center gap-2.5">
                    {topCats.slice(0, 18).map((c, i) => (
                      <button
                        key={c.id}
                        onClick={() => setParams({ cat: c.id })}
                        className={`h-10 px-4 rounded-full border text-[14px] font-semibold transition hover:-translate-y-0.5 hover:shadow-md ${CHIPS[i % CHIPS.length]}`}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
