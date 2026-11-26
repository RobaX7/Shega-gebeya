import { useCallback, useEffect, useState } from 'react';
import { Loader2, Lock, ShieldCheck, AlertTriangle, Send, Check, X, Package } from 'lucide-react';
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

const LABEL: Record<string, string> = {
  pending: 'Offer sent',
  paid: 'Money locked in escrow',
  delivered: 'Delivered — waiting for buyer',
  released: 'Completed — funds released',
  refunded: 'Refunded to buyer',
  disputed: 'In dispute — escrow frozen',
  cancelled: 'Offer cancelled',
};

interface Props {
  conversationId: string;
  me: string;
  buyerId: string;
  sellerId: string;
  offerOpen: boolean;
  onOfferClose: () => void;
}

export default function DealPanel({
  conversationId, me, buyerId, sellerId, offerOpen, onOfferClose,
}: Props) {
  const { push } = useToast();
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const [disputeOpen, setDisputeOpen] = useState(false);
  const [reason, setReason] = useState('');

  // Every money action below is gated on the deal row's own buyer/seller ids,
  // so a stale row from another buyer can never be accepted from this chat.
  const load = useCallback(async () => {
    const { data } = await supabase
      .from('deals')
      .select('*')
      .eq('conversation_id', conversationId);

    const ts = (d: DealRow) => new Date(d.created_at || 0).getTime();
    const rows = ((data as DealRow[]) || [])
      .filter((d) => d.buyer_id === buyerId && d.seller_id === sellerId)
      .sort((a, b) => ts(b) - ts(a));

    setDeals(rows);
  }, [conversationId, buyerId, sellerId]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel(`deals-${conversationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'deals', filter: `conversation_id=eq.${conversationId}` },
        () => load()
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [conversationId, load]);

  const call = async (fn: string, args: Record<string, unknown>, label: string) => {
    setBusy(label);
    const { data, error } = await supabase.rpc(fn, args);
    setBusy(null);
    if (error) { push(error.message, 'error'); await load(); return false; }
    const res = data as { error?: string; message?: string } | null;
    if (res?.error) { push(res.error, 'error'); await load(); return false; }
    if (res?.message) push(res.message, 'success');
    await load();
    return true;
  };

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
    if (ok) { onOfferClose(); setTitle(''); setAmount(''); setNote(''); }
  };

  // ---------- offer composer (opened from the chat's attach menu) ----------
  if (offerOpen) {
    return (
      <div className="px-3 pt-2">
        <div className="max-w-3xl mx-auto rounded-3xl bg-white shadow-apple-lg border border-black/5 p-3.5 sheet-in">
          <div className="flex items-center justify-between mb-2.5">
            <div>
              <p className="text-[14.5px] font-extrabold tracking-tight text-gray-900">New deal offer</p>
              <p className="text-[11px] text-gray-400 font-medium">Escrow protected · buyer pays from Shega Money</p>
            </div>
            <button
              onClick={onOfferClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center active:scale-95"
            >
              <X size={15} />
            </button>
          </div>

          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What are you offering?"
            className="w-full h-11 px-3.5 rounded-2xl bg-[#f6f8fa] border border-transparent focus:border-brand-200 focus:bg-white outline-none text-[14px] mb-2"
          />
          <div className="flex gap-2 mb-2">
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
              inputMode="decimal"
              placeholder="Amount (ETB)"
              className="flex-1 h-11 px-3.5 rounded-2xl bg-[#f6f8fa] border border-transparent focus:border-brand-200 focus:bg-white outline-none text-[14px] tabular-nums"
            />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note (optional)"
              className="flex-1 h-11 px-3.5 rounded-2xl bg-[#f6f8fa] border border-transparent focus:border-brand-200 focus:bg-white outline-none text-[14px]"
            />
          </div>
          <button
            onClick={submitOffer}
            disabled={busy === 'offer'}
            className="w-full h-11 rounded-2xl bg-[#178a49] text-white text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 shadow-[0_6px_16px_rgba(23,138,73,0.28)]"
          >
            {busy === 'offer' ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Send offer
          </button>
        </div>
      </div>
    );
  }

  const deal = deals.find((d) => ACTIVE.includes(d.status));
  if (!deal) return null;

  const dealIsBuyer = deal.buyer_id === me;
  const dealIsSeller = deal.seller_id === me;
  const disputed = deal.status === 'disputed';
  const value = Number(deal.amount);

  const primary =
    'w-full h-11 rounded-2xl text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50';
  const secondary =
    'w-full h-11 rounded-2xl text-[13.5px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 bg-[#f1f3f6] text-gray-600';

  const pending = () => <Loader2 size={15} className="animate-spin" />;

  return (
    <div className="px-3 pt-2">
      <div
        className={`max-w-3xl mx-auto rounded-3xl bg-white border p-3.5 shadow-apple-lg sheet-in ${
          disputed ? 'border-red-200' : 'border-black/5'
        }`}
      >
        <div className="flex gap-3">
          <div
            className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 ${
              disputed ? 'bg-red-50 text-red-500' : 'bg-brand-50 text-brand-600'
            }`}
          >
            {disputed ? <AlertTriangle size={22} /> : <Package size={22} />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-extrabold tracking-tight text-gray-900 truncate">
              {deal.title || 'Custom deal'}
            </p>
            <p className={`text-[11.5px] font-semibold ${disputed ? 'text-red-500' : 'text-brand-600'}`}>
              {LABEL[deal.status] ?? deal.status}
            </p>
            {deal.note && <p className="text-[11.5px] text-gray-400 mt-0.5 truncate">{deal.note}</p>}
          </div>
          <Lock size={15} className="text-gray-300 shrink-0 mt-1" />
        </div>

        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-[12.5px]">
            <span className="text-gray-500 font-medium">Offer amount</span>
            <span className="font-bold text-gray-800 tabular-nums">{birr(value)}</span>
          </div>
          <div className="flex items-center justify-between text-[12.5px]">
            <span className="text-gray-500 font-medium">Escrow protection</span>
            <span className="font-bold text-brand-600">Included</span>
          </div>
        </div>

        <div className="mt-2.5 pt-2.5 border-t border-dashed border-gray-200 flex items-center justify-between">
          <span className="text-[13px] font-bold text-gray-900">Total</span>
          <span className="text-[18px] font-extrabold text-brand-700 tabular-nums">{birr(value)}</span>
        </div>

        <div className="mt-3 space-y-2">
          {deal.status === 'pending' && dealIsBuyer && (
            <>
              <button
                onClick={() => call('accept_deal', { p_deal_id: deal.id }, 'accept')}
                disabled={!!busy}
                className={`${primary} bg-[#178a49] text-white shadow-[0_6px_16px_rgba(23,138,73,0.28)]`}
              >
                {busy === 'accept' ? pending() : <Check size={16} strokeWidth={3} />} Accept &amp; pay
              </button>
              <button
                onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')}
                disabled={!!busy}
                className={secondary}
              >
                {busy === 'decline' ? pending() : <X size={16} strokeWidth={2.6} />} Reject
              </button>
            </>
          )}

          {deal.status === 'pending' && dealIsSeller && (
            <button
              onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')}
              disabled={!!busy}
              className={secondary}
            >
              {busy === 'decline' ? pending() : <X size={16} strokeWidth={2.6} />} Cancel offer
            </button>
          )}

          {deal.status === 'paid' && dealIsSeller && (
            <button
              onClick={() => call('mark_deal_delivered', { p_deal: deal.id }, 'deliver')}
              disabled={!!busy}
              className={`${primary} bg-[#178a49] text-white shadow-[0_6px_16px_rgba(23,138,73,0.28)]`}
            >
              {busy === 'deliver' ? pending() : null} Mark as delivered
            </button>
          )}

          {deal.status === 'paid' && dealIsBuyer && (
            <>
              <button
                onClick={() => call('release_deal_escrow', { p_deal: deal.id }, 'release')}
                disabled={!!busy}
                className={`${primary} bg-[#178a49] text-white shadow-[0_6px_16px_rgba(23,138,73,0.28)]`}
              >
                {busy === 'release' ? pending() : <Check size={16} strokeWidth={3} />} Release funds
              </button>
              <button
                onClick={() => setDisputeOpen(true)}
                disabled={!!busy}
                className={`${secondary} text-red-600`}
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
                className={`${primary} bg-[#178a49] text-white shadow-[0_6px_16px_rgba(23,138,73,0.28)]`}
              >
                {busy === 'release' ? pending() : <Check size={16} strokeWidth={3} />} Confirm &amp; release
              </button>
              <button
                onClick={() => setDisputeOpen(true)}
                disabled={!!busy}
                className={`${secondary} text-red-600`}
              >
                Dispute
              </button>
            </>
          )}

          {deal.status === 'delivered' && dealIsSeller && (
            <p className="text-[11.5px] text-gray-400 text-center py-1">
              Waiting for the buyer to confirm and release the funds.
            </p>
          )}

          {disputed && (
            <p className="text-[11px] text-red-500/80 text-center">
              Shega support will review and release or refund. Neither side can touch the funds meanwhile.
            </p>
          )}
        </div>

        {disputeOpen && (
          <div className="mt-2.5 space-y-2">
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="Explain what went wrong…"
              className="w-full p-3 rounded-2xl bg-[#f6f8fa] border border-transparent focus:border-red-200 focus:bg-white outline-none text-[13px] resize-none"
            />
            <div className="flex gap-2">
              <button
                onClick={async () => {
                  const ok = await call('dispute_deal', { p_deal: deal.id, p_reason: reason.trim() }, 'dispute');
                  if (ok) { setDisputeOpen(false); setReason(''); }
                }}
                disabled={busy === 'dispute'}
                className={`${primary} bg-red-600 text-white`}
              >
                {busy === 'dispute' ? pending() : null} Open dispute
              </button>
              <button
                onClick={() => { setDisputeOpen(false); setReason(''); }}
                className={secondary}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <p className="mt-2 text-[10px] text-gray-300 text-center flex items-center justify-center gap-1">
          <ShieldCheck size={11} /> Funds are held safely until you confirm
        </p>
      </div>
    </div>
  );
}
