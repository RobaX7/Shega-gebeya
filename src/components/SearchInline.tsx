import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search as SearchIcon, X, Clock, ArrowUpRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import ProductImage from '@/components/ui/ProductImage';
import { categoryIcon } from '@/lib/categoryIcons';
import { publicProducts } from '@/lib/productVisibility';
import { birr, cn, productSlug } from '@/lib/utils';

const RECENT_KEY = 'melaseek_recent_searches';

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveRecent(term: string) {
  const clean = term.trim();
  if (!clean) return;
  try {
    const next = [clean, ...readRecent().filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
}

/**
 * Search bar that types in place: live product suggestions and recent searches
 * open in a dropdown under the bar. Enter opens the full results page.
 */
export default function SearchInline({
  className,
  panelClassName,
  inputClassName
}: {
  className?: string;
  panelClassName?: string;
  inputClassName?: string;
}) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Product[]>([]);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const term = q.trim();

  // Outside tap closes the dropdown.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // Live suggestions, short delay so typing stays smooth.
  useEffect(() => {
    if (!term) { setResults([]); setBusy(false); return; }
    setBusy(true);
    const t = setTimeout(async () => {
      const safe = term.replace(/[%_,()]/g, '');
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('is_active', true)
        .or(`name.ilike.%${safe}%,brand.ilike.%${safe}%`)
        .order('created_at', { ascending: false })
        .limit(6);
      if (error) { setResults([]); setBusy(false); return; }
      setResults(publicProducts(data).slice(0, 6));
      setBusy(false);
    }, 200);
    return () => clearTimeout(t);
  }, [term]);

  const close = () => { setOpen(false); inputRef.current?.blur(); };

  const goSearch = (value: string) => {
    const clean = value.trim();
    if (!clean) { inputRef.current?.focus(); return; }
    saveRecent(clean);
    setRecent(readRecent());
    setQ(clean);
    close();
    nav(`/search?q=${encodeURIComponent(clean)}`);
  };

  const goProduct = (p: Product) => {
    if (term) { saveRecent(term); setRecent(readRecent()); }
    setQ('');
    close();
    nav(`/product/${productSlug(p)}`);
  };

  const clearRecent = () => {
    try { localStorage.removeItem(RECENT_KEY); } catch { /* ignore */ }
    setRecent([]);
    inputRef.current?.focus();
  };

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <div className="relative">
        <SearchIcon size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
        <input
          ref={inputRef}
          type="text"
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            if (e.key === 'Enter') { e.preventDefault(); goSearch(q); }
          }}
          placeholder="Search products, brands…"
          aria-label="Search products"
          autoComplete="off"
          spellCheck={false}
          className={cn(
            'h-11 w-full rounded-full border border-edge bg-surface2 pl-10 pr-9 text-left text-[14px] text-fg outline-none transition placeholder:text-faint focus:border-accent/50 focus:bg-surface focus:ring-[3px] focus:ring-accent/15',
            inputClassName
          )}
        />
        {q && (
          <button
            type="button"
            onClick={() => { setQ(''); inputRef.current?.focus(); }}
            aria-label="Clear search"
            className="press absolute right-2.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full bg-surface3 text-muted"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {open && (
        <div
          className={cn(
            'absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-[20px] border border-edge bg-surface p-1.5 shadow-lift',
            panelClassName
          )}
          role="listbox"
          aria-label="Search suggestions"
        >
          {term ? (
            <>
              {busy && results.length === 0 && (
                <p className="px-3 py-2.5 text-[12.5px] text-muted">Searching…</p>
              )}
              {!busy && results.length === 0 && (
                <p className="px-3 py-2.5 text-[12.5px] text-muted">No matches yet.</p>
              )}
              {results.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => goProduct(p)}
                  className="press flex w-full items-center gap-3 rounded-[14px] px-2 py-2 text-left hover:bg-surface2"
                >
                  <ProductImage
                    src={p.thumbnail || p.images?.[0] || null}
                    fallbackSrc={p.images?.[0] || null}
                    icon={categoryIcon(p.name || '')}
                    className="h-9 w-9 shrink-0"
                    rounded="rounded-[10px]"
                    eager
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-fg">{p.name}</span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-muted">{p.brand || 'Digital product'}</span>
                  </span>
                  <span className="tnum shrink-0 text-[12.5px] font-semibold text-accent">{birr(Number(p.price))}</span>
                </button>
              ))}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => goSearch(q)}
                className="press mt-1 flex w-full items-center justify-between gap-2 rounded-[14px] border-t border-edge px-3 py-2.5 text-left hover:bg-surface2"
              >
                <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-fg">
                  <SearchIcon size={14} className="shrink-0 text-accent" />
                  <span className="truncate">See all results for “{term}”</span>
                </span>
                <ArrowUpRight size={14} className="shrink-0 text-faint" />
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between px-3 pb-1 pt-1.5">
                <span className="text-[11.5px] font-semibold uppercase tracking-wide text-faint">Recent searches</span>
                {recent.length > 0 && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={clearRecent}
                    className="text-[11.5px] font-semibold text-accent"
                  >
                    Clear
                  </button>
                )}
              </div>
              {recent.length === 0 ? (
                <p className="px-3 pb-2 pt-1 text-[12.5px] text-muted">Type to search products and brands.</p>
              ) : (
                recent.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => goSearch(r)}
                    className="press flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2 text-left text-[13.5px] text-fg hover:bg-surface2"
                  >
                    <Clock size={14} className="shrink-0 text-faint" />
                    <span className="min-w-0 flex-1 truncate">{r}</span>
                  </button>
                ))
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
