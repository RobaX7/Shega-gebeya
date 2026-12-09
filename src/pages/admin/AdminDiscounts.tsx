import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { birr, discountPct } from '@/lib/utils';
import { Percent, Search, Loader2, Package, X } from 'lucide-react';
import type { Product } from '@/lib/types';
import { useToast } from '@/context/ToastContext';

/** The price a discount is measured from: the old "compared at" price, or the current price. */
function basePrice(p: Product): number {
  const cmp = p.compare_at_price ? Number(p.compare_at_price) : 0;
  const price = Number(p.price) || 0;
  return cmp > 0 ? cmp : price;
}

function hasDiscount(p: Product): boolean {
  const cmp = p.compare_at_price ? Number(p.compare_at_price) : 0;
  return cmp > Number(p.price);
}

async function setDiscount(p: Product, pct: number) {
  const base = basePrice(p);
  if (!base) return null;
  const price = Math.max(1, Math.round((base * (100 - pct)) / 100));
  return supabase.from('products').update({ price, compare_at_price: base }).eq('id', p.id);
}

async function clearDiscount(p: Product) {
  const cmp = p.compare_at_price ? Number(p.compare_at_price) : 0;
  if (!cmp) return null;
  const price = cmp > Number(p.price) ? cmp : Number(p.price);
  return supabase.from('products').update({ price, compare_at_price: null }).eq('id', p.id);
}

const QUICK = [10, 20, 30, 50];

