import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { Package, Pencil, Loader2, Ban, CheckCircle2, XCircle, Search } from 'lucide-react';
import type { Product } from '@/lib/types';

type Filters = 'all' | 'pending' | 'approved' | 'rejected' | 'banned';

export default function AdminSellerProducts() {
  const [items, setItems] = useState<Product[]>([]);
  const [sellers, setSellers] = useState<Map<string, string>>(new Map());
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filters>('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { push } = useToast();

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('products').select('*')
      .eq('is_seller_product', true)
      .order('created_at', { ascending: false });
    if (error) { setLoading(false); return push(error.message, 'error'); }
    const list = (data as Product[]) ?? [];
    setItems(list);

    const ids = Array.from(new Set(list.map((p) => p.seller_id).filter(Boolean))) as string[];
    if (ids.length) {
      const { data: profiles } = await supabase.from('profiles').select('id, full_name, email').in('id', ids);
      setSellers(new Map((profiles ?? []).map((p: any) => [p.id, p.full_name || p.email || p.id.slice(0, 8)])));
    }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const update = async (p: Product, patch: Record<string, unknown>, message: string) => {
    setBusyId(p.id);
    const { error } = await supabase.from('products').update(patch).eq('id', p.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(message, 'success');
    load();
  };

  const approve = (p: Product) => update(p, { approval_status: 'approved', is_active: true, is_banned: false }, 'Product approved');
  const reject = (p: Product) => update(p, { approval_status: 'rejected', is_active: false }, 'Product rejected');
  const ban = (p: Product) => {
    if (!confirm(`Ban "${p.name}"? It disappears from the store immediately.`)) return;
    update(p, { is_banned: true, is_active: false }, 'Product banned');
  };
  const unban = (p: Product) => update(p, { is_banned: false, is_active: true }, 'Product unbanned');

  const filtered = useMemo(() => items.filter((p) => {
    const banned = !!(p as any).is_banned;
    const status = (p as any).approval_status as string | null | undefined;
    if (filter === 'banned' && !banned) return false;
    if (filter !== 'banned' && filter !== 'all') {
      if (banned) return false;
      if (filter === 'pending' && status !== 'pending') return false;
      if (filter === 'approved' && status !== 'approved') return false;
      if (filter === 'rejected' && status !== 'rejected') return false;
    }
    if (!q) return true;
    const seller = sellers.get(p.seller_id ?? '') ?? '';
    return p.name.toLowerCase().includes(q.toLowerCase()) || seller.toLowerCase().includes(q.toLowerCase());
  }), [items, filter, q, sellers]);

  const counts = {
    all: items.length,
    pending: items.filter((p) => !(p as any).is_banned && (p as any).approval_status === 'pending').length,
    approved: items.filter((p) => !(p as any).is_banned && (p as any).approval_status === 'approved').length,
    rejected: items.filter((p) => !(p as any).is_banned && (p as any).approval_status === 'rejected').length,
    banned: items.filter((p) => (p as any).is_banned).length
  };

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="font-bold">Seller products</h2>
        <span className="text-[11px] font-semibold text-ink-500">{items.length} listings</span>
      </div>
      <p className="text-[11px] text-ink-500 mt-1">
        Listings uploaded by sellers. MelaSeek's own catalogue lives under Catalogue → Products.
      </p>

      <div className="relative mt-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search product or seller"
          className="w-full h-10 pl-9 pr-3 rounded-xl border border-ink-900/10 text-sm"
        />
      </div>

      <div className="mt-3 -mx-1 overflow-x-auto no-scrollbar">
        <div className="flex gap-1.5 px-1">
          {(['all', 'pending', 'approved', 'rejected', 'banned'] as Filters[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`shrink-0 h-8 px-3 rounded-full text-xs font-semibold ${filter === f ? 'bg-ink-900 text-white' : 'bg-ink-900/5'}`}
            >
              {f} ({counts[f]})
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="mt-6 flex justify-center"><Loader2 className="animate-spin text-brand-600" size={20} /></div>
      ) : filtered.length === 0 ? (
        <div className="mt-4 bg-white rounded-2xl p-8 text-center shadow-card">
          <Package size={28} className="mx-auto text-ink-300 mb-2" />
          <p className="text-sm font-bold text-ink-700">No seller products here</p>
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {filtered.map((p) => {
            const banned = !!(p as any).is_banned;
            const status = ((p as any).approval_status as string | null) ?? 'none';
            const busy = busyId === p.id;
            return (
              <div key={p.id} className="bg-white rounded-2xl p-3 shadow-card">
                <div className="flex items-start gap-3">
                  <div className="w-12 h-12 rounded-xl bg-ink-900/5 overflow-hidden shrink-0 grid place-items-center">
                    {p.thumbnail ? <img src={p.thumbnail} alt="" className="w-full h-full object-cover" /> : <Package size={18} className="text-ink-400" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm font-semibold truncate ${banned ? 'line-through text-ink-400' : ''}`}>{p.name}</p>
                    <p className="text-[11px] text-ink-500 truncate">
                      {sellers.get(p.seller_id ?? '') ?? 'Unknown seller'} · {birr(p.price)} · stock {p.stock}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                        banned ? 'bg-red-700 text-white'
                          : status === 'approved' ? 'bg-brand-100 text-brand-800'
                          : status === 'pending' ? 'bg-amber-100 text-amber-800'
                          : status === 'rejected' ? 'bg-red-100 text-red-700'
                          : 'bg-ink-900/10 text-ink-700'
                      }`}>
                        {banned ? 'banned' : status}
                      </span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${p.is_active ? 'bg-brand-50 text-brand-700' : 'bg-ink-900/10 text-ink-600'}`}>
                        {p.is_active ? 'live' : 'hidden'}
                      </span>
                    </div>
                  </div>
                  <Link to={`/admin/products/${p.id}`} className="p-2 rounded-lg bg-ink-900/5 shrink-0"><Pencil size={13} /></Link>
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {!banned && status === 'pending' && (
                    <>
                      <button disabled={busy} onClick={() => approve(p)} className="h-8 px-2.5 rounded-lg bg-brand-600 text-white text-[11px] font-semibold flex items-center gap-1 disabled:opacity-60">
                        <CheckCircle2 size={12} /> Approve
                      </button>
                      <button disabled={busy} onClick={() => reject(p)} className="h-8 px-2.5 rounded-lg bg-red-50 text-red-700 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-60">
                        <XCircle size={12} /> Reject
                      </button>
                    </>
                  )}
                  <button
                    disabled={busy}
                    onClick={() => (banned ? unban(p) : ban(p))}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 disabled:opacity-60 ${banned ? 'bg-ink-900/5' : 'bg-orange-50 text-orange-700'}`}
                  >
                    {busy ? <Loader2 size={12} className="animate-spin" /> : <Ban size={12} />} {banned ? 'Unban' : 'Ban'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
