import { useCallback, useEffect, useState } from 'react';
import { Loader2, Lock, ShieldCheck, AlertTriangle, Send, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';

export interface DealRow {
  id: string;
  title: string | null;
  amount: number;
  status: string;
  note: string | null;
  buyer_id: string;
  seller_id: string;
  created_at: string;
}

const ACTIVE = ['pending', 'paid', 'delivered', 'disputed'];

const STATUS: Record<string, { label: string; tone: string }> = {
  pending:   { label: 'Offer sent',                    tone: 'text-amber-700 bg-amber-50 border-amber-200' },
  paid:      { label: 'Money locked in escrow',        tone: 'text-[#178a49] bg-[#eef8f3] border-[#c9e9d7]' },
  delivered: { label: 'Delivered — waiting for buyer', tone: 'text-blue-700 bg-blue-50 border-blue-200' },
  released:  { label: 'Completed — funds released',    tone: 'text-gray-600 bg-gray-50 border-gray-200' },
  refunded:  { label: 'Refunded to buyer',             tone: 'text-gray-600 bg-gray-50 border-gray-200' },
  disputed:  { label: 'In dispute — escrow frozen',    tone: 'text-red-700 bg-red-50 border-red-200' },
  cancelled: { label: 'Offer cancelled',               tone: 'text-gray-500 bg-gray-50 border-gray-200' },
};

interface Props {
  conversationId: string;
  me: string;
  buyerId: string;
  sellerId: string;
}

export default function DealPanel({ conversationId, me, buyerId, sellerId }: Props) {
  const { push } = useToast();
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const [disputeOpen, setDisputeOpen] = useState(false);
  const [reason, setReason] = useState('');

  // Conversation-level role, only used to decide who may open a new offer.
  // Deal-level roles below are what gate accept/pay/deliver: an old deal row in
  // this conversation can carry a different buyer, and trusting the conversation
  // role made the panel offer "Accept & pay" on someone else's offer.
  const isSeller = me === sellerId;

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('deals')
      .select('*')
      .eq('conversation_id', conversationId);

    const ts = (d: DealRow) => new Date(d.created_at || 0).getTime();
    const rows = ((data as DealRow[]) || [])
      // Only deals that belong to this exact buyer <-> seller pair. Anything else
      // in the conversation (legacy or mislinked row) is ignored, never rendered.
      .filter((d) => d.buyer_id === buyerId && d.seller_id === sellerId)
      .sort((a, b) => ts(b) - ts(a));

    setDeals(rows);
  }, [conversationId, buyerId, sellerId]);

  useEffect(() => {
    load();
    const channel = supabase.channel(`deals-${conversationId}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'deals', filter: `conversation_id=eq.${conversationId}` },
        () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [conversationId, load]);

  const call = async (fn: string, args: Record<string, unknown>, label: string) => {
    setBusy(label);
    const { data, error } = await supabase.rpc(fn, args);
    setBusy(null);
    if (error) { push(error.message, 'error'); await load(); return false; }
    const res = data as { error?: string; message?: string } | null;
    // Re-read on refusal too, so a stale card the server rejects disappears.
    if (res?.error) { push(res.error, 'error'); await load(); return false; }
    if (res?.message) push(res.message, 'success');
    await load();
    return true;
  };

  const deal = deals.find(d => ACTIVE.includes(d.status));
  const lastClosed = deals[0];
  // Per-deal roles: only the buyer of this deal may accept/release it.
  const dealIsBuyer = !!deal && deal.buyer_id === me;
  const dealIsSeller = !!deal && deal.seller_id === me;

  const submitOffer = async () => {
    const value = Number(amount);
    if (!title.trim() || !value || value <= 0) {
      push('Describe the offer and enter an amount', 'error');
      return;
    }
    const ok = await call('create_deal_offer', {
      p_conversation: conversationId,
      p_title: title.trim(),
      p_amount: value,
      p_note: note.trim() || null,
    }, 'offer');
    if (ok) { setShowForm(false); setTitle(''); setAmount(''); setNote(''); }
  };

  const rowAction = (label: string) =>
    'flex-1 h-11 rounded-xl text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition disabled:opacity-50';

  if (!deal) {
    return (
      <div className="bg-white border-t border-gray-100 px-4 py-2">
        {showForm ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-bold text-gray-900">New deal offer</p>
              <button onClick={() => setShowForm(false)} className="text-[12px] font-semibold text-gray-400">Cancel</button>
            </div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What are you offering?"
              className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 outline-none focus:border-[#178a49] text-[14px]"
            />
            <div className="flex gap-2">
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                inputMode="decimal"
                placeholder="Amount (ETB)"
                className="flex-1 h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 outline-none focus:border-[#178a49] text-[14px] tabular-nums"
              />
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note (optional)"
                className="flex-1 h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 outline-none focus:border-[#178a49] text-[14px]"
              />
            </div>
            <button
              onClick={submitOffer}
              disabled={busy === 'offer'}
              className="w-full h-11 rounded-xl bg-[#178a49] text-white text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
            >
              {busy === 'offer' ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Send offer
            </button>
            <p className="text-[10px] text-gray-400 text-center">The buyer pays from their Shega Money wallet into escrow.</p>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-gray-400">
              {lastClosed ? `Last deal ${STATUS[lastClosed.status]?.label.toLowerCase() ?? lastClosed.status}` : 'No deal yet — agree a price in chat.'}
            </p>
            {isSeller && (
              <button
                onClick={() => setShowForm(true)}
                className="shrink-0 h-9 px-4 rounded-full bg-[#eef8f3] text-[#178a49] text-[12px] font-bold active:scale-95 transition flex items-center gap-1.5"
              >
                <Send size={13} /> Make an offer
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const meta = STATUS[deal.status] ?? { label: deal.status, tone: 'text-gray-600 bg-gray-50 border-gray-200' };
  const value = Number(deal.amount);

  return (
    <div className="bg-white border-t border-gray-100 px-4 py-2.5">
      <div className={`rounded-2xl border p-3 ${meta.tone}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {deal.status === 'disputed'
              ? <AlertTriangle size={15} className="shrink-0" />
              : deal.status === 'released'
                ? <ShieldCheck size={15} className="shrink-0" />
                : <Lock size={15} className="shrink-0" />}
            <p className="text-[13px] font-bold truncate">{deal.title || 'Custom deal'}</p>
          </div>
          <p className="text-[14px] font-extrabold tabular-nums shrink-0">{birr(value)}</p>
        </div>

        <p className="text-[11px] font-semibold mt-1 opacity-80">{meta.label}</p>

        {deal.status === 'disputed' && (
          <p className="text-[10px] mt-1 opacity-70">Shega support will review and release or refund. Neither side can touch the funds meanwhile.</p>
        )}

        <div className="flex gap-2 mt-2.5">
          {deal.status === 'pending' && dealIsBuyer && (
            <>
              <button
                onClick={() => call('accept_deal', { p_deal_id: deal.id }, 'accept')}
                disabled={!!busy}
                className={`${rowAction('accept')} bg-[#178a49] text-white`}
              >
                {busy === 'accept' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} strokeWidth={3} />}
                Accept &amp; pay
              </button>
              <button
                onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')}
                disabled={!!busy}
                className={`${rowAction('decline')} bg-white/70 text-gray-600 border border-gray-200`}
              >
                Decline
              </button>
            </>
          )}

          {deal.status === 'pending' && dealIsSeller && (
            <button
              onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')}
              disabled={!!busy}
              className={`${rowAction('decline')} bg-white/70 text-gray-600 border border-gray-200`}
            >
              {busy === 'decline' ? <Loader2 size={14} className="animate-spin" /> : null} Cancel offer
            </button>
          )}

          {deal.status === 'paid' && dealIsSeller && (
            <button
              onClick={() => call('mark_deal_delivered', { p_deal: deal.id }, 'deliver')}
              disabled={!!busy}
              className={`${rowAction('deliver')} bg-[#178a49] text-white`}
            >
              {busy === 'deliver' ? <Loader2 size={14} className="animate-spin" /> : null} Mark as delivered
            </button>
          )}

          {deal.status === 'paid' && dealIsBuyer && (
            <>
              <button
                onClick={() => call('release_deal_escrow', { p_deal: deal.id }, 'release')}
                disabled={!!busy}
                className={`${rowAction('release')} bg-[#178a49] text-white`}
              >
                {busy === 'release' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} strokeWidth={3} />}
                Release funds
              </button>
              <button
                onClick={() => setDisputeOpen(true)}
                disabled={!!busy}
                className={`${rowAction('dispute')} bg-white/70 text-red-600 border border-red-200`}
              >
                Dispute
              </button>
            </>
          )}

          {deal.status === 'delivered' && dealIsBuyer && (
            <>
              <button
                onClick={() => call('release_deal_escrow', { p_deal: deal.id }, 'release')}
                disabled={!!busy}
                className={`${rowAction('release')} bg-[#178a49] text-white`}
              >
                {busy === 'release' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} strokeWidth={3} />}
                Confirm &amp; release
              </button>
              <button
                onClick={() => setDisputeOpen(true)}
                disabled={!!busy}
                className={`${rowAction('dispute')} bg-white/70 text-red-600 border border-red-200`}
              >
                Dispute
              </button>
            </>
          )}

          {deal.status === 'delivered' && dealIsSeller && (
            <p className="text-[11px] opacity-70">Waiting for the buyer to confirm and release the funds.</p>
          )}

          {deal.status === 'paid' && !dealIsBuyer && !dealIsSeller && (
            <p className="text-[11px] opacity-70">Funds are held in escrow.</p>
          )}
        </div>

        {disputeOpen && (
          <div className="mt-2.5 space-y-2">
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="Explain what went wrong..."
              className="w-full p-2.5 rounded-xl bg-white border border-red-200 outline-none focus:border-red-400 text-[13px] resize-none"
            />
            <div className="flex gap-2">
              <button
                onClick={async () => {
                  const ok = await call('dispute_deal', { p_deal: deal.id, p_reason: reason.trim() }, 'dispute');
                  if (ok) { setDisputeOpen(false); setReason(''); }
                }}
                disabled={busy === 'dispute'}
                className={`${rowAction('dispute')} bg-red-600 text-white`}
              >
                {busy === 'dispute' ? <Loader2 size={14} className="animate-spin" /> : null} Open dispute
              </button>
              <button
                onClick={() => { setDisputeOpen(false); setReason(''); }}
                className={`${rowAction('cancel')} bg-white text-gray-600 border border-gray-200`}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