export default function AdminDiscounts() {
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [pct, setPct] = useState('20');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const { push } = useToast();

  const load = async () => {
    const { data } = await supabase
      .from('products')
      .select('*')
      .order('created_at', { ascending: false });
    setItems((data as Product[]) ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const discounted = useMemo(() => items.filter(hasDiscount), [items]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? items.filter((p) => (p.name || '').toLowerCase().includes(q)) : items;
    return list.slice(0, 60);
  }, [items, query]);

  const runBulk = async (list: Product[], mode: 'apply' | 'clear', percent: number) => {
    if (list.length === 0) return;
    setBusy(mode);
    setDone(0);
    setTotal(list.length);
    let failed = 0;

    // Small batches: PostgREST has no way to compute a price, so each row is one update.
    for (let i = 0; i < list.length; i += 8) {
      const chunk = list.slice(i, i + 8);
      const results = await Promise.all(
        chunk.map((p) => (mode === 'apply' ? setDiscount(p, percent) : clearDiscount(p)))
      );
      failed += results.filter((r) => r && r.error).length;
      setDone(Math.min(i + chunk.length, list.length));
    }

    setBusy(null);
    await load();
    if (failed) push(`${failed} products could not be updated`, 'error');
    else push(mode === 'apply' ? `Discount set on ${list.length} products` : `Discount removed from ${list.length} products`, 'success');
  };

  const applyAll = () => {
    const n = Number(pct);
    if (!n || n < 1 || n > 90) return push('Enter a discount between 1 and 90', 'error');
    if (!confirm(`Set a ${n}% discount on all ${items.length} products?`)) return;
    runBulk(items, 'apply', n);
  };

  const clearAll = () => {
    if (discounted.length === 0) return push('No discounts to remove', 'error');
    if (!confirm(`Remove the discount from ${discounted.length} products?`)) return;
    runBulk(discounted, 'clear', 0);
  };

  const one = async (p: Product, n: number) => {
    setBusy(p.id);
    const { error } = (await setDiscount(p, n)) ?? { error: null };
    setBusy(null);
    if (error) return push(error.message, 'error');
    push(`${n}% off ${p.name}`, 'success');
    load();
  };

  const removeOne = async (p: Product) => {
    setBusy(p.id);
    const { error } = (await clearDiscount(p)) ?? { error: null };
    setBusy(null);
    if (error) return push(error.message, 'error');
    push('Discount removed', 'success');
    load();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-bold">Discounts</h2>
        <span className="text-[11px] text-ink-500">
          {discounted.length} of {items.length} products on sale
        </span>
      </div>

      {/* ALL PRODUCTS */}
      <div className="bg-white rounded-2xl shadow-sm border border-ink-900/[0.06] p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-700 flex items-center justify-center">
            <Percent size={20} />
          </div>
          <div>
            <p className="text-sm font-bold text-ink-900">All products</p>
            <p className="text-[11px] text-ink-500">One discount for the whole catalogue</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              type="number"
              min={1}
              max={90}
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              className="w-full h-10 rounded-xl border border-ink-900/10 px-3 pr-8 text-sm"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-400">%</span>
          </div>
          <button
            onClick={applyAll}
            disabled={!!busy || loading}
            className="h-10 px-4 rounded-xl bg-brand-600 text-white text-xs font-bold disabled:opacity-50 flex items-center gap-1.5"
          >
            {busy === 'apply' && <Loader2 size={13} className="animate-spin" />}
            Apply to all
          </button>
        </div>

        <button
          onClick={clearAll}
          disabled={!!busy || loading || discounted.length === 0}
          className="w-full h-10 rounded-xl bg-red-50 text-red-700 text-xs font-bold disabled:opacity-50 flex items-center justify-center gap-1.5"
        >
          {busy === 'clear' && <Loader2 size={13} className="animate-spin" />}
          Remove all discounts
        </button>

        {busy && total > 0 && (
          <p className="text-[11px] text-ink-500 text-center">{done} / {total} products</p>
        )}
        <p className="text-[10.5px] text-ink-400 leading-relaxed">
          The old price is kept as the "compared at" price, so the discount badge shows. Removing a
          discount puts the price back to the "compared at" price.
        </p>
      </div>

      {/* ONE PRODUCT */}
      <div className="bg-white rounded-2xl shadow-sm border border-ink-900/[0.06] overflow-hidden">
        <div className="p-4 space-y-3">
          <p className="text-sm font-bold text-ink-900">One product</p>
          <div className="flex items-center gap-2 h-10 rounded-xl border border-ink-900/10 px-3">
            <Search size={14} className="text-ink-400 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search a product"
              className="flex-1 bg-transparent text-sm outline-none"
            />
            {query && (
              <button onClick={() => setQuery('')} className="text-ink-400"><X size={14} /></button>
            )}
          </div>
        </div>

        {loading ? (
          <p className="px-4 pb-4 text-xs text-ink-500">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="px-4 pb-4 text-xs text-ink-500">No product found.</p>
        ) : (
          <div className="divide-y divide-ink-900/[0.05]">
            {shown.map((p) => {
              const off = hasDiscount(p)
                ? discountPct(Number(p.price), p.compare_at_price ? Number(p.compare_at_price) : null)
                : 0;
              return (
                <div key={p.id} className="p-3 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-ink-900/5 overflow-hidden shrink-0 flex items-center justify-center">
                    {p.thumbnail ? (
                      <img src={p.thumbnail} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Package size={15} className="text-ink-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold truncate">{p.name}</p>
                    <p className="text-[11px] text-ink-500">
                      {birr(Number(p.price))}
                      {off > 0 && (
                        <>
                          {' '}· <span className="text-ink-400 line-through">{birr(Number(p.compare_at_price))}</span>
                          {' '}<span className="text-red-600 font-semibold">−{off}%</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {QUICK.map((n) => (
                      <button
                        key={n}
                        onClick={() => one(p, n)}
                        disabled={busy === p.id}
                        className="h-7 px-1.5 rounded-lg bg-ink-900/5 text-[10px] font-bold text-ink-700 disabled:opacity-40"
                      >
                        {n}%
                      </button>
                    ))}
                    <button
                      onClick={() => removeOne(p)}
                      disabled={busy === p.id || off === 0}
                      className="h-7 px-2 rounded-lg bg-red-50 text-[10px] font-bold text-red-700 disabled:opacity-40"
                    >
                      {busy === p.id ? '…' : 'Off'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {items.length > shown.length && (
          <p className="px-4 py-3 text-[10.5px] text-ink-400">Showing {shown.length} of {items.length}. Search to narrow the list.</p>
        )}
      </div>
    </div>
  );
}
