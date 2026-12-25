import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Loader2, Lock, ShieldCheck, AlertTriangle, Send, Check, X, Package, ArrowRight,
  Wallet, CircleAlert, RefreshCw,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';
import { offerView } from '@/lib/offerActions';
import { publicProducts } from '@/lib/productVisibility';
import TransferPanel from '@/components/TransferPanel';
import {
  ASSET_OPTIONS, assetOption, loadTransfer, type AssetType, type TransferRow,
} from '@/lib/transfer';
import { uploadProductImage } from '@/lib/imageUpload';

export interface DealRow {
  id: string;
  title: string | null;
  amount: number;
  status: string;
  note: string | null;
  buyer_id: string;
  seller_id: string;
  created_at: string;
  delivery_days?: number | null;
  product_id?: string | null;
  created_by?: string | null;
  expires_at?: string | null;
  payer_id?: string | null;
  payee_id?: string | null;
}

const ACTIVE = ['pending', 'paid', 'delivered', 'disputed'];

const LABEL: Record<string, string> = {
  pending: 'Offer sent',
  paid: 'Funded in escrow',
  delivered: 'Delivered — waiting for buyer',
  released: 'Released — deal complete',
  refunded: 'Refunded to buyer',
  disputed: 'In dispute — escrow frozen',
  declined: 'Declined',
  expired: 'Expired',
  superseded: 'Superseded by a counter-offer',
  cancelled: 'Offer withdrawn',
};

const STEPS = ['Offer', 'Paid', 'Delivered', 'Released'];

/** Plain language for the money path; technical RPC text never reaches the card. */
const plainDealError = (message: string) => {
  if (/failed to fetch|network|load failed|timeout|offline/i.test(message)) {
    return 'No connection. Check your network and try again.';
  }
  if (/already been paid/i.test(message)) return 'This offer has already been paid.';
  if (/no longer pending|already answered/i.test(message)) return 'This offer was already answered.';
  if (/expired/i.test(message)) return 'This offer expired. Ask for a new one.';
  if (/does not have enough balance/i.test(message)) {
    return 'The payer\u2019s wallet does not have enough balance yet. Nothing was taken.';
  }
  if (/wallet update was blocked/i.test(message)) {
    return 'The payment was stopped before any money moved. Nothing was taken.';
  }
  return message;
};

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
  /** Display name of the other participant, from the shared profile cache. */
  peerName?: string;
  offerOpen: boolean;
  onOfferClose: () => void;
  onOpenOffer: () => void;
}

