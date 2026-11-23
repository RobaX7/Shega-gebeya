import Header from '@/components/Header';
import { useEffect, useState, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, X, ChevronLeft, Folder, Package, Store } from 'lucide-react';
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

  const searchInputRef = useRef<HTMLInputElement>(null);

  // SEQUENTIAL FETCH TO AVOID RATE LIMITS
  const enrichThumbnails = async (prods: Product[]) => {
    const result = [];
    for (const p of prods) {
      if (p.thumbnail && !p.thumbnail.startsWith('http')) {
        try {
          const { data } = await supabase.functions.invoke('r2-download', { body: { fileKey: p.thumbnail } });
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
        const enriched = await enrichThumbnails(prods || []);
        setCatResults(enriched);
      }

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
      const { data } = await query.limit(60);
      
      const enriched = await enrichThumbnails(data || []);
      setFound(enriched);
      setSearchBusy(false);
    }, 280);
    return () => clearTimeout(t);
  }, [q, catId, catIds]);

  const exitCategory = () => {
    params.delete('cat');
    setParams(params, { replace: true });
    setQ('');
  };

  const isCarousel = false;

  const offFound = found.filter(p => !(p as any).is_seller_product);
  const sellFound = found.filter(p => (p as any).is_seller_product);
  const offCat = catResults.filter(p => !(p as any).is_seller_product);
  const sellCat = catResults.filter(p => (p as any).is_seller_product);

  const RenderGrid = ({ official, sellers }: { official: Product[], sellers: Product[] }) => (
    <div className="space-y-6">
      {official.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
          {official.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      )}

      {official.length > 0 && sellers.length > 0 && (
        <div className="py-4 flex items-center gap-4">
          <div className="h-px bg-ink-900/10 flex-1"></div>
          <div className="flex items-center gap-2 px-4 py-2 bg-brand-50 rounded-full border border-brand-100 shadow-sm">
            <Store size={16} className="text-brand-600" />
            <span className="text-[13px] font-extrabold text-brand-700 tracking-tight">Seller Marketplace</span>
          </div>
          <div className="h-px bg-ink-900/10 flex-1"></div>
        </div>
      )}

      {sellers.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid">
          {sellers.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      )}
    </div>
  );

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
                  ref={searchInputRef}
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
                <RenderGrid official={offFound} sellers={sellFound} />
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
              <RenderGrid official={offCat} sellers={sellCat} />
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
                  <>
                    <p className="hidden lg:block text-[13px] text-ink-400 mb-4">
                      {found.length} result{found.length === 1 ? '' : 's'} for “{q}”
                    </p>
                    <RenderGrid official={offFound} sellers={sellFound} />
                  </>
                )}
              </>
            )}

            {!q && !searchBusy && (
              <div className="lg:hidden flex flex-col items-center justify-center pt-12 pb-10 px-4 text-center">
                <div className="relative w-[260px] h-[260px] mb-6">
                  <svg viewBox="0 0 200 200" className="w-full h-full drop-shadow-sm">
                    <path d="M 35 100 C 20 50, 60 20, 110 25 C 160 30, 185 70, 175 125 C 165 180, 100 190, 65 170 C 30 150, 50 150, 35 100 Z" fill="#eef8f3" />
                    <ellipse cx="105" cy="165" rx="65" ry="8" fill="#e5e5ea" opacity="0.6" />
                    <path d="M 40 60 L 50 50 M 35 80 L 45 75 M 160 60 L 170 50 M 175 80 L 185 75" stroke="#178a49" strokeWidth="4" strokeLinecap="round" />
                    <path d="M 150 45 L 165 30 M 160 100 L 175 95" stroke="#178a49" strokeWidth="4" strokeLinecap="round" />
                    <path d="M 30 100 C 50 100, 55 120, 65 145" stroke="#0a4a26" strokeWidth="10" strokeLinecap="round" fill="none" />
                    <path d="M 65 100 L 65 75 C 65 65, 95 65, 95 75 L 95 100 Z" fill="#178a49" />
                    <path d="M 80 65 C 80 50, 95 50, 95 65" stroke="#0a4a26" strokeWidth="5" strokeLinecap="round" fill="none" />
                    <path d="M 85 100 L 85 80 C 85 70, 115 70, 115 80 L 115 100 Z" fill="#F59E0B" />
                    <path d="M 100 70 C 100 55, 115 55, 115 70" stroke="#F59E0B" strokeWidth="5" strokeLinecap="round" fill="none" />
                    <path d="M 55 105 L 145 105 L 130 155 L 70 155 Z" fill="#0a4a26" strokeLinejoin="round" />
                    <circle cx="80" cy="165" r="10" fill="#0a4a26" />
                    <circle cx="80" cy="165" r="3.5" fill="white" />
                    <circle cx="130" cy="165" r="10" fill="#0a4a26" />
                    <circle cx="130" cy="165" r="3.5" fill="white" />
                  </svg>
                </div>
                <h2 className="text-[26px] font-extrabold text-[#0a4a26] tracking-tight mb-2">Search for products</h2>
                <p className="text-[15px] text-ink-400 font-medium leading-relaxed max-w-[280px] mb-8">Find amazing products from Shega Gebeya marketplace</p>
                <button onClick={() => searchInputRef.current?.focus()} className="bg-[#eef8f3] text-[#0a4a26] px-6 py-4 rounded-full font-bold text-[15px] flex items-center gap-2 hover:bg-[#d6efe2] transition-colors">
                  <SearchIcon size={18} strokeWidth={3} /> Start searching now
                </button>
              </div>
            )}

            {!q && !searchBusy && (
              <div className="hidden lg:block max-w-3xl mx-auto text-center mt-6">
                <div className="w-16 h-16 rounded-2xl bg-green-100 text-green-700 flex items-center justify-center mx-auto"><SearchIcon size={26} /></div>
                <h2 className="mt-5 text-[26px] font-bold tracking-tight">What are you looking for?</h2>
                <p className="mt-1.5 text-[14px] text-ink-400">Type a product name or brand, or jump into a category.</p>
                {topCats.length > 0 && (
                  <div className="mt-7 flex flex-wrap justify-center gap-2.5">
                    {topCats.slice(0, 18).map((c, i) => (
                      <button key={c.id} onClick={() => setParams({ cat: c.id })} className={`h-10 px-4 rounded-full border text-[14px] font-semibold transition hover:-translate-y-0.5 hover:shadow-md ${CHIPS[i % CHIPS.length]}`}>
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
