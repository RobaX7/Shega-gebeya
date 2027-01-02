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

type Filter = 'pending' | 'completed' | 'rejected' | 'all';

export default function AdminWallet() {
  const { push } = useToast();
  const [rows, setRows] = useState<Req[]>([]);
  const [filter, setFilter] = useState<Filter>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('wallet_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      console.error('[AdminWallet load]', error);
      push('Load error: ' + error.message, 'error');
      setLoading(false);
      return;
    }

    const list = (data as Req[]) ?? [];

    // Fetch profiles separately (avoids PostgREST ambiguous join)
    const userIds = Array.from(new Set(list.map((r) => r.user_id)));
    if (userIds.length > 0) {
      const { data: profiles, error: pErr } = await supabase
        .from('profiles')
        .select('id, email, full_name')
        .in('id', userIds);

      if (!pErr && profiles) {
        const map = new Map(profiles.map((p: any) => [p.id, p]));
        list.forEach((r) => {
          r._profile = map.get(r.user_id) ?? null;
        });
      }
    }

    setRows(list);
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
      <h2 className="font-bold">Wallet requests</h2>
      <p className="text-[11px] text-ink-500 mt-1">
        Verify deposits and pay out withdrawals.
      </p>

      <div className="mt-3 -mx-1 overflow-x-auto no-scrollbar">
        <div className="flex gap-1.5 px-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`shrink-0 h-8 px-3 rounded-full text-xs font-semibold ${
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

      <div className="mt-4 space-y-2">
        {loading && <p className="text-center text-xs text-ink-500 py-8">Loading…</p>}

        {!loading && filtered.length === 0 && (
          <p className="text-center text-xs text-ink-500 py-8">
            No {filter} requests.
          </p>
        )}

        {!loading && filtered.map((r) => {
          const isDeposit = r.type === 'deposit';
          const isPending = r.status === 'pending';
          return (
            <div
              key={r.id}
              className="bg-white rounded-2xl p-3 shadow-card border border-ink-900/[0.04]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isDeposit ? 'bg-ink-100 text-ink-700' : 'bg-brand-50 text-brand-600'
                    }`}
                  >
                    {isDeposit ? <ArrowDownToLine size={16} /> : <ArrowUpFromLine size={16} />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold">
                      {isDeposit ? 'Deposit' : 'Withdrawal'}
                    </p>
                    <p className="text-[10px] text-ink-500 truncate mt-0.5">
                      {r._profile?.full_name || r._profile?.email || r.user_id.slice(0, 8)}
                    </p>
                    <p className="text-[10px] text-ink-400 mt-0.5">
                      {new Date(r.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className={`text-[15px] font-bold tabular-nums ${isDeposit ? 'text-ink-900' : 'text-brand-600'}`}>
                    {birr(r.amount)}
                  </p>
                  <span
                    className={`inline-block mt-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${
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

              <div className="mt-2.5 pt-2.5 border-t border-ink-900/[0.05] space-y-1.5">
                {r.txn_id && (
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-ink-500 w-14">Txn ID</span>
                    <code className="flex-1 text-[11px] font-mono break-all">{r.txn_id}</code>
                    <button
                      onClick={() => copy(r.txn_id!)}
                      className="p-1 rounded bg-ink-900/5"
                    >
                      <Copy size={10} />
                    </button>
                  </div>
                )}
                {r.phone && (
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-ink-500 w-14">Send to</span>
                    <code className="flex-1 text-[11px] font-mono break-all">{r.phone}</code>
                    <button
                      onClick={() => copy(r.phone!)}
                      className="p-1 rounded bg-ink-900/5"
                    >
                      <Copy size={10} />
                    </button>
                  </div>
                )}
                {r.note && (
                  <p className="text-[11px] text-ink-600 italic">User note: {r.note}</p>
                )}
                {r.admin_note && (
                  <p className="text-[11px] text-ink-600 italic">Admin: {r.admin_note}</p>
                )}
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
                          className="flex-1 h-10 rounded-xl bg-ink-900/5 text-sm font-semibold"
                        >
                          Cancel
                        </button>
                        <button
                          disabled={busyId === r.id}
                          onClick={() => review(r, 'reject', rejectNote)}
                          className="flex-1 h-10 rounded-xl bg-red-600 text-white text-sm font-semibold disabled:opacity-60"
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
                        className="flex-1 h-10 rounded-xl bg-brand-500 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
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
                        className="flex-1 h-10 rounded-xl bg-red-100 text-red-700 text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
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
    </div>
  );
}
