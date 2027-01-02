import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import {
  Loader2, AlertTriangle, CheckCircle2, RotateCcw, MessageCircle, Inbox,
} from 'lucide-react';

interface DealRow {
  id: string;
  title: string | null;
  amount: number;
  status: string;
  buyer_id: string;
  seller_id: string;
  conversation_id: string | null;
  disputed_at: string | null;
  dispute_reason: string | null;
  updated_at: string | null;
}

interface DisputeRow {
  id: string;
  deal_id: string;
  opened_by: string;
  reason: string;
  status: string;
  created_at: string;
}

interface Person {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
}

type Resolution = 'release' | 'refund';

export default function AdminDisputes() {
  const { push } = useToast();
  const [loading, setLoading] = useState(true);
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [disputes, setDisputes] = useState<Record<string, DisputeRow>>({});
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [choice, setChoice] = useState<Resolution>('refund');
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);

    const { data: dealRows, error } = await supabase
      .from('deals')
      .select('id,title,amount,status,buyer_id,seller_id,conversation_id,disputed_at,dispute_reason,updated_at')
      .eq('status', 'disputed')
      .order('disputed_at', { ascending: true });

    if (error) {
      push(error.message, 'error');
      setLoading(false);
      return;
    }

    const list = (dealRows as DealRow[]) || [];
    setDeals(list);

    if (list.length === 0) {
      setDisputes({});
      setPeople({});
      setLoading(false);
      return;
    }

    const ids = list.map((d) => d.id);
    const [{ data: disputeRows }, { data: profileRows }] = await Promise.all([
      supabase
        .from('deal_disputes')
        .select('id,deal_id,opened_by,reason,status,created_at')
        .in('deal_id', ids)
        .eq('status', 'open')
        .order('created_at', { ascending: true }),
      supabase
        .from('profiles')
        .select('id,full_name,email,phone')
        .in('id', Array.from(new Set(list.flatMap((d) => [d.buyer_id, d.seller_id])))),
    ]);

    const byDeal: Record<string, DisputeRow> = {};
    for (const row of (disputeRows as DisputeRow[]) || []) {
      if (!byDeal[row.deal_id]) byDeal[row.deal_id] = row;
    }
    setDisputes(byDeal);

    const byId: Record<string, Person> = {};
    for (const p of (profileRows as Person[]) || []) byId[p.id] = p;
    setPeople(byId);

    setLoading(false);
  }, [push]);

  useEffect(() => { load(); }, [load]);

  const startResolve = (dealId: string) => {
    setOpenId(dealId);
    setChoice('refund');
    setNote('');
  };

  const resolve = async (deal: DealRow) => {
    const trimmed = note.trim();
    if (trimmed.length < 5) {
      push('Add a short note explaining the decision', 'error');
      return;
    }
    const verb = choice === 'release' ? 'release the escrow to the seller' : 'refund the buyer';
    const confirmText = `Deal: ${deal.title || 'Custom deal'}\nAmount: ${birr(Number(deal.amount))}\n\nThis will ${verb} and close the dispute. Continue?`;
    if (!window.confirm(confirmText)) return;

    setBusyId(deal.id);
    const { data, error } = await supabase.rpc('resolve_deal_dispute', {
      p_deal: deal.id,
      p_resolution: choice,
      p_note: trimmed,
    });
    setBusyId(null);

    if (error) { push(error.message, 'error'); return; }
    const res = data as { error?: string; message?: string } | null;
    if (res?.error) { push(res.error, 'error'); return; }

    push(res?.message || 'Dispute resolved', 'success');
    setOpenId(null);
    await load();
  };

  const name = (id: string) => {
    const p = people[id];
    return p?.full_name || p?.email || `${id.slice(0, 8)}…`;
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="animate-spin text-[#178a49]" size={28} />
      </div>
    );
  }

  if (deals.length === 0) {
    return (
      <div className="bg-white rounded-2xl p-10 text-center border border-gray-100 shadow-sm">
        <Inbox size={44} className="mx-auto text-gray-300 mb-3" />
        <h3 className="text-[16px] font-bold text-gray-800">No open disputes</h3>
        <p className="text-[13px] text-gray-500 mt-1">Escrow funds are released or refunded as soon as a dispute is opened.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        <AlertTriangle size={16} className="text-red-600" />
        <h2 className="text-[15px] font-bold text-ink-900">Escrow disputes</h2>
        <span className="ml-auto text-[11px] font-bold text-white bg-red-600 rounded-full px-2 py-0.5">
          {deals.length}
        </span>
      </div>

      {deals.map((deal) => {
        const dispute = disputes[deal.id];
        const reason = dispute?.reason || deal.dispute_reason || 'No reason given';
        const isOpen = openId === deal.id;
        const busy = busyId === deal.id;

        return (
          <div key={deal.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-gray-900 truncate">
                    {deal.title || 'Custom deal'}
                  </p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Opened {new Date(deal.disputed_at || dispute?.created_at || deal.updated_at || Date.now()).toLocaleString()}
                  </p>
                </div>
                <p className="text-[15px] font-extrabold text-gray-900 tabular-nums shrink-0">
                  {birr(Number(deal.amount))}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 mt-3">
                <div className="bg-gray-50 rounded-xl p-2.5">
                  <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Buyer</p>
                  <p className="text-[12px] font-semibold text-gray-800 truncate">{name(deal.buyer_id)}</p>
                </div>
                <div className="bg-gray-50 rounded-xl p-2.5">
                  <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Seller</p>
                  <p className="text-[12px] font-semibold text-gray-800 truncate">{name(deal.seller_id)}</p>
                </div>
              </div>

              <div className="mt-3 bg-red-50 border border-red-100 rounded-xl p-3">
                <p className="text-[10px] font-bold text-red-700 uppercase tracking-wide">
                  Reported by {dispute ? name(dispute.opened_by) : 'participant'}
                </p>
                <p className="text-[13px] text-red-900 mt-1 whitespace-pre-wrap break-words">{reason}</p>
              </div>

              {deal.conversation_id && (
                <Link
                  to={`/chat/${deal.conversation_id}`}
                  className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-bold text-[#178a49]"
                >
                  <MessageCircle size={13} /> Open the deal chat as an observer
                </Link>
              )}
            </div>

            {isOpen ? (
              <div className="border-t border-gray-100 p-4 space-y-3 bg-gray-50/60">
                <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Decision</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setChoice('refund')}
                    className={`h-11 rounded-xl text-[12px] font-bold flex items-center justify-center gap-1.5 border transition ${
                      choice === 'refund'
                        ? 'bg-white border-[#178a49] text-[#178a49] shadow-sm'
                        : 'bg-white/60 border-gray-200 text-gray-500'
                    }`}
                  >
                    <RotateCcw size={14} /> Refund buyer
                  </button>
                  <button
                    type="button"
                    onClick={() => setChoice('release')}
                    className={`h-11 rounded-xl text-[12px] font-bold flex items-center justify-center gap-1.5 border transition ${
                      choice === 'release'
                        ? 'bg-white border-[#178a49] text-[#178a49] shadow-sm'
                        : 'bg-white/60 border-gray-200 text-gray-500'
                    }`}
                  >
                    <CheckCircle2 size={14} /> Pay seller
                  </button>
                </div>

                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  placeholder="Why did you decide this? Both sides see this note."
                  className="w-full p-2.5 rounded-xl bg-white border border-gray-200 outline-none focus:border-[#178a49] text-[13px] resize-none"
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setOpenId(null)}
                    disabled={busy}
                    className="flex-1 h-11 rounded-xl text-[13px] font-bold bg-white text-gray-600 border border-gray-200 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => resolve(deal)}
                    disabled={busy}
                    className="flex-1 h-11 rounded-xl text-[13px] font-bold bg-[#178a49] text-white flex items-center justify-center gap-1.5 disabled:opacity-50 shadow-sm"
                  >
                    {busy ? <Loader2 size={15} className="animate-spin" /> : null}
                    {choice === 'release' ? 'Release to seller' : 'Refund buyer'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="border-t border-gray-100 p-3">
                <button
                  type="button"
                  onClick={() => startResolve(deal.id)}
                  className="w-full h-11 rounded-xl bg-[#178a49] text-white text-[13px] font-bold shadow-sm active:scale-[0.99] transition"
                >
                  Review &amp; resolve
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
