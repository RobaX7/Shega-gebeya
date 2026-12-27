import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Loader2, Lock, ShieldCheck, AlertTriangle, Send, Check, X, Package, ArrowRight,
  Wallet, CircleAlert, RefreshCw, ChevronDown, Link2, Plus,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';
import { offerView } from '@/lib/offerActions';
import { publicProducts } from '@/lib/productVisibility';
import TransferPanel from '@/components/TransferPanel';
import {
  ASSET_OPTIONS, assetOption, OFFER_FIELDS, runOwnershipPrecheck, loadIdentities,
  linkOauthIdentity, TELEGRAM_BOT_USERNAME, releaseVerifiedTransfer,
  loadOfferDraft, saveOfferDraft, cancelOfferDraft, refNorm,
  type AssetOption, type AssetType, type CheckResult, type IdentityLink, type TransferRow,
  type VerifyStart, type VerifyStatus,
} from '@/lib/transfer';
import TelegramVerify from '@/components/TelegramVerify';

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

  // The chosen product type drives everything: a listed type turns on the
  // verified transfer, free text or "Other" stays a plain escrow deal.
  const [assetType, setAssetType] = useState<AssetType | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const transferOn = assetType !== null && assetType !== 'other';
  const [assetRef, setAssetRef] = useState('');
  // Ownership is proven in the composer, so a listed type asks only for the
  // link, the connected platform, and the check button.
  const [botToken, setBotToken] = useState('');
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [links, setLinks] = useState<Record<string, IdentityLink>>({});
  const [triedOauth, setTriedOauth] = useState<string[]>([]);

  // The composer draft lives on the server, so opening Telegram, closing the
  // app or reloading the page never loses the fields or the code.
  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftPass, setDraftPass] = useState<string | null>(null);
  const [restoredStart, setRestoredStart] = useState<VerifyStart | null>(null);
  const [restoredStatus, setRestoredStatus] = useState<VerifyStatus['status']>(undefined);
  const openRef = useRef(onOpenOffer);
  useEffect(() => { openRef.current = onOpenOffer; });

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

  // ---------- restore a saved draft ----------
  // Runs when the chat opens and again every time the app comes back from
  // Telegram or the background. It never deletes anything.
  const loadDraft = useCallback(async () => {
    if (!user) return;
    const d = await loadOfferDraft(conversationId);
    if (!d) {
      setDraftId(null); setDraftPass(null); setRestoredStart(null); setRestoredStatus(undefined);
      return;
    }
    setDraftId(d.id);
    setSide(d.side === 'buying' ? 'buying' : 'selling');
    setAssetType(d.asset_type as AssetType);
    setAssetRef(d.asset_ref);
    setTitle(d.title ?? '');
    setAmount(d.amount != null ? String(d.amount) : '');
    setNote(d.note ?? '');
    setDays(d.delivery_days ? String(d.delivery_days) : '');
    setProductId(d.product_id ?? '');
    setCounterOf(d.counter_of ?? null);
    setDraftPass(d.verified ? `${d.asset_type}|${refNorm(d.asset_ref)}` : null);
    const bot = TELEGRAM_BOT_USERNAME;
    setRestoredStatus((d.verification as VerifyStatus['status']) ?? undefined);
    setRestoredStart(d.code ? {
      id: d.verify_code_id ?? '',
      code: d.code,
      expires_at: d.expires_at ?? '',
      chat_title: d.chat_title ?? d.asset_ref,
      bot_username: bot,
      deep_link: `https://t.me/${bot}?start=${d.code}`,
      manual_command: `/start ${d.code}`,
    } : null);
    // A live code means the person is coming back from Telegram: reopen the
    // composer with the same draft and the same code. Otherwise the saved-draft
    // bar in the chat offers Continue.
    if (d.verification === 'pending' || d.verification === 'opened') openRef.current();
  }, [conversationId, user]);

  useEffect(() => {
    void loadDraft();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadDraft();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onVisible);
    };
  }, [loadDraft]);

  // ---------- ownership check inside the composer ----------
  const offerFields = assetType ? OFFER_FIELDS[assetType] : null;
  const senderIsSeller = side === 'selling';
  // A pass belongs to one exact link: any edit asks for a new check.
  const needsCheck = !!offerFields?.autoCheck && senderIsSeller;
  // The saved draft can carry a pass that this session never ran.
  const ownershipOk = !!checkResult?.passed
    || (!!assetType && draftPass === `${assetType}|${refNorm(assetRef)}`);

  useEffect(() => { setCheckResult(null); }, [assetRef, assetType]);

  const refreshLinks = useCallback(async () => {
    setLinks(await loadIdentities(me));
  }, [me]);

  useEffect(() => {
    if (!offerOpen) return;
    void refreshLinks();
    // An OAuth account already on this login needs one server call only.
    const attached = new Set((user?.identities ?? []).map((i) => i.provider));
    let alive = true;
    (async () => {
      for (const provider of ['discord', 'github'] as const) {
        if (!attached.has(provider) || triedOauth.includes(provider)) continue;
        setTriedOauth((old) => [...old, provider]);
        await linkOauthIdentity(provider);
        if (!alive) return;
      }
      if (alive) await refreshLinks();
    })();
    return () => { alive = false; };
  }, [offerOpen, refreshLinks, triedOauth, user?.identities]);

  const checkOwnership = async () => {
    if (!assetType || !offerFields) return;
    setChecking(true);
    setCheckResult(null);
    const res = await runOwnershipPrecheck(
      assetType,
      assetRef.trim(),
      offerFields.botToken ? botToken.trim() : undefined,
    );
    setChecking(false);
    if (res?.error) { setCheckResult({ error: res.error }); return; }
    setCheckResult(res);
  };

  // Save the whole composer before the code is made. Requirement: the offer
  // must survive opening Telegram, killing the app or losing the network.
  const ensureDraft = useCallback(async (): Promise<string | null> => {
    if (draftId) return draftId;
    if (!assetType) return null;
    const res = await saveOfferDraft({
      conversationId, side, assetType, assetRef, title, amount, note,
      deliveryDays: days, productId, counterOf,
    });
    if ('error' in res) { push(res.error, 'error'); return null; }
    setDraftId(res.id);
    return res.id;
  }, [draftId, assetType, conversationId, side, assetRef, title, amount, note, days, productId, counterOf, push]);

  const connectOauth = async (provider: 'discord' | 'github') => {
    const auth = supabase.auth as unknown as {
      linkIdentity?: (args: { provider: string; options?: { redirectTo?: string } }) => Promise<{ error?: { message: string } | null }>;
    };
    if (!auth.linkIdentity) { push('Linking is not available on this build', 'error'); return; }
    const { error } = await auth.linkIdentity({ provider, options: { redirectTo: window.location.href } });
    if (error) push(error.message, 'error');
  };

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
    setAssetType(null); setPickerOpen(false);
    setAssetRef(''); setBotToken(''); setCheckResult(null);
    setDraftId(null); setDraftPass(null); setRestoredStart(null); setRestoredStatus(undefined);
  };

  // My own Cancel is the only thing that removes a draft (besides sending).
  const discardDraft = async () => {
    if (draftId) {
      const res = await cancelOfferDraft(draftId);
      if (res.error) { push(res.error, 'error'); return; }
    }
    resetForm();
  };

  // Once a draft exists, edits to the fields are saved too, so a later kill of
  // the app restores the newest values. A closed composer never deletes it.
  useEffect(() => {
    if (!offerOpen || !draftId || !assetType) return;
    const t = window.setTimeout(() => {
      void saveOfferDraft({
        conversationId, side, assetType, assetRef, title, amount, note,
        deliveryDays: days, productId, counterOf,
      });
    }, 900);
    return () => window.clearTimeout(t);
  }, [offerOpen, draftId, conversationId, side, assetType, assetRef, title, amount, note, days, productId, counterOf]);

  // Picking a listed type is the only way to turn the verified transfer on.
  // "Other (not verified)" turns it off again; typing alone never enables it.
  const pickAsset = (option: AssetOption) => {
    setAssetType(option.value);
    setPickerOpen(false);
    if (!title.trim() && option.value !== 'other') setTitle(option.label);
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

    if (transferOn && assetType) {
      if (assetRef.trim().length < 2) {
        push('Add the link or username of the account', 'error');
        return;
      }
      if (needsCheck && !ownershipOk) {
        push('Run the ownership check first', 'error');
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
        p_asset_label: null,
        p_asset_ref: assetRef.trim(),
        p_proof_note: null,
        p_proof_url: null,
      }, 'offer');
      if (ok) {
        // The trigger already removed the matching draft; this covers any
        // draft that did not match exactly, so no stale draft is left behind.
        if (draftId) void cancelOfferDraft(draftId);
        resetForm();
      }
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

          {/* Free typing stays. The arrow opens the verified product types. */}
          <div className="relative mb-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, 120))}
              placeholder="What are you offering?"
              role="combobox"
              aria-expanded={pickerOpen}
              aria-controls="offer-asset-list"
              aria-autocomplete="list"
              className={`${field} pr-11`}
            />
            <button
              type="button"
              onClick={() => setPickerOpen((o) => !o)}
              aria-label="Choose a product type"
              aria-expanded={pickerOpen}
              aria-controls="offer-asset-list"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-xl text-muted flex items-center justify-center active:scale-95"
            >
              <ChevronDown size={16} className={`transition ${pickerOpen ? 'rotate-180' : ''}`} />
            </button>
            {pickerOpen && (
              <div
                id="offer-asset-list"
                role="listbox"
                aria-label="Verified product types"
                className="absolute left-0 right-0 top-full mt-1 z-30 max-h-64 overflow-y-auto rounded-2xl bg-surface ring-1 ring-hairline/[0.08] shadow-float p-1 sheet-in"
              >
                {ASSET_OPTIONS.map((o) => {
                  const selected = o.value === 'other' ? assetType === 'other' : assetType === o.value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => pickAsset(o)}
                      className={`w-full min-h-9 px-2.5 py-1.5 rounded-xl text-left text-[12.5px] font-semibold flex items-center gap-2 transition ${
                        selected ? 'text-accent bg-accent/10' : 'text-fg hover:bg-surface2'
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{o.label}</span>
                      {o.risk === 'high' && o.value !== 'other' && (
                        <span className="shrink-0 text-[8.5px] font-extrabold uppercase tracking-wide text-danger bg-danger/[var(--status-tint)] px-1.5 py-0.5 rounded-md">
                          High risk
                        </span>
                      )}
                      {selected && <Check size={13} className="shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <p className={`mb-2 px-1 text-[10.5px] font-bold flex items-center gap-1 ${transferOn ? 'text-accent' : 'text-muted'}`}>
            <ShieldCheck size={11} />
            {transferOn
              ? `Verified transfer · ${assetOption(assetType).label}`
              : 'Not verified · normal escrow, no ownership check'}
          </p>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 600))}
            rows={2}
            placeholder="Describe it (optional)"
            className={`${field} mb-2 h-auto resize-none py-2.5 leading-relaxed`}
          />
          {transferOn && (
            <p className="mb-2 px-1 text-[10.5px] font-bold text-muted flex items-center gap-1">
              <ShieldCheck size={11} /> Transfer within 24 hours after payment. If the deadline is missed, MelaSeek freezes the deal for review.
            </p>
          )}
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

          {/* Only the fields this type's check uses. The pass comes from the
              server, never from this screen. */}
          {transferOn && assetType && offerFields && (
            <div className="mb-2.5 rounded-2xl bg-surface2/60 ring-1 ring-hairline/[0.06] p-2.5 space-y-2">
              {assetOption(assetType).risk === 'high' && (
                <p className="px-1 text-[10px] font-bold text-danger flex items-center gap-1">
                  <AlertTriangle size={11} /> High risk · MelaSeek support reviews this by hand
                </p>
              )}
              <p className="px-1 text-[10px] leading-relaxed text-muted">{offerFields.refHelp}</p>
              <input
                value={assetRef}
                onChange={(e) => setAssetRef(e.target.value.slice(0, 300))}
                placeholder={offerFields.refLabel}
                aria-label={offerFields.refLabel}
                className={field}
              />

              {needsCheck && offerFields.identity === 'telegram' && (
                <TelegramVerify
                  role="seller"
                  assetType={assetType ?? undefined}
                  assetRef={assetRef.trim()}
                  draftId={draftId}
                  ensureDraft={ensureDraft}
                  initial={restoredStart}
                  initialStatus={restoredStatus}
                  onDraftId={setDraftId}
                  compact
                  onVerified={() => { void checkOwnership(); }}
                  hint="MelaSeek gives you a code. The bot checks that you are the channel creator."
                />
              )}

              {needsCheck && links[offerFields.identity ?? ''] && (
                <p className="px-1 text-[10.5px] font-bold text-accent flex items-center gap-1">
                  <Check size={11} /> {offerFields.identity === 'telegram' ? 'Telegram' : offerFields.identity === 'discord' ? 'Discord' : 'GitHub'} connected
                  {links[offerFields.identity ?? ''].display_name
                    ? ` · ${offerFields.identity === 'telegram' ? '@' : ''}${links[offerFields.identity ?? ''].display_name}`
                    : ''}
                </p>
              )}

              {needsCheck && (offerFields.identity === 'discord' || offerFields.identity === 'github') && !links[offerFields.identity] && (
                <button
                  type="button"
                  onClick={() => connectOauth(offerFields.identity as 'discord' | 'github')}
                  className="w-full h-10 rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center justify-center gap-1.5 active:scale-[0.99]"
                >
                  <Link2 size={13} /> Connect {offerFields.identity === 'discord' ? 'Discord' : 'GitHub'}
                </button>
              )}

              {(assetType === 'telegram_channel' || assetType === 'telegram_group') && (
                <a
                  href={`https://t.me/${TELEGRAM_BOT_USERNAME || 'MelaSeek_verify_bot'}?startgroup=true`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full h-10 rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center justify-center gap-1.5"
                >
                  <Plus size={13} /> Add @{TELEGRAM_BOT_USERNAME || 'MelaSeek_verify_bot'} as admin
                </a>
              )}

              {needsCheck && offerFields.botToken && (
                <>
                  <input
                    value={botToken}
                    onChange={(e) => { setBotToken(e.target.value.trim()); setCheckResult(null); }}
                    placeholder="Bot token from BotFather"
                    autoComplete="off"
                    className={field}
                  />
                  <p className="px-1 text-[10px] leading-relaxed text-faint">
                    Send the token only. Never send a password or 2FA code.
                  </p>
                </>
              )}

              {needsCheck && (
                <button
                  type="button"
                  onClick={checkOwnership}
                  disabled={checking || assetRef.trim().length < 2 || (!!offerFields.botToken && botToken.length < 20)}
                  className="w-full h-10 rounded-xl bg-solid text-onbrand text-[12.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.99]"
                >
                  {checking ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={13} />}
                  {checking ? 'Checking…' : 'Check ownership'}
                </button>
              )}

              {ownershipOk && (
                <p className="px-1 text-[11px] font-bold text-accent flex items-start gap-1">
                  <Check size={12} className="mt-0.5 shrink-0" /> Ownership confirmed
                  {checkResult?.reason ? <span className="font-medium text-muted"> · {checkResult.reason}</span> : null}
                </p>
              )}
              {!checkResult?.passed && (checkResult?.error || checkResult?.reason) && (
                <p className="px-1 text-[10.5px] leading-relaxed text-muted break-words flex items-start gap-1">
                  <CircleAlert size={11} className="mt-0.5 shrink-0" /> {checkResult.error || checkResult.reason}
                </p>
              )}

              {offerFields.autoCheck && !senderIsSeller && (
                <p className="px-1 text-[10px] leading-relaxed text-muted">
                  The seller proves ownership before you can pay. You are not charged yet.
                </p>
              )}
              {!offerFields.autoCheck && (
                <p className="px-1 text-[10px] leading-relaxed text-muted">
                  MelaSeek support confirms ownership and the hand-over by hand. Money stays in escrow until then.
                </p>
              )}
            </div>
          )}
          {/* Price comes after the ownership check: one step at a time. */}
          <div className="mb-2 relative">
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
              inputMode="decimal"
              placeholder={transferOn ? 'Price after the check' : 'Price'}
              className={`${field} pr-12 tabular-nums`}
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted">ETB</span>
          </div>
          <button
            onClick={submitOffer}
            disabled={busy === 'offer' || (needsCheck && !ownershipOk)}
            className="w-full h-11 rounded-2xl bg-solid text-onbrand text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 shadow-float"
          >
            {busy === 'offer' ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
            {counterOf ? 'Send counter-offer' : 'Send offer'}
          </button>
          <p className="mt-2 text-center text-[10.5px] text-faint">
            Offers expire after 48 hours. The payer's funds are held in escrow when an offer is accepted.
          </p>
          {draftId && (
            <button
              type="button"
              onClick={() => void discardDraft()}
              className="mt-1 w-full text-center text-[10.5px] font-bold text-muted"
            >
              Cancel draft
            </button>
          )}
        </div>
      </div>
    );
  }

  // A saved draft that is not open right now gets one small bar. Nothing here
  // deletes it: Continue reopens the composer, Discard is the person's Cancel.
  const draftBar = draftId ? (
    <div className="px-3 pt-2">
      <div className="max-w-3xl mx-auto rounded-2xl bg-surface ring-1 ring-hairline/[0.07] p-2.5 flex items-center gap-2">
        <p className="min-w-0 flex-1 text-[11.5px] text-muted">
          <span className="font-bold text-fg">Offer draft saved</span>
          {assetType ? ` · ${assetOption(assetType).label}` : ''}
        </p>
        <button
          type="button"
          onClick={onOpenOffer}
          className="text-[11px] font-bold text-accent shrink-0"
        >
          Continue
        </button>
        <button
          type="button"
          onClick={() => void discardDraft()}
          className="text-[11px] font-bold text-muted shrink-0"
        >
          Discard
        </button>
      </div>
    </div>
  ) : null;

  // A finished deal keeps its card. The chat must never lose its history.
  const deal = deals.find((d) => ACTIVE.includes(d.status)) ?? deals[0];
  if (!deal) return draftBar;
  const closed = !ACTIVE.includes(deal.status);

  const myBalance = Number(profile?.balance ?? 0);
  // Roles and buttons come from ONE function fed only by the offer row and my
  // id — never from who started the DM and never from "buyer"/"seller".
  const view = offerView(deal, me, myBalance);
  const { isPayer, isPayee, isCreator, actions } = view;
  const can = (action: string) => actions.includes(action as never);
  const disputed = deal.status === 'disputed';
  const value = Number(deal.amount);
  const step = stepIndex(deal.status);
  const transfer = transfers[deal.id];
  // A Telegram transfer must lock the buyer's numeric id before any money
  // moves. The server enforces this too; here it stops a dead-end tap.
  const needsBuyerVerify = !!transfer
    && (transfer.method === 'telegram_channel' || transfer.method === 'telegram_group')
    && !transfer.buyer_locked_at;

  const primary =
    'w-full h-11 rounded-2xl text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 bg-solid text-onbrand shadow-float';
  const secondary =
    'w-full h-11 rounded-2xl text-[13.5px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 bg-surface2 text-muted';

  const pending = () => <Loader2 size={15} className="animate-spin" />;

  return (
    <>
    {draftBar}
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
              <span className={`inline-flex items-center gap-1 font-bold ${transfers[deal.id] ? 'text-accent' : 'text-muted'}`}>
                <ShieldCheck size={9} /> {transfers[deal.id]
                  ? `Verified transfer · ${transfers[deal.id].asset_type === 'other' ? (transfers[deal.id].asset_label || 'Custom asset') : assetOption(transfers[deal.id].asset_type).label}`
                  : 'Not verified'}
              </span>
              {transfers[deal.id]
                ? <span>Transfer within 24 hours after payment</span>
                : deal.delivery_days ? <span>Delivery {deal.delivery_days} day{deal.delivery_days === 1 ? '' : 's'}</span> : null}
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

        {/* The finished deal keeps every fact: ids, both accounts, times. */}
        {closed && (
          <div className="mt-2.5 rounded-xl bg-surface p-2.5 ring-1 ring-hairline/[0.06] space-y-0.5">
            <p className="text-[10px] text-muted break-words">
              Deal ID <span className="font-mono text-fg">{deal.id}</span>
            </p>
            <p className="text-[10px] text-muted break-words">
              Channel <span className="font-semibold text-fg">{transfer?.asset_chat_title || transfer?.asset_ref || deal.title || '—'}</span>
              {transfer?.asset_ref && transfer.asset_chat_title ? ` · ${transfer.asset_ref}` : ''}
            </p>
            <p className="text-[10px] text-muted">Price <span className="font-semibold text-fg">{birr(value)}</span></p>
            <p className="text-[10px] text-muted break-words">
              Buyer <span className="font-semibold text-fg">{deal.buyer_id === me ? 'You' : deal.buyer_id.slice(0, 8)}</span>
              {transfer?.buyer_telegram_id ? ` · Telegram id ${transfer.buyer_telegram_id}` : ''}
              {transfer?.buyer_tg_username ? ` · @${transfer.buyer_tg_username}` : ''}
            </p>
            <p className="text-[10px] text-muted break-words">
              Seller <span className="font-semibold text-fg">{deal.seller_id === me ? 'You' : deal.seller_id.slice(0, 8)}</span>
              {transfer?.seller_telegram_id ? ` · Telegram id ${transfer.seller_telegram_id}` : ''}
            </p>
            <p className="text-[10px] text-muted">
              Status <span className="font-semibold text-fg">{LABEL[deal.status] ?? deal.status}</span>
            </p>
            <p className="text-[10px] text-muted">
              Offer sent <span className="text-fg">{new Date(deal.created_at).toLocaleString()}</span>
            </p>
            {transfer?.ownership_verified_at && (
              <p className="text-[10px] text-muted">
                Ownership verified <span className="text-fg">{new Date(transfer.ownership_verified_at).toLocaleString()}</span>
              </p>
            )}
            {transfer?.transfer_verified_at && (
              <p className="text-[10px] text-muted">
                Transfer verified <span className="text-fg">{new Date(transfer.transfer_verified_at).toLocaleString()}</span>
              </p>
            )}
            {transfer?.review_started_at && (
              <p className="text-[10px] text-muted">
                Review started <span className="text-fg">{new Date(transfer.review_started_at).toLocaleString()}</span>
              </p>
            )}
          </div>
        )}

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
            dealStatus={deal.status}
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
              {needsBuyerVerify && (
                <p className="text-[10.5px] leading-relaxed text-accent font-semibold text-center px-2">
                  Verify with Telegram first. The seller will transfer the account to that exact Telegram id.
                </p>
              )}
              <button
                onClick={() => call('accept_deal', { p_deal_id: deal.id }, 'accept')}
                disabled={!!busy || needsBuyerVerify}
                className={primary}
              >
                {busy === 'accept' ? pending() : <Check size={16} strokeWidth={3} />}
                {needsBuyerVerify ? 'Verify with Telegram first' : `Accept & pay ${birr(value)}`}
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
          {deal.status === 'paid' && isPayee && !transfers[deal.id] && (
            <button
              onClick={() => call('mark_deal_delivered', { p_deal: deal.id }, 'deliver')}
              disabled={!!busy}
              className={primary}
            >
              {busy === 'deliver' ? pending() : <ArrowRight size={16} strokeWidth={2.6} />} Mark as delivered
            </button>
          )}
          {deal.status === 'paid' && isPayee && transfers[deal.id] && (
            <p className="text-[11.5px] text-muted text-center leading-relaxed px-2 py-1">
              Hand the account over and remove your own access. The buyer runs the transfer check, and the money
              releases only after MelaSeek looks at the account again.
            </p>
          )}

          {deal.status === 'paid' && isPayee && (
            <p className="px-2 text-center text-[10.5px] leading-relaxed text-muted">
              You deliver — {peerName || 'the buyer'} releases the money from escrow once they confirm.
            </p>
          )}

          {deal.status === 'paid' && isPayer && !transfers[deal.id] && (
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

          {deal.status === 'delivered' && isPayer && !transfers[deal.id] && (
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

          {transfers[deal.id] && isPayer && deal.status !== 'disputed' &&
            ['review_window', 'release_due'].includes(transfers[deal.id].status) && (
            <button
              onClick={async () => {
                setBusy('verify-release');
                const res = await releaseVerifiedTransfer(deal.id);
                setBusy(null);
                if (res?.error) { setError(res.error); push(res.error, 'error'); return; }
                push(res?.message ?? 'Funds released', 'success');
                await load();
              }}
              disabled={!!busy}
              className={primary}
            >
              {busy === 'verify-release' ? pending() : <ShieldCheck size={16} strokeWidth={2.6} />}
              Check and release
            </button>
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
    </>
  );
}
