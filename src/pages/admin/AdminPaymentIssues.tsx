import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { birr, orderCode } from '@/lib/utils';
import { Search, Loader2, CheckCircle2, X, ShieldAlert } from 'lucide-react';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';

type Failure = {
  id: string;
  order_id: string;
  method: string;
  reference: string;
  reason: string | null;
  amount: number | null;
  status: 'open' | 'approved' | 'closed';
  created_at: string;
  updated_at: string;
};

type Row = Failure & { total: number | null; orderStatus: string | null };

type Filter = 'open' | 'approved' | 'closed' | 'all';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'approved', label: 'Approved' },
  { key: 'closed', label: 'Closed' },
  { key: 'all', label: 'All' },
];

const timeAgo = (iso: string) => {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
};

/**
 * Every failed automatic payment check, newest first. An admin can search by
 * order id, order code or reference, then approve the payment by hand.
 */
export default function AdminPaymentIssues() {
  const { user } = useAuth();
  const { push } = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const { data, error } = await supabase
      .from('payment_failures')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(300);

    if (error) {
      setLoading(false);
      return push(error.message, 'error');
    }

    const list = (data as Failure[]) ?? [];
    const ids = [...new Set(list.map((r) => r.order_id))];
    let orders: Record<string, { total: number | null; status: string | null }> = {};
    if (ids.length > 0) {
      const { data: o } = await supabase
        .from('orders')
        .select('id, total, status')
        .in('id', ids);
      (o ?? []).forEach((x: any) => { orders[x.id] = { total: x.total, status: x.status }; });
    }

    setRows(list.map((r) => ({
      ...r,
      total: orders[r.order_id]?.total ?? null,
      orderStatus: orders[r.order_id]?.status ?? null,
    })));
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const counts = useMemo(() => ({
    open: rows.filter((r) => r.status === 'open').length,
    approved: rows.filter((r) => r.status === 'approved').length,
    closed: rows.filter((r) => r.status === 'closed').length,
    all: rows.length,
  }), [rows]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter !== 'all' && r.status !== filter) return false;
      if (!q) return true;
      return (
        r.order_id.toLowerCase().includes(q) ||
        orderCode(r.order_id).toLowerCase().includes(q) ||
        r.reference.toLowerCase().includes(q) ||
        (r.reason ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, filter, query]);

  const approve = async (r: Row) => {
    if (!confirm(`Mark order ${orderCode(r.order_id)} as paid?`)) return;
    if (r.orderStatus === 'paid') {
      return push('This order is already paid', 'error');
    }
    setBusy(r.id);
    const now = new Date().toISOString();

    const { error: orderErr } = await supabase
      .from('orders')
      .update({
        status: 'paid',
        paid_at: now,
        payment_reference: r.reference,
        gateway_ref: r.reference,
        gateway_method: r.method,
        gateway_verified_at: now,
      })
      .eq('id', r.order_id)
      .in('status', ['pending', 'payment_pending']);

    if (orderErr) {
      setBusy(null);
      return push(orderErr.message, 'error');
    }

    await supabase
      .from('payment_failures')
      .update({ status: 'approved', resolved_at: now, resolved_by: user?.id ?? null, updated_at: now })
      .eq('order_id', r.order_id);

    setBusy(null);
    push('Payment approved', 'success');
    load();
  };

  const close = async (r: Row) => {
    setBusy(r.id);
    const now = new Date().toISOString();
    const { error } = await supabase
      .from('payment_failures')
      .update({ status: 'closed', resolved_at: now, resolved_by: user?.id ?? null, updated_at: now })
      .eq('id', r.id);
    setBusy(null);
    if (error) return push(error.message, 'error');
    push('Closed', 'success');
    load();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-bold">Payment checks</h2>
        <span className="text-[11px] text-ink-500">{counts.open} open</span>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-ink-900/[0.06] p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
            <ShieldAlert size={20} />
          </div>
          <p className="text-[11px] text-ink-500 leading-relaxed">
            Automatic checks that failed. Approve only after you find the money in the Telebirr or CBE account.
          </p>
        </div>

        <div className="flex items-center gap-2 h-10 rounded-xl border border-ink-900/10 px-3">
          <Search size={14} className="text-ink-400 shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Order id, order code or reference"
            className="flex-1 bg-transparent text-sm outline-none"
          />
          {query && <button onClick={() => setQuery('')} className="text-ink-400"><X size={14} /></button>}
        </div>

        <div className="flex items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`h-7 px-2.5 rounded-lg text-[10.5px] font-bold ${
                filter === f.key ? 'bg-brand-600 text-white' : 'bg-ink-900/5 text-ink-700'
              }`}
            >
              {f.label} {counts[f.key]}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-ink-900/[0.06] overflow-hidden">
        {loading ? (
          <p className="p-4 text-xs text-ink-500 flex items-center gap-1.5">
            <Loader2 size={12} className="animate-spin" /> Loading…
          </p>
        ) : shown.length === 0 ? (
          <p className="p-4 text-xs text-ink-500">Nothing here.</p>
        ) : (
          <div className="divide-y divide-ink-900/[0.05]">
            {shown.map((r) => (
              <div key={r.id} className="p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold truncate">
                      {orderCode(r.order_id)}
                      <span className="ml-1.5 text-[10px] font-bold uppercase text-ink-400">{r.method}</span>
                    </p>
                    <p className="text-[10.5px] text-ink-500 truncate font-mono">{r.reference}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[12.5px] font-bold">
                      {r.total !== null ? birr(Number(r.total)) : r.amount !== null ? birr(Number(r.amount)) : '—'}
                    </p>
                    <p className="text-[10px] text-ink-400">
                      {r.orderStatus === 'paid' ? 'order paid' : timeAgo(r.updated_at)}
                    </p>
                  </div>
                </div>

                {r.reason && (
                  <p className="text-[11px] text-ink-600 leading-relaxed bg-ink-900/[0.03] rounded-lg px-2 py-1.5">
                    {r.reason}
                  </p>
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => approve(r)}
                    disabled={busy === r.id || r.status !== 'open'}
                    className="h-8 px-3 rounded-lg bg-brand-600 text-white text-[11px] font-bold disabled:opacity-40 flex items-center gap-1"
                  >
                    {busy === r.id ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                    Approve
                  </button>
                  <button
                    onClick={() => close(r)}
                    disabled={busy === r.id || r.status !== 'open'}
                    className="h-8 px-3 rounded-lg bg-ink-900/5 text-ink-700 text-[11px] font-bold disabled:opacity-40"
                  >
                    Close
                  </button>
                  {r.status !== 'open' && (
                    <span className="ml-auto text-[10px] font-bold uppercase text-ink-400">{r.status}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
