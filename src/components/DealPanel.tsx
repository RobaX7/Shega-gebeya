import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Loader2, Lock, ShieldCheck, AlertTriangle, Send, Check, X, Package, ArrowRight,
  Wallet, CircleAlert,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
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

const STEPS = ['Offer', 'Paid', 'Delivered', 'Released'];

const stepIndex = (status: string) => {
  if (status === 'pending') return 0;
  if (status === 'paid') return 1;
  if (status === 'delivered') return 2;
  if (status === 'released') return 3;
  return 1;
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
  const { refreshProfile } = useAuth();
  const nav = useNavigate();
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const [disputeOpen, setDisputeOpen] = useState(false);
  const [reason, setReason] = useState('');

  // Every money action below is gated on the deal row's own buyer/seller ids,
  // so a stale row from another buyer can never be accepted from this chat.
  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase
      .from('deals')
      .select('*')
      .eq('conversation_id', conversationId);

    // A failed read must never blank the card out: that looks like the deal
    // vanished right after paying. Keep what we have and show the reason.
    if (loadError) {
      setError(loadError.message);
      return;
    }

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
    setError(null);
    const { data, error: rpcError } = await supabase.rpc(fn, args);
    setBusy(null);
    const res = data as { error?: string; message?: string } | null;

    // Show the failure inline too, so it is impossible to miss (and impossible
    // to read a failed payment as a successful one).
    const failure = rpcError?.message || res?.error;
    if (failure) {
      setError(failure);
      push(failure, 'error');
      await load();
      return false;
    }

    if (res?.message) push(res.message, 'success');
    await refreshProfile();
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

  const field =
    'w-full h-11 px-3.5 rounded-2xl bg-[#f4f6f5] ring-1 ring-black/[0.03] border border-transparent focus:border-brand-300 focus:bg-white outline-none text-[14px] transition';

  // ---------- offer composer (opened from the chat's attach menu) ----------
  if (offerOpen) {
    return (
      <div className="px-3 pt-2">
        <div className="max-w-3xl mx-auto rounded-[24px] bg-white/95 backdrop-blur ring-1 ring-black/[0.05] shadow-[0_-8px_30px_-18px_rgba(15,60,36,0.45)] p-3.5 sheet-in">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="min-w-0">
              <p className="text-[15px] font-extrabold tracking-tight text-[#0f172a]">New deal offer</p>
              <p className="text-[11px] text-gray-400 font-semibold mt-0.5 flex items-center gap-1">
                <ShieldCheck size={11} className="text-brand-600" />
                Escrow protected · buyer pays from Shega Money
              </p>
            </div>
            <button
              onClick={onOfferClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center active:scale-95 shrink-0"
            >
              <X size={15} />
            </button>
          </div>

          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What are you offering?"
            className={`${field} mb-2`}
          />
          <div className="flex gap-2 mb-2.5">
            <div className="relative flex-1 min-w-0">
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                inputMode="decimal"
                placeholder="Amount"
                className={`${field} pr-12 tabular-nums`}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gray-400">ETB</span>
            </div>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note (optional)"
              className={`${field} flex-1 min-w-0`}
            />
          </div>
          <button
            onClick={submitOffer}
            disabled={busy === 'offer'}
            className="w-full h-11 rounded-2xl bg-gradient-to-br from-[#25b46a] to-[#127a41] text-white text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 shadow-[0_10px_22px_-10px_rgba(23,138,73,0.9)]"
          >
            {busy === 'offer' ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />} Send offer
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
  const step = stepIndex(deal.status);

  const primary =
    'w-full h-11 rounded-2xl text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 bg-gradient-to-br from-[#25b46a] to-[#127a41] text-white shadow-[0_10px_22px_-12px_rgba(23,138,73,0.95)]';
  const secondary =
    'w-full h-11 rounded-2xl text-[13.5px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 bg-[#f2f5f3] text-gray-600';

  const pending = () => <Loader2 size={15} className="animate-spin" />;

  return (
    <div className="px-3 pt-2">
      <div
        className={`max-w-3xl mx-auto rounded-[24px] bg-white/95 backdrop-blur ring-1 p-3.5 shadow-[0_-10px_34px_-20px_rgba(15,60,36,0.5)] sheet-in ${
          disputed ? 'ring-red-200' : 'ring-black/[0.05]'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-12 h-12 rounded-[16px] flex items-center justify-center shrink-0 ${
              disputed ? 'bg-red-50 text-red-500' : 'bg-gradient-to-br from-brand-50 to-[#e3f2e9] text-brand-700'
            }`}
          >
            {disputed ? <AlertTriangle size={20} /> : <Package size={20} />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-extrabold tracking-tight text-[#0f172a] truncate">
              {deal.title || 'Custom deal'}
            </p>
            <p className={`text-[11.5px] font-bold mt-0.5 ${disputed ? 'text-red-500' : 'text-brand-600'}`}>
              {LABEL[deal.status] ?? deal.status}
            </p>
            {deal.note && <p className="text-[11.5px] text-gray-400 mt-0.5 truncate">{deal.note}</p>}
          </div>
          <div className="text-right shrink-0">
            <p className="text-[17px] font-extrabold text-[#0f172a] tabular-nums leading-none">{birr(value)}</p>
            <p className="text-[9.5px] font-bold uppercase tracking-wider text-gray-400 mt-1 flex items-center justify-end gap-1">
              <Lock size={9} /> Escrow
            </p>
          </div>
        </div>

        {/* progress */}
        <div className="mt-3 flex items-center gap-1">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1 flex items-center gap-1 min-w-0">
              <div className="flex-1 min-w-0">
                <div
                  className={`h-1 rounded-full ${
                    disputed && i === step
                      ? 'bg-red-400'
                      : i <= step
                        ? 'bg-gradient-to-r from-[#25b46a] to-[#178a49]'
                        : 'bg-gray-200/80'
                  }`}
                />
                <p className={`mt-1 text-[9px] font-bold truncate ${i <= step && !disputed ? 'text-brand-700' : 'text-gray-400'}`}>
                  {disputed && i === step ? 'Frozen' : s}
                </p>
              </div>
            </div>
          ))}
        </div>

        {error && (
          <div className="mt-3 flex items-start gap-2 p-2.5 rounded-2xl bg-red-50 ring-1 ring-red-100 text-red-700">
            <CircleAlert size={14} className="shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-semibold leading-relaxed break-words">{error}</p>
              {/balance|insufficient|top up/i.test(error) && (
                <button
                  onClick={() => nav('/wallet')}
                  className="mt-1.5 text-[11.5px] font-bold text-brand-700 underline underline-offset-2"
                >
                  Add funds to your wallet
                </button>
              )}
            </div>
            <button onClick={() => setError(null)} aria-label="Dismiss" className="shrink-0 text-red-400 p-0.5">
              <X size={13} />
            </button>
          </div>
        )}

        <div className="mt-3 space-y-2">
          {deal.status === 'pending' && dealIsBuyer && (
            <>
              <button
                onClick={() => call('accept_deal', { p_deal_id: deal.id }, 'accept')}
                disabled={!!busy}
                className={primary}
              >
                {busy === 'accept' ? pending() : <Check size={16} strokeWidth={3} />} Accept &amp; pay {birr(value)}
              </button>
              <button
                onClick={() => nav('/wallet')}
                disabled={!!busy}
                className={secondary}
              >
                <Wallet size={15} /> Top up wallet
              </button>
              <button
                onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')}
                disabled={!!busy}
                className={`${secondary} !bg-transparent !text-gray-400`}
              >
                {busy === 'decline' ? pending() : <X size={15} strokeWidth={2.6} />} Reject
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
              className={primary}
            >
              {busy === 'deliver' ? pending() : <ArrowRight size={16} strokeWidth={2.6} />} Mark as delivered
            </button>
          )}

          {deal.status === 'paid' && dealIsBuyer && (
            <>
              <button
                onClick={() => call('release_deal_escrow', { p_deal: deal.id }, 'release')}
                disabled={!!busy}
                className={primary}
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
                className={primary}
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
            <p className="text-[11px] text-red-500/80 text-center leading-relaxed px-2">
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
              className="w-full p-3 rounded-2xl bg-[#f4f6f5] ring-1 ring-black/[0.03] border border-transparent focus:border-red-200 focus:bg-white outline-none text-[13px] resize-none"
            />
            <div className="flex gap-2">
              <button
                onClick={async () => {
                  const ok = await call('dispute_deal', { p_deal: deal.id, p_reason: reason.trim() }, 'dispute');
                  if (ok) { setDisputeOpen(false); setReason(''); }
                }}
                disabled={busy === 'dispute'}
                className={`${primary} !bg-none !bg-red-600 !shadow-none`}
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

        <p className="mt-2 text-[10px] text-gray-300 text-center flex items-center justify-center gap-1 font-medium">
          <ShieldCheck size={11} /> Funds are held safely until you confirm
        </p>
      </div>
    </div>
  );
}
