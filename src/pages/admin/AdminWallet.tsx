import { useEffect, useState } from 'react';
import {
  CheckCircle2, XCircle, Copy, Loader2, ArrowDownToLine,
  ArrowUpFromLine
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';

interface Req {
  id: string;
  user_id: string;
  type: 'deposit' | 'withdraw';
  amount: number;
  method: string;
  phone: string | null;
  txn_id: string | null;
  note: string | null;
  status: string;
  admin_note: string | null;
  created_at: string;
  _profile?: { email: string; full_name: string | null } | null;
}

/** A payout request from the wallet / seller dashboard (`withdrawals`). */
interface Payout {
  id: string;
  seller_id: string;
  amount: number;
  account_type: string | null;
  account_number: string | null;
  status: string;
  created_at: string;
  _profile?: { email: string; full_name: string | null } | null;
}

type Filter = 'pending' | 'completed' | 'rejected' | 'all';

export default function AdminWallet() {
  const { push } = useToast();
  const [rows, setRows] = useState<Req[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [filter, setFilter] = useState<Filter>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);

    // Top-ups are verified automatically now, so `wallet_requests` only holds
    // older rows; the payouts people actually file live in `withdrawals`.
    const [reqRes, payoutRes] = await Promise.all([
      supabase.from('wallet_requests').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('withdrawals').select('*').eq('status', 'pending').order('created_at', { ascending: false }).limit(100)
    ]);

    if (reqRes.error) push('Load error: ' + reqRes.error.message, 'error');

    const list = (reqRes.data as Req[]) ?? [];
    const payList = (payoutRes.data as Payout[]) ?? [];

    // Profiles are fetched separately (avoids PostgREST ambiguous joins).
    const ids = Array.from(new Set([
      ...list.map((r) => r.user_id),
      ...payList.map((p) => p.seller_id)
    ]));
    if (ids.length > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, email, full_name')
        .in('id', ids);

      const map = new Map((profiles ?? []).map((p: any) => [p.id, p]));
      list.forEach((r) => { r._profile = map.get(r.user_id) ?? null; });
      payList.forEach((p) => { p._profile = map.get(p.seller_id) ?? null; });
    }

    setRows(list);
    setPayouts(payList);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const review = async (r: Req, action: 'approve' | 'reject', note?: string) => {
    setBusyId(r.id);
    const { error } = await supabase.rpc('admin_review_wallet_request', {
      p_request: r.id,
      p_action: action,
      p_note: note?.trim() || null
    });
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(action === 'approve' ? 'Approved' : 'Rejected', 'success');
    setRejectFor(null);
    setRejectNote('');
    load();
  };

  const reviewPayout = async (p: Payout, status: 'approved' | 'rejected') => {
    const verb = status === 'approved' ? 'mark this payout as sent' : 'reject this payout';
    if (!confirm(`Are you sure you want to ${verb}?`)) return;
    setBusyId(p.id);
    const { error } = await supabase.from('withdrawals').update({ status }).eq('id', p.id);
    setBusyId(null);
    if (error) return push(error.message, 'error');
    push(status === 'approved' ? 'Payout marked as sent' : 'Payout rejected', 'success');
    load();
  };

  const copy = (t: string) => {
    navigator.clipboard.writeText(t);
    push('Copied', 'success');
  };

  const filtered = rows.filter((r) => filter === 'all' || r.status === filter);

  const FILTERS: { id: Filter; label: string }[] = [
    { id: 'pending', label: 'Pending' },
    { id: 'completed', label: 'Completed' },
    { id: 'rejected', label: 'Rejected' },
    { id: 'all', label: 'All' }
  ];

  return (
    <div>
      <h2 className="font-bold">Wallet</h2>
      <p className="text-[11px] text-ink-500 mt-1">
        Send the payouts people asked for, and check older top-up requests.
      </p>

      {/* Payouts — the requests the wallet and seller screens file */}
      <section className="mt-4">
        <div className="flex items-baseline justify-between px-1">
          <h3 className="text-[13px] font-bold text-ink-900">Payouts to send</h3>
          <p className="text-[11px] text-ink-500">
            {loading ? '…' : `${payouts.length} pending`}
          </p>
        </div>

        {loading ? (
          <p className="mt-2 text-center text-xs text-ink-500 py-6">Loading…</p>
        ) : payouts.length === 0 ? (
          <p className="mt-2 rounded-2xl bg-white p-4 text-center text-[12px] text-ink-500 shadow-sm">
            No payout requests waiting.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {payouts.map((p) => {
              const busy = busyId === p.id;
              return (
                <div key={p.id} className="rounded-2xl bg-white p-3 shadow-card">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
                        <ArrowUpFromLine size={16} />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold">
                          {p._profile?.full_name || p._profile?.email || p.seller_id.slice(0, 8)}
                        </p>
                        <p className="mt-0.5 text-[10px] text-ink-400">
                          {new Date(p.created_at).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <p className="shrink-0 text-[15px] font-bold tabular-nums text-brand-600">
                      {birr(p.amount)}
                    </p>
                  </div>

                  <div className="mt-2.5 space-y-1.5 border-t border-ink-900/[0.05] pt-2.5">
                    <div className="flex items-center gap-2">
                      <span className="w-14 text-[10px] text-ink-500">Method</span>
                      <span className="flex-1 text-[11px] font-semibold capitalize">
                        {p.account_type || '—'}
                      </span>
                    </div>
                    {p.account_number && (
                      <div className="flex items-center gap-2">
                        <span className="w-14 text-[10px] text-ink-500">Account</span>
                        <code className="flex-1 break-all text-[11px] font-mono">{p.account_number}</code>
                        <button
                          onClick={() => copy(p.account_number!)}
                          className="rounded bg-ink-900/5 p-1"
                        >
                          <Copy size={10} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex gap-2">
                    <button
                      disabled={busy}
                      onClick={() => reviewPayout(p, 'rejected')}
                      className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-100 text-sm font-semibold text-red-700 disabled:opacity-60"
                    >
                      <XCircle size={14} /> Reject
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => reviewPayout(p, 'approved')}
                      className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-500 text-sm font-semibold text-white disabled:opacity-60"
                    >
                      {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                      Mark sent
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="mt-6">
        <h3 className="px-1 text-[13px] font-bold text-ink-900">Top-up requests</h3>
        <p className="px-1 text-[11px] text-ink-500">
          Only older requests appear here — new top-ups are verified automatically.
        </p>

        <div className="mt-3 -mx-1 overflow-x-auto no-scrollbar">
          <div className="flex gap-1.5 px-1">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`h-8 shrink-0 rounded-full px-3 text-xs font-semibold ${
                  filter === f.id ? 'bg-ink-900 text-white' : 'bg-ink-900/5'
                }`}
              >
                {f.label}
                {f.id === 'pending' && (
                  <span className="ml-1.5 text-[10px] opacity-70">
                    {rows.filter((r) => r.status === 'pending').length}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 space-y-2">
          {loading && <p className="py-6 text-center text-xs text-ink-500">Loading…</p>}

          {!loading && filtered.length === 0 && (
            <p className="py-6 text-center text-xs text-ink-500">No {filter} requests.</p>
          )}

          {!loading && filtered.map((r) => {
            const isDeposit = r.type === 'deposit';
            const isPending = r.status === 'pending';
            return (
              <div
                key={r.id}
                className="rounded-2xl border border-ink-900/[0.04] bg-white p-3 shadow-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                        isDeposit ? 'bg-ink-100 text-ink-700' : 'bg-brand-50 text-brand-600'
                      }`}
                    >
                      {isDeposit ? <ArrowDownToLine size={16} /> : <ArrowUpFromLine size={16} />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold">
                        {isDeposit ? 'Deposit' : 'Withdrawal'}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-ink-500">
                        {r._profile?.full_name || r._profile?.email || r.user_id.slice(0, 8)}
                      </p>
                      <p className="mt-0.5 text-[10px] text-ink-400">
                        {new Date(r.created_at).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={`text-[15px] font-bold tabular-nums ${isDeposit ? 'text-ink-900' : 'text-brand-600'}`}>
                      {birr(r.amount)}
                    </p>
                    <span
                      className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        r.status === 'completed'
                          ? 'bg-brand-100 text-brand-800'
                          : r.status === 'rejected'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 space-y-1.5 border-t border-ink-900/[0.05] pt-2.5">
                  {r.txn_id && (
                    <div className="flex items-center gap-2">
                      <span className="w-14 text-[10px] text-ink-500">Txn ID</span>
                      <code className="flex-1 break-all text-[11px] font-mono">{r.txn_id}</code>
                      <button onClick={() => copy(r.txn_id!)} className="rounded bg-ink-900/5 p-1">
                        <Copy size={10} />
                      </button>
                    </div>
                  )}
                  {r.phone && (
                    <div className="flex items-center gap-2">
                      <span className="w-14 text-[10px] text-ink-500">Send to</span>
                      <code className="flex-1 break-all text-[11px] font-mono">{r.phone}</code>
                      <button onClick={() => copy(r.phone!)} className="rounded bg-ink-900/5 p-1">
                        <Copy size={10} />
                      </button>
                    </div>
                  )}
                  {r.note && <p className="text-[11px] italic text-ink-600">User note: {r.note}</p>}
                  {r.admin_note && <p className="text-[11px] italic text-ink-600">Admin: {r.admin_note}</p>}
                </div>

                {isPending && (
                  <>
                    {rejectFor === r.id ? (
                      <div className="mt-3 space-y-2">
                        <textarea
                          value={rejectNote}
                          onChange={(e) => setRejectNote(e.target.value)}
                          rows={2}
                          placeholder="Reason (shown to user)"
                          className="inp"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => setRejectFor(null)}
                            className="h-10 flex-1 rounded-xl bg-ink-900/5 text-sm font-semibold"
                          >
                            Cancel
                          </button>
                          <button
                            disabled={busyId === r.id}
                            onClick={() => review(r, 'reject', rejectNote)}
                            className="h-10 flex-1 rounded-xl bg-red-600 text-sm font-semibold text-white disabled:opacity-60"
                          >
                            Confirm reject
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex gap-2">
                        <button
                          disabled={busyId === r.id}
                          onClick={() => review(r, 'approve')}
                          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-500 text-sm font-semibold text-white disabled:opacity-60"
                        >
                          {busyId === r.id ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <CheckCircle2 size={14} />
                          )}
                          {isDeposit ? 'Approve deposit' : 'Mark sent'}
                        </button>
                        <button
                          disabled={busyId === r.id}
                          onClick={() => setRejectFor(r.id)}
                          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-100 text-sm font-semibold text-red-700 disabled:opacity-60"
                        >
                          <XCircle size={14} /> Reject
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
