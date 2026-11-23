import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, Check, Search, Plus, Gamepad2, RotateCcw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';

export default function AdminNexusImport() {
  const { push } = useToast();
  const [services, setServices] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [markup, setMarkup] = useState(30);
  const [rate, setRate] = useState(150);
  const [existingIds, setExistingIds] = useState<Set<string>>(new Set());

  const fetchProducts = async () => {
    setLoading(true);
    const { data: session } = await supabase.auth.getSession();
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/nexus-fetch-products`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${session.session?.access_token}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const data = await res.json();
    setLoading(false);
    if (data.error) return push(`Error: ${JSON.stringify(data.raw || data.message || data.error)}`, 'error');
    const list = data.products || [];
    setServices(list);
    push(`${list.length} games loaded`, 'success');
  };

  const syncPending = async () => {
    setSyncing(true);
    const { data: session } = await supabase.auth.getSession();
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/nexus-sync-status`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${session.session?.access_token}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    const data = await res.json();
    setSyncing(false);
    if (data.error) return push(data.error, 'error');
    push(`Synced: ${data.results?.length || 0} orders updated`, 'success');
  };

  const loadExisting = async () => {
    const { data } = await supabase.from('products').select('nexus_id').not('nexus_id', 'is', null);
    if (data) setExistingIds(new Set(data.map((p: any) => p.nexus_id)));
  };

  useEffect(() => { loadExisting(); }, []);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const importSelected = async () => {
    if (selected.size === 0) return push('Nothing selected', 'error');
    if (!confirm(`Import ${selected.size} games as Shega products?`)) return;

    setImporting(true);
    const picked = services.filter((s) => selected.has(s.id));
    const rows = picked.map((s) => {
      const cost = Number(s.price || 0); 
      const etbPrice = cost * rate * (1 + markup / 100);
      const needsAccountId = s.deliveryData?.some((f: any) => ['username', 'player_id', 'uid', 'account', 'login'].includes(f.id));

      return {
        name: s.name,
        description: s.description || `Game Top-Up · ID: ${s.id}`,
        price: Number(etbPrice.toFixed(2)),
        compare_at_price: null,
        category_id: null,
        stock: 9999,
        validity_days: null,
        images: s.icon ? [s.icon] : [],
        thumbnail: s.icon || null,
        brand: 'Nexus',
        sku: null,
        is_active: false,
        is_featured: false,
        requires_email: s.deliveryData?.some((f: any) => f.id.toLowerCase().includes('email')) ?? false,
        requires_phone: s.deliveryData?.some((f: any) => f.id.toLowerCase().includes('phone')) ?? false,
        requires_telegram: false,
        requires_account_id: needsAccountId || s.deliveryData?.length > 0,
        account_id_label: s.deliveryData?.find((f: any) => ['username', 'player_id', 'uid', 'account', 'login'].includes(f.id))?.label || 'Account ID',
        nexus_id: s.id.toString(),
        nexus_cost: cost,
        nexus_required_fields: s.deliveryData || []
      };
    });

    const { error } = await supabase.from('products').insert(rows);
    setImporting(false);
    if (error) return push(error.message, 'error');
    push(`${rows.length} games imported (inactive)`, 'success');
    setSelected(new Set());
    loadExisting();
  };

  const filtered = services.filter((s) => {
    if (!search.trim()) return true;
    const t = search.toLowerCase();
    return (s.name || '').toLowerCase().includes(t) || s.id.toString().includes(t);
  });

  return (
    <div>
      <h2 className="font-bold">Nexus Import</h2>
      <p className="text-[11px] text-ink-500 mt-1">Pull games from Nexus Sandbox (1,000 free USD).</p>

      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <button onClick={fetchProducts} disabled={loading} className="h-11 rounded-xl bg-brand-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60">
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            {services.length ? 'Refresh' : 'Fetch games'}
          </button>
          <button onClick={syncPending} disabled={syncing} className="h-11 rounded-xl bg-amber-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60">
            {syncing ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
            Sync Pending
          </button>
        </div>

        <button onClick={importSelected} disabled={importing || selected.size === 0} className="w-full h-11 rounded-xl bg-ink-900 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40">
          {importing ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
          Import Selected ({selected.size})
        </button>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-ink-700 mb-1 block">Markup %</span>
            <input type="number" value={markup} onChange={(e) => setMarkup(Number(e.target.value))} className="inp" />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-ink-700 mb-1 block">ETB per USDT</span>
            <input type="number" value={rate} onChange={(e) => setRate(Number(e.target.value))} className="inp" />
          </label>
        </div>
      </div>

      {services.length > 0 && (
        <div className="mt-4 sticky top-0 z-10 bg-ink-900/5 pt-3 pb-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search games…" className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-ink-900/10 text-sm" />
          </div>
        </div>
      )}

      <div className="mt-3 space-y-2">
        {filtered.map((s) => {
          const isSelected = selected.has(s.id);
          const isImported = existingIds.has(s.id.toString());
          const cost = Number(s.price || 0);
          const etbPrice = cost * rate * (1 + markup / 100);

          return (
            <button key={s.id} onClick={() => toggle(s.id)} className={`w-full text-left rounded-2xl p-3 border transition ${isSelected ? 'bg-brand-50 border-brand-500' : 'bg-white border-ink-900/[0.06]'}`}>
              <div className="flex items-start gap-3">
                <div className={`w-5 h-5 rounded-md border-2 shrink-0 flex items-center justify-center mt-0.5 ${isSelected ? 'bg-brand-500 border-brand-500' : 'border-ink-900/20'}`}>
                  {isSelected && <Check size={12} className="text-white" strokeWidth={3} />}
                </div>
                {s.icon && <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-ink-900/5"><img src={s.icon} alt="" className="w-full h-full object-cover" /></div>}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-semibold">{s.name}</p>
                    {isImported && <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">imported</span>}
                  </div>
                  <p className="text-[11px] text-ink-500 mt-0.5 truncate">{s.id}</p>
                  <div className="mt-1.5 flex items-center gap-3 text-[11px] flex-wrap">
                    <span className="flex items-center gap-0.5 text-ink-600">${cost.toFixed(2)} cost</span>
                    <span className="flex items-center gap-0.5 font-bold text-brand-700">{etbPrice.toFixed(2)} ETB</span>
                  </div>
                  {s.deliveryData && s.deliveryData.length > 0 && (
                    <p className="text-[10px] text-amber-700 mt-1">Fields: {s.deliveryData.map((f: any) => f.label).join(', ')}</p>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {services.length === 0 && !loading && (
        <div className="mt-16 text-center">
          <div className="w-16 h-16 rounded-2xl bg-white border border-ink-900/[0.06] flex items-center justify-center mx-auto">
            <Gamepad2 size={22} className="text-ink-400" />
          </div>
          <p className="mt-4 font-semibold text-sm">No games loaded</p>
          <p className="text-xs text-ink-500 mt-1">Tap "Fetch games" to start.</p>
        </div>
      )}
    </div>
  );
}