export default function DealPanel({
  conversationId, me, buyerId, sellerId, peerName, offerOpen, onOfferClose, onOpenOffer,
}: Props) {
  const { push } = useToast();
  const { profile, refreshProfile, user } = useAuth();
  const nav = useNavigate();
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastErrorRef = useRef<string | null>(null);
  const reloadTimer = useRef<number | null>(null);

  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [days, setDays] = useState('');
  const [productId, setProductId] = useState('');
  const [counterOf, setCounterOf] = useState<string | null>(null);
  const [side, setSide] = useState<'selling' | 'buying'>(me === sellerId ? 'selling' : 'buying');
  const [products, setProducts] = useState<Array<{ id: string; name: string; seller_id: string }>>([]);
  const [transfers, setTransfers] = useState<Record<string, TransferRow>>({});

  // Verified transfer composer: an account or asset sale, not a plain deal.
  const [transferOn, setTransferOn] = useState(false);
  const [assetType, setAssetType] = useState<AssetType>('telegram_channel');
  const [assetLabel, setAssetLabel] = useState('');
  const [assetRef, setAssetRef] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [proofKey, setProofKey] = useState('');
  const [proofBusy, setProofBusy] = useState(false);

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
      const message = plainDealError(loadError.message);
      if (lastErrorRef.current !== message) {
        lastErrorRef.current = message;
        setError(message);
      }
      return;
    }
    lastErrorRef.current = null;

    const ts = (d: DealRow) => new Date(d.created_at || 0).getTime();
    // Both people are participants: an offer this person created as the seller
    // has them as seller_id, and one they created as the buyer has them as
    // buyer_id. Filtering on one fixed orientation hid half the offers.
    const rows = ((data as DealRow[]) || [])
      .filter((d) =>
        (d.buyer_id === buyerId || d.buyer_id === sellerId) &&
        (d.seller_id === buyerId || d.seller_id === sellerId)
      )
      .sort((a, b) => ts(b) - ts(a));

    setDeals(rows);

    if (rows.length > 0) {
      const { data: transferRows } = await supabase
        .from('transfer_offers')
        .select('*')
        .in('deal_id', rows.map((r) => r.id));
      const map: Record<string, TransferRow> = {};
      for (const row of (transferRows as TransferRow[]) ?? []) map[row.deal_id] = row;
      setTransfers(map);
    } else {
      setTransfers({});
    }
  }, [conversationId, buyerId, sellerId]);

  const scheduleLoad = useCallback(() => {
    if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
    reloadTimer.current = window.setTimeout(() => { void load(); }, 250);
  }, [load]);

  useEffect(() => {
    load();
    // Sweep expired offers once when the thread opens (cheap, idempotent).
    supabase.rpc('expire_deal_offers').then(({ error: sweepError }) => {
      if (!sweepError) scheduleLoad();
    });
    // Verified-transfer timeouts: hold an unfinished hand-over for support and
    // pay the seller when the review window ended with no dispute.
    supabase.rpc('settle_due_transfers').then(({ error: settleError }) => {
      if (!settleError) scheduleLoad();
    });
    supabase
      .from('products')
      .select('id, name, seller_id')
      .in('seller_id', [buyerId, sellerId])
      .eq('is_active', true)
      .limit(40)
      .then(({ data }) =>
        setProducts(publicProducts(data as Array<{ id: string; name: string; seller_id: string; approval_status?: string | null }>))
      );
    const channel = supabase
      .channel(`deals-${conversationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'deals', filter: `conversation_id=eq.${conversationId}` },
        scheduleLoad
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
      if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
    };
  }, [conversationId, load, sellerId, scheduleLoad]);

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
      // Keep the real database detail in the console: a generic "blocked" is
      // impossible to diagnose, the Postgres code/message is not.
      if (rpcError) {
        console.error('[offer] RPC failed', {
          fn,
          code: (rpcError as { code?: string }).code,
          message: rpcError.message,
          details: (rpcError as { details?: string }).details,
          hint: (rpcError as { hint?: string }).hint,
        });
      } else {
        console.error('[offer] rejected by the server', { fn, error: res?.error });
      }
      // One inline error only: a toast plus the card is the duplicate the old
      // panel produced on every retry.
      const message = plainDealError(failure);
      setError(message);
      lastErrorRef.current = message;
      await load();
      return false;
    }

    lastErrorRef.current = null;
    if (res?.message) push(res.message, 'success');
    await refreshProfile();
    await load();
    return true;
  };

  const resetForm = () => {
    onOfferClose();
    setTitle(''); setAmount(''); setNote(''); setDays(''); setProductId(''); setCounterOf(null);
    setSide(me === sellerId ? 'selling' : 'buying');
    setTransferOn(false); setAssetLabel(''); setAssetRef(''); setProofNote(''); setProofKey('');
  };

  const uploadProof = async (file: File) => {
    if (!user) return;
    setProofBusy(true);
    try {
      const res = await uploadProductImage(file, user.id);
      setProofKey(res.fullKey);
      push('Proof attached', 'success');
    } catch (err) {
      push(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setProofBusy(false);
    }
  };

  const submitOffer = async () => {
    const value = Number(amount);
    if (!title.trim() || title.trim().length < 2) {
      push('Give the offer a short title', 'error');
      return;
    }
    if (!value || value <= 0) {
      push('Enter a price greater than 0', 'error');
      return;
    }

    if (transferOn) {
      if (assetRef.trim().length < 2) {
        push('Add the link or username of the account', 'error');
        return;
      }
      if (assetType === 'other' && assetLabel.trim().length < 2) {
        push('Say what you are transferring', 'error');
        return;
      }
      if (proofNote.trim().length < 10 && !proofKey) {
        push('Add proof that the owner controls the account', 'error');
        return;
      }
      const ok = await call('create_transfer_offer', {
        p_conversation: conversationId,
        p_title: title.trim(),
        p_amount: value,
        p_note: note.trim() || null,
        p_delivery_days: days.trim() ? Number(days) : null,
        p_supersedes: counterOf,
        p_i_am_selling: side === 'selling',
        p_asset_type: assetType,
        p_asset_label: assetLabel.trim() || null,
        p_asset_ref: assetRef.trim(),
        p_proof_note: proofNote.trim() || null,
        p_proof_url: proofKey || null,
      }, 'offer');
      if (ok) resetForm();
      return;
    }

    const ok = await call('create_deal_offer', {
      p_conversation: conversationId,
      p_title: title.trim(),
      p_amount: value,
      p_note: note.trim() || null,
      p_delivery_days: days.trim() ? Number(days) : null,
      p_product_id: productId || null,
      p_supersedes: counterOf,
      p_i_am_selling: side === 'selling',
    }, 'offer');
    if (ok) resetForm();
  };

  // Only the seller's products can be linked to this offer. The seller is the
  // person the chosen side makes the payee — never the conversation column.
  const otherId = me === buyerId ? sellerId : buyerId;
  const sellerForSide = side === 'selling' ? me : otherId;
  const sideProducts = products.filter((p) => p.seller_id === sellerForSide);

  const startCounter = (deal: DealRow) => {
    setCounterOf(deal.id);
    setTitle(deal.title || '');
    setAmount(String(Number(deal.amount)));
    setNote(deal.note || '');
    setDays(deal.delivery_days ? String(deal.delivery_days) : '');
    setProductId(deal.product_id || '');
    // The parent controls visibility of the composer.
    onOpenOffer();
  };

  const field =
    'w-full h-11 px-3.5 rounded-2xl bg-surface2 text-fg ring-1 ring-hairline/[0.05] border border-transparent focus:border-accent/40 focus:bg-surface outline-none text-[14px] transition';

  // ---------- offer composer (opened from the chat's attach menu) ----------
  if (offerOpen) {
    return (
      <div className="px-3 pt-2">
        <div className="max-w-3xl mx-auto rounded-[20px] bg-surface backdrop-blur ring-1 ring-hairline/[0.07] p-3.5 sheet-in">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="min-w-0">
              <p className="text-[15px] font-extrabold tracking-tight text-fg">New deal offer</p>
              <p className="text-[11px] text-muted font-semibold mt-0.5 flex items-center gap-1">
                <ShieldCheck size={11} className="text-accent" />
                Escrow protected · paid from MelaSeek Money
              </p>
            </div>
            <button
              onClick={onOfferClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-surface2 text-muted flex items-center justify-center active:scale-95 shrink-0"
            >
              <X size={15} />
            </button>
          </div>

          <div
            role="radiogroup"
            aria-label="Which side of this offer are you on?"
            className="mb-2 grid grid-cols-2 gap-0.5 rounded-2xl bg-surface2 p-0.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={side === 'selling'}
              onClick={() => { setSide('selling'); setProductId(''); }}
              className={`press h-9 rounded-[14px] text-[12.5px] font-semibold transition ${
                side === 'selling' ? 'bg-raised text-fg shadow-sm' : 'text-muted'
              }`}
            >
              I'm selling
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={side === 'buying'}
              onClick={() => { setSide('buying'); setProductId(''); }}
              className={`press h-9 rounded-[14px] text-[12.5px] font-semibold transition ${
                side === 'buying' ? 'bg-raised text-fg shadow-sm' : 'text-muted'
              }`}
            >
              I'm buying
            </button>
          </div>
          <p className="mb-2.5 px-1 text-[10.5px] leading-relaxed text-muted">
            {side === 'selling'
              ? `You deliver — ${peerName || 'the buyer'} pays and the money is held in escrow until they confirm.`
              : `You pay — ${peerName || 'the seller'} delivers and the money is held in escrow until you confirm.`}
          </p>

          <input
            value={title}
            onChange={(e) => setTitle(e.target.value.slice(0, 120))}
            placeholder="What are you offering?"
            className={`${field} mb-2`}
          />
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 600))}
            rows={2}
            placeholder="Describe it (optional)"
            className={`${field} mb-2 h-auto resize-none py-2.5 leading-relaxed`}
          />
          <div className="mb-2 flex gap-2">
            <div className="relative min-w-0 flex-1">
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                inputMode="decimal"
                placeholder="Price"
                className={`${field} pr-12 tabular-nums`}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted">ETB</span>
            </div>
            <div className="relative min-w-0 flex-1">
              <input
                value={days}
                onChange={(e) => setDays(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
                inputMode="numeric"
                placeholder="Delivery"
                className={`${field} pr-11 tabular-nums`}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted">days</span>
            </div>
          </div>
          {sideProducts.length > 0 && (
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className={`${field} mb-2.5 appearance-none`}
              aria-label="Link a product (optional)"
            >
              <option value="">No linked product (optional)</option>
              {sideProducts.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          )}

          {/* Verified transfer: accounts, channels, repos and domains are sold
              with an ownership check and a hand-over check before money moves. */}
          <button
            type="button"
            onClick={() => setTransferOn((on) => !on)}
            aria-pressed={transferOn}
            className={`mb-2.5 w-full h-10 rounded-2xl text-[12px] font-bold flex items-center justify-between px-3 transition ${
              transferOn ? 'bg-accent/12 text-accent ring-1 ring-accent/30' : 'bg-surface2 text-muted'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <ShieldCheck size={13} /> Verified transfer (account, channel, repo)
            </span>
            <span className={`w-8 h-4.5 h-[18px] rounded-full relative transition ${transferOn ? 'bg-solid' : 'bg-surface3'}`}>
              <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-surface transition-all ${transferOn ? 'left-[16px]' : 'left-[2px]'}`} />
            </span>
          </button>

          {transferOn && (
            <div className="mb-2.5 rounded-2xl bg-surface2/60 ring-1 ring-hairline/[0.06] p-2.5 space-y-2">
              <select
                value={assetType}
                onChange={(e) => setAssetType(e.target.value as AssetType)}
                className={`${field} appearance-none`}
                aria-label="What are you transferring?"
              >
                {ASSET_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {assetType === 'other' && (
                <input
                  value={assetLabel}
                  onChange={(e) => setAssetLabel(e.target.value.slice(0, 60))}
                  placeholder="What is it? e.g. Minecraft server"
                  className={field}
                />
              )}
              <input
                value={assetRef}
                onChange={(e) => setAssetRef(e.target.value.slice(0, 300))}
                placeholder={assetOption(assetType).hint}
                className={field}
              />
              <textarea
                value={proofNote}
                onChange={(e) => setProofNote(e.target.value.slice(0, 1000))}
                rows={2}
                placeholder="How can we see you own it? e.g. the recovery email is mine"
                className={`${field} h-auto resize-none py-2.5 leading-relaxed`}
              />
              <label className="flex items-center gap-2 h-10 px-3 rounded-2xl bg-surface text-[11.5px] font-bold text-muted cursor-pointer">
                {proofBusy ? <Loader2 size={13} className="animate-spin" /> : <Package size={13} />}
                {proofKey ? 'Proof screenshot attached' : 'Attach a proof screenshot (optional)'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={proofBusy}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadProof(f); e.target.value = ''; }}
                />
              </label>
              <p className="px-1 text-[10px] leading-relaxed text-faint">
                The seller's ownership is checked before the buyer can pay. Money is held until the hand-over is proven. Never send a password or 2FA code.
              </p>
            </div>
          )}
          <button
            onClick={submitOffer}
            disabled={busy === 'offer'}
            className="w-full h-11 rounded-2xl bg-solid text-onbrand text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 shadow-float"
          >
            {busy === 'offer' ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
            {counterOf ? 'Send counter-offer' : 'Send offer'}
          </button>
          <p className="mt-2 text-center text-[10.5px] text-faint">
            Offers expire after 48 hours. The payer's funds are held in escrow when an offer is accepted.
          </p>
        </div>
      </div>
    );
  }

  const deal = deals.find((d) => ACTIVE.includes(d.status));
  if (!deal) return null;

  const myBalance = Number(profile?.balance ?? 0);
  // Roles and buttons come from ONE function fed only by the offer row and my
  // id — never from who started the DM and never from "buyer"/"seller".
  const view = offerView(deal, me, myBalance);
  const { isPayer, isPayee, isCreator, actions } = view;
  const can = (action: string) => actions.includes(action as never);
  const disputed = deal.status === 'disputed';
  const value = Number(deal.amount);
  const step = stepIndex(deal.status);

  const primary =
    'w-full h-11 rounded-2xl text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 bg-solid text-onbrand shadow-float';
  const secondary =
    'w-full h-11 rounded-2xl text-[13.5px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 bg-surface2 text-muted';

  const pending = () => <Loader2 size={15} className="animate-spin" />;

  return (
    <div className="px-3 pt-2">
      <div
        className={`max-w-3xl mx-auto rounded-[20px] bg-surface/95 backdrop-blur ring-1 p-3.5 sheet-in ${
          disputed ? 'ring-danger/30' : 'ring-hairline/[0.07]'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-12 h-12 rounded-[16px] flex items-center justify-center shrink-0 ${
              disputed ? 'bg-danger/[var(--status-tint)] text-danger' : 'bg-accent/12 text-accent'
            }`}
          >
            {disputed ? <AlertTriangle size={20} /> : <Package size={20} />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-extrabold tracking-tight text-fg truncate">
              {deal.title || 'Custom deal'}
            </p>
            <p className={`text-[11.5px] font-bold mt-0.5 ${disputed ? 'text-danger' : 'text-accent'}`}>
              {LABEL[deal.status] ?? deal.status}
            </p>
            {deal.note && <p className="text-[11.5px] text-muted mt-0.5 line-clamp-2">{deal.note}</p>}
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] font-medium text-muted">
              {deal.delivery_days ? <span>Delivery {deal.delivery_days} day{deal.delivery_days === 1 ? '' : 's'}</span> : null}
              <span>{isCreator ? `Your offer${peerName ? ` to ${peerName}` : ''}` : `Offer from ${peerName || 'the other person'}`}</span>
            </p>
            <p className="mt-0.5 text-[11px] font-bold text-fg">
              {isPayer ? `You pay ${birr(value)}` : isPayee ? `You receive ${birr(value)}` : null}
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-[17px] font-extrabold text-fg tabular-nums leading-none">{birr(value)}</p>
            <p className="text-[9.5px] font-bold text-muted mt-1 flex items-center justify-end gap-1">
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
                      ? 'bg-danger-solid'
                      : i <= step
                        ? 'bg-solid'
                        : 'bg-surface3'
                  }`}
                />
                <p className={`mt-1 text-[9px] font-bold truncate ${i <= step && !disputed ? 'text-accent' : 'text-muted'}`}>
                  {disputed && i === step ? 'Frozen' : s}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Verified transfer state, checks and audit trail for this offer. */}
        {transfers[deal.id] && (
          <TransferPanel
            dealId={deal.id}
            transfer={transfers[deal.id]}
            me={me}
            onChanged={() => { void load(); }}
            onDispute={() => setDisputeOpen(true)}
            canDispute={isPayer && ['paid', 'delivered'].includes(deal.status)}
          />
        )}

        {error && (
          <div className="mt-3 flex items-start gap-2 p-2.5 rounded-2xl bg-danger/[var(--status-tint)] ring-1 ring-danger/[var(--status-ring)] text-danger">
            <CircleAlert size={14} className="shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-semibold leading-relaxed break-words">{error}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-3">
                {/balance|insufficient|top up|enough balance/i.test(error) && (
                  <button
                    onClick={() => nav('/wallet')}
                    className="text-[11.5px] font-bold text-accent underline underline-offset-2"
                  >
                    Add funds to your wallet
                  </button>
                )}
                <button
                  onClick={() => { setError(null); lastErrorRef.current = null; void load(); }}
                  className="text-[11.5px] font-bold text-muted underline underline-offset-2"
                >
                  Retry
                </button>
              </div>
            </div>
            <button onClick={() => setError(null)} aria-label="Dismiss" className="shrink-0 text-danger/80 p-0.5">
              <X size={13} />
            </button>
          </div>
        )}

        <div className="mt-3 space-y-2">
          {can('accept_pay') && (
            <>
              <button
                onClick={() => call('accept_deal', { p_deal_id: deal.id }, 'accept')}
                disabled={!!busy}
                className={primary}
              >
                {busy === 'accept' ? pending() : <Check size={16} strokeWidth={3} />} Accept &amp; pay {birr(value)}
              </button>
              {can('topup') && (
                <button
                  onClick={() => nav('/wallet')}
                  disabled={!!busy}
                  className={secondary}
                >
                  <Wallet size={15} /> Top up wallet
                </button>
              )}
            </>
          )}

          {can('accept') && (
            <>
              <button
                onClick={() => call('accept_deal', { p_deal_id: deal.id }, 'accept')}
                disabled={!!busy}
                className={primary}
              >
                {busy === 'accept' ? pending() : <Check size={16} strokeWidth={3} />} Accept
              </button>
              <p className="text-[10.5px] leading-relaxed text-muted text-center px-2">
                The payer's funds will be held in escrow when you accept.
              </p>
            </>
          )}

          {can('counter') && (
            <div className="flex gap-2">
              <button
                onClick={() => startCounter(deal)}
                disabled={!!busy}
                className={secondary}
              >
                <RefreshCw size={14} /> Counter
              </button>
              <button
                onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')}
                disabled={!!busy}
                className={secondary}
              >
                {busy === 'decline' ? pending() : <X size={15} strokeWidth={2.6} />} Decline
              </button>
            </div>
          )}

          {can('waiting') && (
            <>
              <p className="text-[11.5px] font-medium text-muted text-center py-1">Waiting for response</p>
              <button
                onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')}
                disabled={!!busy}
                className={secondary}
              >
                {busy === 'decline' ? pending() : <X size={16} strokeWidth={2.6} />} Cancel offer
              </button>
            </>
          )}

          {/* Deliver is the seller's (payee's) job, release is the buyer's
              (payer's). Both come from the offer's own roles, never from who
              happened to start the conversation. */}
          {deal.status === 'paid' && isPayee && (
            <button
              onClick={() => call('mark_deal_delivered', { p_deal: deal.id }, 'deliver')}
              disabled={!!busy}
              className={primary}
            >
              {busy === 'deliver' ? pending() : <ArrowRight size={16} strokeWidth={2.6} />} Mark as delivered
            </button>
          )}

          {deal.status === 'paid' && isPayee && (
            <p className="px-2 text-center text-[10.5px] leading-relaxed text-muted">
              You deliver — {peerName || 'the buyer'} releases the money from escrow once they confirm.
            </p>
          )}

          {deal.status === 'paid' && isPayer && (
            <>
              <button
                onClick={() => call('release_deal_escrow', { p_deal: deal.id }, 'release')}
                disabled={!!busy}
                className={primary}
              >
                {busy === 'release' ? pending() : <Check size={16} strokeWidth={3} />} Release funds
              </button>
              <p className="px-2 text-center text-[10.5px] leading-relaxed text-muted">
                Only you can release. {peerName || 'The seller'} receives the money; you cannot undo it.
              </p>
              <button
                onClick={() => setDisputeOpen(true)}
                disabled={!!busy}
                className={`${secondary} text-danger`}
              >
                Dispute
              </button>
            </>
          )}

          {deal.status === 'delivered' && isPayer && (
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
                className={`${secondary} text-danger`}
              >
                Dispute
              </button>
            </>
          )}

          {deal.status === 'delivered' && isPayee && (
            <p className="text-[11.5px] text-muted text-center py-1">
              Waiting for the buyer to confirm and release the funds.
            </p>
          )}

          {disputed && (
            <p className="text-[11px] text-danger/80 text-center leading-relaxed px-2">
              MelaSeek support will review and release or refund. Neither side can touch the funds meanwhile.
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
              className="w-full p-3 rounded-2xl bg-surface2 ring-1 ring-hairline/[0.05] border border-transparent focus:border-danger/40 focus:bg-surface outline-none text-[13px] resize-none"
            />
            <div className="flex gap-2">
              <button
                onClick={async () => {
                  const ok = await call('dispute_deal', { p_deal: deal.id, p_reason: reason.trim() }, 'dispute');
                  if (ok) { setDisputeOpen(false); setReason(''); }
                }}
                disabled={busy === 'dispute'}
                className={`${primary} !bg-none !bg-danger-solid !shadow-none`}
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

        <p className="mt-2 text-[10px] text-faint text-center flex items-center justify-center gap-1 font-medium">
          <ShieldCheck size={11} /> Funds are held safely until you confirm
        </p>
      </div>
    </div>
  );
}
