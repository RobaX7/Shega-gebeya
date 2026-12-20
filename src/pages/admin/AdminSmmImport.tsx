import { useEffect, useState } from 'react';
import {
  Loader2, RefreshCw, Check, Search, Plus, DollarSign, Package
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';

interface SmmService {
  service: number;
  name: string;
  type: string;
  category: string;
  rate: string;
  min: string;
  max: string;
  refill: boolean;
  cancel: boolean;
}

export default function AdminSmmImport() {
  const { push } = useToast();
  const [services, setServices] = useState<SmmService[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [importing, setImporting] = useState(false);
  const [markup, setMarkup] = useState(40);
  const [existingIds, setExistingIds] = useState<Set<number>>(new Set());

  const fetchServices = async () => {
    setLoading(true);
    const { data: session } = await supabase.auth.getSession();
    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/smm-fetch-services`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.session?.access_token}`,
          'Content-Type': 'application/json'
        },
        body: ''
      }
    );
    const data = await res.json();
    setLoading(false);
    if (!res.ok) return push(data?.error || 'Failed to fetch', 'error');
    setServices(data.services ?? []);
    push(`${data.services?.length ?? 0} services loaded`, 'success');
  };

  const loadExisting = async () => {
    const { data } = await supabase
      .from('products')
      .select('smm_service_id')
      .not('smm_service_id', 'is', null);
    if (data) setExistingIds(new Set(data.map((p: any) => p.smm_service_id)));
  };

  useEffect(() => {
    loadExisting();
  }, []);

  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const importSelected = async () => {
    if (selected.size === 0) return push('Nothing selected', 'error');
    if (!confirm(`Import ${selected.size} services as products?`)) return;
    setImporting(true);

    const picked = services.filter((s) => selected.has(s.service));
    const rows = picked.map((s) => {
      const cost = parseFloat(s.rate);
      const price = cost * (1 + markup / 100);
      return {
        name: s.name,
        description: `${s.type} · Min ${s.min} / Max ${s.max} · Category: ${s.category}`,
        price: Number(price.toFixed(2)),
        compare_at_price: null,
        category_id: null,
        stock: 9999,
        validity_days: null,
        images: [],
        thumbnail: null,
        brand: 'SMM',
        sku: null,
        is_active: false,
        is_featured: false,
        requires_email: false,
        requires_phone: false,
        requires_telegram: false,
        requires_account_id: true,
        account_id_label: 'Target link',
        smm_service_id: s.service,
        smm_provider: 'cheapestsmmpanels',
        smm_cost: cost,
        smm_type: s.type,
        smm_min: parseInt(s.min, 10),
        smm_max: parseInt(s.max, 10)
      };
    });

    const { error } = await supabase.from('products').insert(rows);
    setImporting(false);
    if (error) return push(error.message, 'error');
    push(`${rows.length} products imported (inactive)`, 'success');
    setSelected(new Set());
    loadExisting();
  };

  const filtered = services.filter((s) => {
    if (!search.trim()) return true;
    const t = search.toLowerCase();
    return (
      s.name.toLowerCase().includes(t) ||
      s.category.toLowerCase().includes(t) ||
      s.type.toLowerCase().includes(t) ||
      String(s.service).includes(t)
    );
  });

  return (
    <div>
      <h2 className="font-bold">SMM Import</h2>
      <p className="text-[11px] text-ink-500 mt-1">
        Pull services from cheapestsmmpanels.com, pick the ones you want, import as products.
      </p>

      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={fetchServices}
            disabled={loading}
            className="h-11 rounded-xl bg-brand-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            {services.length ? 'Refresh' : 'Fetch services'}
          </button>

          <button
            onClick={importSelected}
            disabled={importing || selected.size === 0}
            className="h-11 rounded-xl bg-ink-900 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            {importing ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Import ({selected.size})
          </button>
        </div>

        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">
            Markup %
          </span>
          <input
            type="number"
            value={markup}
            onChange={(e) => setMarkup(Number(e.target.value))}
            className="inp"
          />
          <p className="text-[10px] text-ink-500 mt-1">
            Service costs $2 → Shega Gebeya price = $2 × {1 + markup / 100} = ${(2 * (1 + markup / 100)).toFixed(2)}
          </p>
        </label>
      </div>

      {services.length > 0 && (
        <div className="mt-4 sticky top-0 z-10 bg-ink-900/5 pt-3 pb-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, category, ID…"
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-ink-900/10 text-sm"
            />
          </div>
          <p className="text-[10px] text-ink-500 mt-1">
            {filtered.length} shown · {selected.size} selected
          </p>
        </div>
      )}

      <div className="mt-3 space-y-2">
        {filtered.map((s) => {
          const isSelected = selected.has(s.service);
          const isImported = existingIds.has(s.service);
          const cost = parseFloat(s.rate);
          const price = cost * (1 + markup / 100);

          return (
            <button
              key={s.service}
              onClick={() => toggle(s.service)}
              className={`w-full text-left rounded-2xl p-3 border transition ${
                isSelected
                  ? 'bg-brand-50 border-brand-500'
                  : 'bg-white border-ink-900/[0.06]'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className={`w-5 h-5 rounded-md border-2 shrink-0 flex items-center justify-center mt-0.5 ${
                  isSelected ? 'bg-brand-500 border-brand-500' : 'border-ink-900/20'
                }`}>
                  {isSelected && <Check size={12} className="text-white" strokeWidth={3} />}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-semibold">{s.name}</p>
                    {isImported && (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">
                        imported
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 mt-0.5">
                    #{s.service} · {s.type} · {s.category}
                  </p>
                  <div className="mt-1.5 flex items-center gap-3 text-[11px]">
                    <span className="flex items-center gap-0.5 text-ink-600">
                      <DollarSign size={10} />
                      cost {cost.toFixed(3)}
                    </span>
                    <span className="flex items-center gap-0.5 font-bold text-brand-700">
                      <DollarSign size={10} />
                      sell {price.toFixed(2)}
                    </span>
                    <span className="flex items-center gap-0.5 text-ink-500">
                      <Package size={10} />
                      {s.min}–{s.max}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
