import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, X, ChevronLeft, Folder, Package, LayoutGrid } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product, Category } from '@/lib/types';
import HScroll from '@/components/HScroll';
import ProductCard from '@/components/ProductCard';

export default function Search() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const catId = params.get('cat');
  
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [subCats, setSubCats] = useState<Category[]>([]);
  const [category, setCategory] = useState<Category | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!catId) {
      setCategory(null);
      setSubCats([]);
      setResults([]);
      return;
    }
    setLoading(true);
    
    (async () => {
      const { data: cat } = await supabase.from('categories').select('*').eq('id', catId).maybeSingle();
      setCategory(cat);

      const { data: children } = await supabase.from('categories').select('*').eq('parent_id', catId).eq('is_active', true).order('name');
      
      if (children && children.length > 0) {
        setSubCats(children);
        setResults([]);
      } else {
        setSubCats([]);
        const { data: prods } = await supabase.from('products').select('*').eq('category_id', catId).eq('is_active', true).order('created_at', { ascending: false });
        setResults(prods || []);
      }
      setLoading(false);
    })();
  }, [catId]);

  useEffect(() => {
    if (catId) return; 
    if (!q.trim()) { setResults([]); setLoading(false); return; }
    
    setLoading(true);
    const t = setTimeout(async () => {
      const term = q.trim().replace(/[%_]/g, '');
      const { data } = await supabase.from('products').select('*').eq('is_active', true).or(`name.ilike.%${term}%,description.ilike.%${term}%,brand.ilike.%${term}%`).limit(40);
      setResults(data ?? []);
      setLoading(false);
    }, 280);
    return () => clearTimeout(t);
  }, [q, catId]);

  const exitCategory = () => {
    params.delete('cat');
    setParams(params, { replace: true });
  };

  // Determine if it's a carousel
  const isCarousel = false; // Forced to grid for folders

  return (
    <div className="min-h-screen bg-white pb-28">
      <div className="sticky top-0 z-30 bg-ink-50 safe-top rounded-b-[32px] shadow-[0_4px_24px_rgba(0,0,0,0.02)]">
        <div className="px-3 pt-3 pb-2">
          <div className="bg-brand-500 rounded-[28px] shadow-apple-lg overflow-hidden">
            <div className="px-4 py-3 flex items-center gap-2 min-w-0">
              <div className="flex-1 min-w-0 h-11 flex items-center gap-2 px-4 rounded-full bg-white shadow-sm">
                <SearchIcon size={16} className="text-ink-400 shrink-0" />
                <input
                  value={q}
                  onChange={(e) => { if (catId) exitCategory(); setQ(e.target.value); }}
                  placeholder={category ? `Search in ${category.name}…` : 'Search products…'}
                  className="flex-1 min-w-0 w-full bg-transparent outline-none text-sm text-ink-900 placeholder:text-ink-400"
                />
                {q && <button onClick={() => setQ('')} className="w-6 h-6 rounded-full bg-ink-900/10 flex items-center justify-center shrink-0"><X size={12} className="text-ink-700" /></button>}
              </div>
              {catId ? (
                <button onClick={exitCategory} className="h-11 px-3 text-white text-[13px] font-semibold active:opacity-70 transition shrink-0 flex items-center gap-1">
                  <ChevronLeft size={14} /> Back
                </button>
              ) : (
                <button onClick={() => nav(-1)} className="h-11 w-[68px] shrink-0 text-white text-[13px] font-semibold active:opacity-70 transition">Cancel</button>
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

            {loading ? (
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
            ) : results.length === 0 ? (
              <div className="mt-16 text-center">
                <div className="w-16 h-16 rounded-2xl bg-white border border-ink-900/[0.06] flex items-center justify-center mx-auto"><Package size={22} className="text-ink-400" /></div>
                <p className="mt-4 font-semibold text-sm">Nothing here yet</p>
              </div>
            ) : isCarousel ? (
              <HScroll>
                {results.map((p) => (
                  <div key={p.id} className="shrink-0 w-[150px] lg:w-[192px]">
                    <ProductCard product={p} />
                  </div>
                ))}
              </HScroll>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
                {results.map((p) => <ProductCard key={p.id} product={p} />)}
              </div>
            )}
          </>
        )}

        {!catId && (
          <>
            {loading ? (
               <p className="text-sm text-ink-500">Searching...</p>
            ) : q && results.length === 0 ? (
              <p className="text-sm text-ink-500">No results for "{q}"</p>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
                {results.map((p) => <ProductCard key={p.id} product={p} />)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
