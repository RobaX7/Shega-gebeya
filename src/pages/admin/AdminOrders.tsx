import { useEffect, useState } from 'react';
import {
  CheckCircle2, XCircle, Copy, Package, ChevronDown, RotateCcw,
  AlertTriangle, Loader2, BadgeCheck, Zap
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { birr, orderCode } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';

interface OrderItem {
  id: string;
  product_name: string;
  unit_price: number;
  quantity: number;
  status: 'pending' | 'activated' | 'refunded';
  refund_note: string | null;
  target_link: string | null;
  smm_order_id: string | null;
  smm_status: string | null;
}

interface OrderRow {
  id: string;
  user_id: string;
  status: string;
  total: number;
  subtotal: number;
  created_at: string;
  paid_at: string | null;
  payment_txn_id: string | null;
  payment_note: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  contact_telegram: string | null;
  contact_account_id: string | null;
  items?: OrderItem[];
}

const MANUAL_STATUSES = [
  'pending','payment_pending','paid','processing','completed','cancelled'
] as const;
const FILTERS = ['pending','payment_pending','paid','processing','completed','cancelled','refunded'] as const;

export default function AdminOrders() {
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [filter, setFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [refundItemFor, setRefundItemFor] = useState<string | null>(null);
  const [refundNote, setRefundNote] = useState('');
  const { push } = useToast();

  const load = async () => {
    const { data } = await supabase
      .from('orders')
      .select('*, items:order_items(id, product_name, unit_price, quantity, status, refund_note, target_link, smm_order_id, smm_status)')
      .order('created_at', { ascending: false })
      .limit(200);
    setRows((data as OrderRow[]) ?? []);
  };

  useEffect(() => { load(); }, []);

  const setStatus = async (o: OrderRow, status: string) => {
    const { error } = await supabase.from('orders').update({ status }).eq('id', o.id);
    if (error) return push(error.message, 'error');
    push('Status: ' + status.replace('_', ' '), 'success');
    load();
  };

  const approvePayment = async (o: OrderRow) => {
    setBusyId(o.id);
    const { error } = await supabase
      .from('orders')
      .update({ status: 'paid', paid_at: new Date().toISOString() })
      .eq('id', o.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push('Payment confirmed — activating items below', 'success');
    load();

    // Auto-deliver SMM items in the background
    triggerSmmDelivery(o.id, true);
  };

  const triggerSmmDelivery = async (orderId: string, silent = false) => {
    const { data: session } = await supabase.auth.getSession();
    try {
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/smm-deliver-order`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.session?.access_token}`
          },
          body: JSON.stringify({ order_id: orderId })
        }
      );
      const data = await res.json();
      if (!silent) {
        if (data?.ok) {
          const placed = data.results?.filter((r: any) => r.ok).length ?? 0;
          push(`SMM delivered: ${placed} item(s)`, 'success');
        } else {
          push(data?.error || 'Delivery failed', 'error');
        }
      }
      load();
    } catch (e) {
      if (!silent) push('Delivery request failed', 'error');
    }
  };

  const rejectPayment = async (o: OrderRow) => {
    if (!confirm(`Reject payment for order ${orderCode(o.id)}?`)) return;
    setBusyId(o.id);
    await supabase.from('orders').update({ status: 'cancelled' }).eq('id', o.id);
    setBusyId(null);
    push('Payment rejected', 'success');
    load();
  };

  const activateItem = async (item: OrderItem) => {
    setBusyId(item.id);
    const { error } = await supabase.rpc('admin_activate_item', { p_item: item.id });
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push('Item activated', 'success');
    load();
  };

  const activateAll = async (o: OrderRow) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('admin_mark_activated', { p_order: o.id });
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push('All items activated', 'success');
    load();
  };

  const refundItem = async (item: OrderItem, note: string) => {
    setBusyId(item.id);
    const { error } = await supabase.rpc('admin_refund_item', {
      p_item: item.id,
      p_note: note.trim() || null
    });
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push('Item refunded — wallet credited', 'success');
    setRefundItemFor(null);
    setRefundNote('');
    load();
  };

  const copy = (t: string) => {
    navigator.clipboard.writeText(t);
    push('Copied', 'success');
  };

  // Dates are compared as local days: "to 8 Dec" includes everything up to the
  // last millisecond of the 8th, not just midnight.
  const startMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
  const endMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
  const filtered = rows.filter((r) => {
    if (filter && r.status !== filter) return false;
    const created = new Date(r.created_at).getTime();
    if (startMs !== null && created < startMs) return false;
    if (endMs !== null && created > endMs) return false;
    return true;
  });
  const needsReview = rows.filter((r) => r.status === 'payment_pending' && r.payment_txn_id);

  return (
    <div>
      <h2 className="font-bold">Orders</h2>

      {needsReview.length > 0 && (
        <div className="mt-3 p-3 rounded-2xl bg-amber-50 border border-amber-200">
          <p className="text-xs font-bold text-amber-800">
            {needsReview.length} payment{needsReview.length > 1 ? 's' : ''} awaiting review
          </p>
        </div>
      )}

      <div className="mt-3 -mx-1 overflow-x-auto no-scrollbar">
        <div className="flex gap-1.5 px-1">
          <button
            onClick={() => setFilter('')}
            className={`shrink-0 h-8 px-3 rounded-full text-xs font-semibold ${
              !filter ? 'bg-ink-900 text-white' : 'bg-ink-900/5'
            }`}
          >
            All
          </button>
          {FILTERS.map((s) => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`shrink-0 h-8 px-3 rounded-full text-xs font-semibold ${
                filter === s ? 'bg-ink-900 text-white' : 'bg-ink-900/5'
              }`}
            >
              {s.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 flex items-end gap-2">
        <label className="flex-1">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-ink-500 mb-1">From</span>
          <input
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full h-9 px-2 rounded-lg border border-ink-900/10 text-xs bg-white"
          />
        </label>
        <label className="flex-1">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-ink-500 mb-1">To</span>
          <input
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full h-9 px-2 rounded-lg border border-ink-900/10 text-xs bg-white"
          />
        </label>
        {(fromDate || toDate) && (
          <button
            onClick={() => { setFromDate(''); setToDate(''); }}
            className="h-9 px-3 rounded-lg bg-ink-900/5 text-[11px] font-semibold"
          >
            Clear
          </button>
        )}
      </div>

      <p className="mt-2 text-[11px] text-ink-500">
        {filtered.length} order{filtered.length === 1 ? '' : 's'}
        {(fromDate || toDate) && ' in this date range'}
      </p>

      <div className="mt-4 space-y-2">
        {filtered.map((o) => {
          const isReview = o.status === 'payment_pending' && !!o.payment_txn_id;
          const isOpen = expanded === o.id;
          const items = o.items ?? [];
          const pendingCount = items.filter((i) => i.status === 'pending').length;
          const refundedCount = items.filter((i) => i.status === 'refunded').length;
          const smmItems = items.filter((i) => i.target_link);
          const smmPending = smmItems.filter((i) => !i.smm_order_id);
          const totalItems = items.length;
          const canActivate = ['paid', 'processing'].includes(o.status);
          const canRefund = ['paid', 'processing', 'completed'].includes(o.status);

          return (
            <div
              key={o.id}
              className={`bg-white rounded-2xl shadow-card border ${
                isReview ? 'border-amber-300' : 'border-transparent'
              }`}
            >
              <button
                onClick={() => setExpanded(isOpen ? null : o.id)}
                className="w-full p-3 flex items-start gap-2 text-left"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono text-[11px] text-ink-500">{orderCode(o.id)}</p>
                    <p className="font-bold text-sm">{birr(o.total)}</p>
                  </div>
                  <p className="text-[11px] text-ink-500 mt-0.5">
                    {new Date(o.created_at).toLocaleString()}
                  </p>
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-700">
                    <Package size={12} className="text-ink-500" />
                    <span className="font-medium">
                      {totalItems} item{totalItems !== 1 ? 's' : ''}
                      {smmItems.length > 0 && ` · ${smmItems.length} SMM`}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        o.status === 'completed'
                          ? 'bg-brand-600 text-white'
                          : o.status === 'payment_pending'
                          ? 'bg-amber-100 text-amber-800'
                          : o.status === 'paid'
                          ? 'bg-blue-100 text-blue-800'
                          : o.status === 'processing'
                          ? 'bg-blue-100 text-blue-800'
                          : o.status === 'cancelled'
                          ? 'bg-red-100 text-red-700'
                          : o.status === 'refunded'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-ink-900/10 text-ink-700'
                      }`}
                    >
                      {o.status.replace('_', ' ')}
                    </span>
                    {isReview && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500 text-white">
                        review
                      </span>
                    )}
                    {smmPending.length > 0 && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-purple-500 text-white">
                        SMM pending
                      </span>
                    )}
                  </div>
                </div>
                <ChevronDown
                  size={18}
                  className={`text-ink-300 shrink-0 mt-1 transition-transform ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isOpen && (
                <div className="px-3 pb-3 space-y-3">
                  {/* Deliver SMM button — visible if any smm items present */}
                  {smmItems.length > 0 && (
                    <button
                      disabled={busyId === o.id}
                      onClick={() => triggerSmmDelivery(o.id, false)}
                      className={`w-full h-11 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 ${
                        smmPending.length > 0
                          ? 'bg-purple-600 text-white'
                          : 'bg-purple-100 text-purple-700'
                      }`}
                    >
                      {busyId === o.id ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Zap size={14} />
                      )}
                      {smmPending.length > 0
                        ? `Deliver ${smmPending.length} SMM item${smmPending.length > 1 ? 's' : ''}`
                        : 'Refresh SMM status'}
                    </button>
                  )}

                  {/* Items */}
                  <div className="border-t border-ink-900/5 pt-3">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wide">
                        Products
                      </p>
                      {canActivate && pendingCount > 1 && (
                        <button
                          disabled={busyId === o.id}
                          onClick={() => activateAll(o)}
                          className="text-[10px] font-bold text-brand-700 uppercase tracking-wide flex items-center gap-1"
                        >
                          {busyId === o.id ? (
                            <Loader2 size={10} className="animate-spin" />
                          ) : (
                            <BadgeCheck size={11} />
                          )}
                          Activate all
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {items.map((it) => {
                        const itemTotal = Number(it.unit_price) * it.quantity;
                        const isPending = it.status === 'pending';
                        const isActivated = it.status === 'activated';
                        const isRefunded = it.status === 'refunded';
                        const isSmm = !!it.target_link;
                        const refunding = refundItemFor === it.id;

                        return (
                          <div
                            key={it.id}
                            className={`rounded-xl border p-2.5 ${
                              isRefunded
                                ? 'bg-red-50/50 border-red-100'
                                : isActivated
                                ? 'bg-brand-50/50 border-brand-100'
                                : 'bg-ink-900/5 border-transparent'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <p className={`text-sm font-semibold truncate ${isRefunded ? 'text-ink-400 line-through' : ''}`}>
                                    {it.product_name}
                                  </p>
                                  {isSmm && (
                                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-700">
                                      smm
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-ink-500">
                                  {birr(Number(it.unit_price))} × {it.quantity.toLocaleString()} ={' '}
                                  {birr(itemTotal)}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                  isActivated
                                    ? 'bg-brand-600 text-white'
                                    : isRefunded
                                    ? 'bg-red-600 text-white'
                                    : 'bg-ink-900/10 text-ink-700'
                                }`}
                              >
                                {it.status}
                              </span>
                            </div>

                            {/* SMM info block */}
                            {isSmm && (
                              <div className="mt-2 p-2 rounded-lg bg-purple-50 border border-purple-100 space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[9px] font-bold uppercase tracking-wide text-purple-700">
                                    Target
                                  </span>
                                  <span className="flex-1 text-[10px] font-mono text-purple-900 truncate">
                                    {it.target_link}
                                  </span>
                                  <button
                                    onClick={() => copy(it.target_link!)}
                                    className="p-1 rounded bg-white shrink-0"
                                  >
                                    <Copy size={9} />
                                  </button>
                                </div>
                                {it.smm_order_id && (
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[9px] font-bold uppercase tracking-wide text-purple-700">
                                      Panel ID
                                    </span>
                                    <span className="flex-1 text-[10px] font-mono text-purple-900">
                                      #{it.smm_order_id}
                                    </span>
                                    <button
                                      onClick={() => copy(it.smm_order_id!)}
                                      className="p-1 rounded bg-white shrink-0"
                                    >
                                      <Copy size={9} />
                                    </button>
                                  </div>
                                )}
                                {it.smm_status && (
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[9px] font-bold uppercase tracking-wide text-purple-700">
                                      Status
                                    </span>
                                    <span className="flex-1 text-[10px] font-semibold text-purple-900">
                                      {it.smm_status}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            {!refunding && (isPending || isActivated) && (
                              <div className="mt-2 flex gap-1.5">
                                {isPending && canActivate && !isSmm && (
                                  <button
                                    disabled={busyId === it.id}
                                    onClick={() => activateItem(it)}
                                    className="flex-1 h-8 rounded-lg bg-brand-600 text-white text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-60"
                                  >
                                    {busyId === it.id ? (
                                      <Loader2 size={11} className="animate-spin" />
                                    ) : (
                                      <BadgeCheck size={12} />
                                    )}
                                    Activate
                                  </button>
                                )}
                                {canRefund && (
                                  <button
                                    disabled={busyId === it.id}
                                    onClick={() => {
                                      setRefundItemFor(it.id);
                                      setRefundNote('');
                                    }}
                                    className="flex-1 h-8 rounded-lg bg-red-50 text-red-700 text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-60"
                                  >
                                    <RotateCcw size={12} />
                                    Refund
                                  </button>
                                )}
                              </div>
                            )}

                            {refunding && (
                              <div className="mt-2 space-y-2">
                                <div className="flex items-center gap-1.5 text-red-700">
                                  <AlertTriangle size={12} />
                                  <p className="text-[11px] font-bold">
                                    Refund {birr(itemTotal)} to wallet
                                  </p>
                                </div>
                                <input
                                  value={refundNote}
                                  onChange={(e) => setRefundNote(e.target.value)}
                                  placeholder="Reason (optional)"
                                  className="inp text-xs h-9"
                                />
                                <div className="flex gap-1.5">
                                  <button
                                    onClick={() => setRefundItemFor(null)}
                                    className="flex-1 h-8 rounded-lg bg-white border border-ink-900/10 text-[11px] font-semibold"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    disabled={busyId === it.id}
                                    onClick={() => refundItem(it, refundNote)}
                                    className="flex-1 h-8 rounded-lg bg-red-600 text-white text-[11px] font-semibold disabled:opacity-60"
                                  >
                                    Confirm
                                  </button>
                                </div>
                              </div>
                            )}

                            {isRefunded && it.refund_note && (
                              <p className="mt-1.5 text-[10px] text-red-700 italic">
                                "{it.refund_note}"
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Delivery info */}
                  {(o.contact_email || o.contact_phone || o.contact_telegram || o.contact_account_id) && (
                    <div>
                      <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wide mb-1.5">
                        Delivery info
                      </p>
                      <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 space-y-1.5">
                        {o.contact_email && (
                          <InfoLine label="Email" value={o.contact_email} onCopy={() => copy(o.contact_email!)} />
                        )}
                        {o.contact_phone && (
                          <InfoLine label="Phone" value={o.contact_phone} onCopy={() => copy(o.contact_phone!)} />
                        )}
                        {o.contact_telegram && (
                          <InfoLine label="Telegram" value={'@' + o.contact_telegram} onCopy={() => copy('@' + o.contact_telegram!)} />
                        )}
                        {o.contact_account_id && (
                          <InfoLine label="Account" value={o.contact_account_id} onCopy={() => copy(o.contact_account_id!)} />
                        )}
                      </div>
                    </div>
                  )}

                  {o.payment_txn_id && (
                    <div>
                      <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wide mb-1.5">
                        Transaction ID
                      </p>
                      <div className={`p-2.5 rounded-xl ${isReview ? 'bg-amber-100' : 'bg-ink-900/5'}`}>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 text-xs font-mono break-all">
                            {o.payment_txn_id}
                          </code>
                          <button
                            onClick={() => copy(o.payment_txn_id!)}
                            className="p-1.5 rounded-lg bg-white shrink-0"
                          >
                            <Copy size={11} />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {isReview && (
                    <div className="flex gap-2">
                      <button
                        disabled={busyId === o.id}
                        onClick={() => approvePayment(o)}
                        className="flex-1 h-10 rounded-xl bg-brand-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                      >
                        <CheckCircle2 size={14} /> Confirm payment
                      </button>
                      <button
                        disabled={busyId === o.id}
                        onClick={() => rejectPayment(o)}
                        className="flex-1 h-10 rounded-xl bg-red-100 text-red-700 text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                      >
                        <XCircle size={14} /> Reject
                      </button>
                    </div>
                  )}

                  <div>
                    <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wide mb-1">
                      Manual status override
                    </p>
                    <select
                      value={MANUAL_STATUSES.includes(o.status as any) ? o.status : 'completed'}
                      disabled={o.status === 'refunded'}
                      onChange={(e) => setStatus(o, e.target.value)}
                      className="w-full h-9 px-2 rounded-lg border border-ink-900/10 text-xs disabled:opacity-60"
                    >
                      {MANUAL_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function InfoLine({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-blue-700 w-14 font-semibold">{label}</span>
      <span className="flex-1 text-xs font-medium break-all">{value}</span>
      <button onClick={onCopy} className="p-1 rounded bg-white shrink-0">
        <Copy size={11} />
      </button>
    </div>
  );
}
