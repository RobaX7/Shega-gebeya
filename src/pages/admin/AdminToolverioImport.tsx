import { useEffect, useState } from 'react';
import {
  Loader2, RefreshCw, Check, Search, Plus, Package, Zap, RefreshCcw
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';

interface TvrProduct {
  id: string;
  name: string;
  description: string;
  category: string;
  emoji: string;
  unit_price: number;
  currency: string;
  stock: number | null;
  min_qty: number;
  max_qty: number;
  delivery: 'instant' | 'manual';
  required_fields: string[];
  bulk_prices: any[];
  in_stock: boolean;
}

export default function AdminToolverioImport() {
  const { push } = useToast();
  const [services, setServices] = useState<TvrProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [markup, setMarkup] = useState(40);
  const [rate, setRate] = useState(161);
  const [existingMap, setExistingMap] = useState<Record<string, string>>({});

  const loadConfig = async () => {
    const { data } = await supabase.from('toolverio_config').select('*').eq('id', 'main').maybeSingle();
    if (data) {
      setMarkup(Number(data.markup_pct));
      setRate(Number(data.etb_per_usdt));
    }
  };

  const saveConfig = async () => {
    // Upsert: the first save also has to work when no 'main' row exists yet.
    const { error } = await supabase.from('toolverio_config').upsert({
      id: 'main',
      markup_pct: markup,
      etb_per_usdt: rate,
      updated_at: new Date().toISOString()
    });
    if (error) { push('Config not saved: ' + error.message, 'error'); return false; }
    return true;
  };

  const fetchProducts = async () => {
    setLoading(true);
    const { data: session } = await supabase.auth.getSession();
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/toolverio-fetch-products`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${session.session?.access_token}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) return push(data?.error || 'Failed to fetch', 'error');
    setServices(data.products ?? []);
    push(`${data.products?.length ?? 0} products loaded`, 'success');
  };

  const syncAll = async () => {
    setSyncing(true);
    const { data: session } = await supabase.auth.getSession();
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/toolverio-sync-all`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${session.session?.access_token}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const data = await res.json();
    setSyncing(false);
    if (!res.ok) return push(data?.error || 'Sync failed', 'error');
    push(`Synced ${data.updated} products!`, 'success');
    loadExisting(); // Refresh the imported badges
  };

  const loadExisting = async () => {
    const { data } = await supabase.from('products').select('id, toolverio_id').not('toolverio_id', 'is', null);
    if (data) {
      const map: Record<string, string> = {};
      data.forEach(p => { if (p.toolverio_id) map[p.toolverio_id] = p.id; });
      setExistingMap(map);
    }
  };

  useEffect(() => { loadConfig(); loadExisting(); }, []);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  };

  const importSelected = async () => {
    if (selected.size === 0) return push('Nothing selected', 'error');
    if (!confirm(`Import or Sync ${selected.size} products?`)) return;

    setImporting(true);
    if (!(await saveConfig())) { setImporting(false); return; }

    const picked = services.filter((s) => selected.has(s.id));
    const toInsert: any[] = [];
    const toUpdate: any[] = [];

    picked.forEach((s) => {
      const etbPrice = s.unit_price * rate * (1 + markup / 100);
      const compareAt = etbPrice * 1.2;
      const payload = {
        name: `${s.emoji || ''} ${s.name}`.trim(),
        description: s.description || s.category,
        price: Number(etbPrice.toFixed(2)),
        compare_at_price: Number(compareAt.toFixed(2)),
        stock: s.stock ?? (s.in_stock ? 9999 : 0),
        is_active: s.in_stock, // Auto-enable if in stock
        toolverio_cost: s.unit_price,
        toolverio_required_fields: s.required_fields ?? [],
        requires_email: (s.required_fields ?? []).some(f => f.toLowerCase().includes('email')),
        requires_phone: (s.required_fields ?? []).some(f => f.toLowerCase().includes('phone')),
        requires_telegram: (s.required_fields ?? []).some(f => f.toLowerCase().includes('telegram')),
        requires_account_id: (s.required_fields ?? []).some(f =>
          f.toLowerCase().includes('link') || f.toLowerCase().includes('username') || f.toLowerCase().includes('url')
        ),
        account_id_label: (s.required_fields ?? []).find(f =>
          f.toLowerCase().includes('link') || f.toLowerCase().includes('username') || f.toLowerCase().includes('url')
        ) || null,
      };

      if (existingMap[s.id]) {
        toUpdate.push({ db_id: existingMap[s.id], ...payload });
      } else {
        toInsert.push({
          ...payload,
          category_id: null,
          validity_days: null,
          images: [],
          thumbnail: null,
          brand: 'Toolverio',
          sku: null,
          is_featured: false,
          toolverio_id: s.id,
          toolverio_delivery: s.delivery,
        });
      }
    });

    if (toInsert.length > 0) {
      const { error } = await supabase.from('products').insert(toInsert);
      if (error) { setImporting(false); return push(error.message, 'error'); }
    }

    for (const item of toUpdate) {
      const { db_id, ...updateData } = item;
      await supabase.from('products').update(updateData).eq('id', db_id);
    }

    setImporting(false);
    push(`Synced: ${toInsert.length} new, ${toUpdate.length} updated`, 'success');
    setSelected(new Set());
    loadExisting();
  };

  const filtered = services.filter((s) => {
    if (!search.trim()) return true;
    const t = search.toLowerCase();
    return s.name.toLowerCase().includes(t) || s.category.toLowerCase().includes(t) || s.id.toLowerCase().includes(t);
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <h2 className="font-bold">Toolverio Import</h2>
        <button
          onClick={syncAll}
          disabled={syncing}
          className="h-8 px-3 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold flex items-center gap-1 active:scale-95 transition"
        >
          {syncing ? <Loader2 size={12} className="animate-spin" /> : <RefreshCcw size={12} />}
          Sync All Imported
        </button>
      </div>
      <p className="text-[11px] text-ink-500 mb-4">Auto-syncs every 5 minutes in the background. Or use the button above to force an update.</p>

      <div className="bg-white rounded-2xl p-4 shadow-card space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <button onClick={fetchProducts} disabled={loading} className="h-11 rounded-xl bg-brand-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60">
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            {services.length ? 'Refresh' : 'Fetch products'}
          </button>
          <button onClick={importSelected} disabled={importing || selected.size === 0} className="h-11 rounded-xl bg-ink-900 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40">
            {importing ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Import / Sync ({selected.size})
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="text-xs font-semibold text-ink-700 mb-1 block">Markup %</span><input type="number" value={markup} onChange={(e) => setMarkup(Number(e.target.value))} className="inp" /></label>
          <label className="block"><span className="text-xs font-semibold text-ink-700 mb-1 block">ETB per USDT</span><input type="number" value={rate} onChange={(e) => setRate(Number(e.target.value))} className="inp" /></label>
        </div>
      </div>

      {services.length > 0 && (
        <div className="mt-4 sticky top-0 z-10 bg-ink-900/5 pt-3 pb-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, category, ID…" className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-ink-900/10 text-sm" />
          </div>
          <p className="text-[10px] text-ink-500 mt-1">{filtered.length} shown · {selected.size} selected</p>
        </div>
      )}

      <div className="mt-3 space-y-2">
        {filtered.map((s) => {
          const isSelected = selected.has(s.id);
          const isImported = !!existingMap[s.id];
          const etbPrice = s.unit_price * rate * (1 + markup / 100);

          return (
            <button key={s.id} onClick={() => toggle(s.id)} className={`w-full text-left rounded-2xl p-3 border transition ${isSelected ? 'bg-brand-50 border-brand-500' : 'bg-white border-ink-900/[0.06]'}`}>
              <div className="flex items-start gap-3">
                <div className={`w-5 h-5 rounded-md border-2 shrink-0 flex items-center justify-center mt-0.5 ${isSelected ? 'bg-brand-500 border-brand-500' : 'border-ink-900/20'}`}>
                  {isSelected && <Check size={12} className="text-white" strokeWidth={3} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-semibold">{s.emoji} {s.name}</p>
                    {isImported && <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">imported</span>}
                  </div>
                  <p className="text-[11px] text-ink-500 mt-0.5">#{s.id} · {s.category} · {s.delivery}</p>
                  <div className="mt-1.5 flex items-center gap-3 text-[11px] flex-wrap">
                    <span className="flex items-center gap-0.5 text-ink-600">${s.unit_price.toFixed(3)} cost</span>
                    <span className="flex items-center gap-0.5 font-bold text-brand-700">{etbPrice.toFixed(2)} ETB</span>
                    <span className="flex items-center gap-0.5 text-ink-500"><Package size={10} /> {s.in_stock ? (s.stock === null ? '∞' : s.stock) : 'out'} · {s.min_qty}–{s.max_qty}</span>
                  </div>
                  {(s.required_fields ?? []).length > 0 && <p className="text-[10px] text-amber-700 mt-1">Requires: {s.required_fields.join(', ')}</p>}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
