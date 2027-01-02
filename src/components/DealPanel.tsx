import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Loader2, Lock, ShieldCheck, AlertTriangle, Send, Check, X, Package, ArrowRight,
  Wallet, CircleAlert, RefreshCw, ChevronDown, Link2, Plus, History, ExternalLink,
  BarChart3, Users, Coins,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';
import { offerView } from '@/lib/offerActions';
import { chatOffers, createOffer, type P2pChatOffer } from '@/lib/usdt';
import { publicProducts } from '@/lib/productVisibility';
import DealCard from '@/components/DealCard';
import UsdtChatCard from '@/components/UsdtChatCard';
import DealDetailsSheet from '@/components/DealDetailsSheet';
import { dealStep } from '@/lib/dealStep';
import { cachedDeals, cachedUi, saveDeals, saveUi, type LocalComposer } from '@/lib/chatCache';
import {
  ASSET_OPTIONS, assetOption, OFFER_FIELDS, runOwnershipPrecheck, loadIdentities,
  linkOauthIdentity, TELEGRAM_BOT_USERNAME, releaseVerifiedTransfer, loadChatInfo,
  runTransferCheck, domainChallenge, type ChatInfo,
  loadOfferDraft, saveOfferDraft, cancelOfferDraft, refNorm, loadChannelStats,
  startDealCheckout,
  type AssetOption, type AssetType, type CheckResult, type IdentityLink, type TransferRow,
  type VerifyStart, type VerifyStatus, type ChannelStats,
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
  pending: 'New offer',
  paid: 'In escrow',
  delivered: 'In review',
  released: 'Deal complete ✓',
  refunded: 'Refunded to buyer',
  disputed: 'In dispute — money frozen',
  declined: 'Declined',
  expired: 'Expired',
  superseded: 'Superseded by a counter-offer',
  cancelled: 'Offer withdrawn',
};

const STEPS = ['Offer', 'Paid', 'Delivered', 'Released'];

interface AuditRow {
  id: number;
  action: string;
  detail: { reason?: string; note?: string } | null;
  created_at: string;
}

/** Plain language for the money path; technical RPC text never reaches the card. */
const plainDealError = (message: string) => {
  if (/failed to fetch|network|load failed|timeout|offline/i.test(message)) {
    return 'No connection. Check your network and try again.';
  }
  if (/edge function returned a non-2xx status code/i.test(message)) {
    return 'Something went wrong. Try again.';
  }
  if (/sql|exception|violat|constraint|function.*does not exist|undefined column/i.test(message)) {
    return 'Something went wrong. Try again.';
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
  if (message.length > 140) {
    return 'Something went wrong. Try again.';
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
  /** Reports the deals loaded for this conversation, so the chat can place each
   *  card at its own date in the timeline. */
  onDeals?: (deals: DealRow[]) => void;
  /** Slots in the chat timeline, keyed by deal id, to portal each card into. */
  slots?: Record<string, HTMLElement | null> | null;
}

export default function DealPanel({
  conversationId, me, buyerId, sellerId, peerName, offerOpen, onOfferClose, onOpenOffer,
  onDeals, slots,
}: Props) {
  const { push } = useToast();
  const { profile, refreshProfile, user } = useAuth();
  const nav = useNavigate();
  /*
   * The deal cards (and the composer) paint from the device cache first, so a
   * return to the chat shows the same cards immediately and the server answers
   * in the background. Money actions still read the fresh row.
   */
  const cached = cachedDeals<{ deals: DealRow[]; transfers: Record<string, TransferRow> }>(me, conversationId);
  const localComposer = cachedUi<{ composer?: LocalComposer | null }>(me, conversationId)?.composer ?? null;
  const [deals, setDeals] = useState<DealRow[]>(() => cached?.deals ?? []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastErrorRef = useRef<string | null>(null);
  const reloadTimer = useRef<number | null>(null);

  const [title, setTitle] = useState(() => localComposer?.title ?? '');
  const [amount, setAmount] = useState(() => localComposer?.amount ?? '');
  const [note, setNote] = useState(() => localComposer?.note ?? '');
  const [days, setDays] = useState(() => localComposer?.days ?? '');
  const [productId, setProductId] = useState(() => localComposer?.productId ?? '');
  const [counterOf, setCounterOf] = useState<string | null>(() => localComposer?.counterOf ?? null);
  const [side, setSide] = useState<'selling' | 'buying'>(
    () => localComposer?.side ?? (me === sellerId ? 'selling' : 'buying')
  );
  const [products, setProducts] = useState<Array<{ id: string; name: string; seller_id: string }>>([]);
  const [transfers, setTransfers] = useState<Record<string, TransferRow>>(() => cached?.transfers ?? {});
  // Channel name and link for the current step, plus the folded details.
  const [chats, setChats] = useState<Record<string, ChatInfo>>({});
  const [botTokenCheck, setBotTokenCheck] = useState('');
  const [checkNote, setCheckNote] = useState<string | null>(null);
  const [needToken, setNeedToken] = useState(false);
  // Goes up when the big card button asks for a Telegram code.
  const [beginTick, setBeginTick] = useState(0);
  const [log, setLog] = useState<AuditRow[] | null>(null);
  const [logBusy, setLogBusy] = useState(false);

  // USDT offers made in this chat. They are peer to peer: no escrow.
  const [usdtOffers, setUsdtOffers] = useState<P2pChatOffer[]>([]);
  const [uAmount, setUAmount] = useState('');
  const [uRate, setURate] = useState('160');
  const [uNote, setUNote] = useState('');
  const [uBusy, setUBusy] = useState(false);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailAudit, setDetailAudit] = useState<AuditRow[] | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);

  // The composer has two steps: the deal, then the proof. Only the current
  // action is active, and the step survives leaving the screen.
  const [stepNo, setStepNo] = useState<1 | 2>(() => (localComposer?.stepNo === 2 ? 2 : 1));
  const [botAdded, setBotAdded] = useState<boolean | null>(null);
  // Whether the MelaSeek bot is already an admin of the channel for the deal
  // the seller is currently accepting. Detected, never asserted by the user.
  const [dealBotAdded, setDealBotAdded] = useState<boolean | null>(null);
  // Brief "Offer accepted" confirmation shown right after tapping Accept, before
  // the card settles on Screen 2. Only happens on tap, never on reload.
  const [acceptFlashId, setAcceptFlashId] = useState<string | null>(null);
  const [checkingBot, setCheckingBot] = useState(false);
  const [stepError, setStepError] = useState<{ text: string; retry: () => void } | null>(null);

  // The chosen product type drives everything: a listed type turns on the
  // verified transfer, free text or "Other" stays a plain escrow deal.
  const [assetType, setAssetType] = useState<AssetType | null>(
    () => (localComposer?.assetType as AssetType | null) ?? null
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const transferOn = assetType !== null && assetType !== 'other' && assetType !== 'usdt';
  const usdtOn = assetType === 'usdt';
  const [assetRef, setAssetRef] = useState(() => localComposer?.assetRef ?? '');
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

  // Payment confirmation: the buyer reads the facts and the rule, then decides.
  const [payConfirm, setPayConfirm] = useState(false);
  const [payMethod, setPayMethod] = useState<'wallet' | 'telebirr'>('wallet');
  const [termsOk, setTermsOk] = useState(false);
  const [payBusy, setPayBusy] = useState(false);

  // Channel statistics the buyer opens before paying.
  const [statsOpen, setStatsOpen] = useState(false);
  const [stats, setStats] = useState<ChannelStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [chartTap, setChartTap] = useState<number | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);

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
      .sort((a, b) => ts(a) - ts(b));

    setDeals(rows);
    onDeals?.(rows);

    if (rows.length > 0) {
      const { data: transferRows } = await supabase
        .from('transfer_offers')
        .select('*')
        .in('deal_id', rows.map((r) => r.id));
      // A failed transfer read keeps the cached transfers instead of blanking
      // the card.
      if (transferRows) {
        const map: Record<string, TransferRow> = {};
        for (const row of transferRows as TransferRow[]) map[row.deal_id] = row;
        setTransfers(map);
        saveDeals(me, conversationId, { deals: rows, transfers: map });
      } else {
        saveDeals(me, conversationId, { deals: rows });
      }
    } else {
      setTransfers({});
      saveDeals(me, conversationId, { deals: rows, transfers: {} });
    }
  }, [conversationId, buyerId, sellerId, me]);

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
    /*
     * Every change that decides what this card shows, live: the offer row itself
     * (sent, accepted, declined, paid, released) and the verified transfer that
     * moves with it. The events come from the RLS-filtered publication, so both
     * people see the same card at the same moment.
     */
    const channel = supabase
      .channel(`deals-${conversationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'deals', filter: `conversation_id=eq.${conversationId}` },
        scheduleLoad
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'transfer_offers' },
        scheduleLoad
      )
      .subscribe((status) => {
        // After a reconnect the missed events are replayed by one reload.
        if (status === 'SUBSCRIBED') scheduleLoad();
      });
    // A return from the background also re-reads, so a missed event self-heals.
    const onVisible = () => {
      if (document.visibilityState === 'visible') scheduleLoad();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      supabase.removeChannel(channel);
      if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
    };
  }, [conversationId, load, sellerId, scheduleLoad]);

  // The channel name and open link for the step. The photo is a server proxy,
  // so the bot token never reaches the browser.
  const activeDeal = deals.find((d) => ACTIVE.includes(d.status)) ?? deals[0];

  const activeTransfer = activeDeal ? transfers[activeDeal.id] : undefined;
  const activeChatDeal = activeDeal?.id ?? null;
  const activeChatStatus = activeDeal?.status ?? null;
  const activeTransferStatus = activeTransfer?.status ?? null;
  const activeIsTelegram = !!activeTransfer
    && (activeTransfer.method === 'telegram_channel' || activeTransfer.method === 'telegram_group');
  useEffect(() => {
    if (!activeChatDeal || !activeIsTelegram) return;
    let alive = true;
    const read = () => {
      void loadChatInfo(activeChatDeal).then((info) => {
        if (alive) setChats((old) => ({ ...old, [activeChatDeal]: info }));
      });
    };
    read();
    const waiting = ['paid', 'delivered'].includes(activeChatStatus ?? '')
      && ['transfer_pending', 'ownership_verified'].includes(activeTransferStatus ?? '');
    const timer = waiting ? window.setInterval(read, 10000) : null;
    return () => { alive = false; if (timer) window.clearInterval(timer); };
  }, [activeChatDeal, activeChatStatus, activeTransferStatus, activeIsTelegram]);

  // Detect whether the MelaSeek bot is an admin of the channel for the deal
  // the seller is accepting. This is what turns "Add bot as admin" into a tick:
  // it runs when the card opens and again every time the app comes back from
  // Telegram, so the step advances by itself.
  useEffect(() => {
    if (!activeDeal || activeDeal.seller_id !== me || activeDeal.status !== 'pending'
        || !activeIsTelegram || !!activeTransfer?.ownership_verified_at) {
      setDealBotAdded(null);
      return;
    }
    if (!activeTransfer) return;
    let alive = true;
    const run = async () => {
      const res = await runOwnershipPrecheck(activeTransfer.asset_type, activeTransfer.asset_ref);
      if (alive) setDealBotAdded(res?.bot_admin ?? null);
    };
    void run();
    // Poll while waiting, so the step advances by itself even if no focus or
    // visibility event arrives (for example in the phone app after returning
    // from Telegram).
    const timer = window.setInterval(() => { if (alive) void run(); }, 5000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onVisible);
    document.addEventListener('resume', onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onVisible);
      document.removeEventListener('resume', onVisible);
    };
  }, [activeDeal?.id, activeDeal?.seller_id, me, activeDeal?.status, activeIsTelegram, activeTransfer?.asset_ref, activeTransfer?.asset_type, activeTransfer?.ownership_verified_at]);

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
    // A saved step 2 comes back as step 2, with its ticks re-read below.
    if (d.verified || d.verification) setStepNo(2);
    // A live code means the person is coming back from Telegram: reopen the
    // composer with the same draft and the same code. Otherwise the saved-draft
    // bar in the chat offers Continue.
    if (d.verification === 'pending' || d.verification === 'opened') openRef.current();
  }, [conversationId, user]);

  /*
   * The composer as the person left it: step, side, type, link, price, note.
   * Written on every edit and read on mount, so switching to Telegram, or the
   * app being killed, never empties an open offer form.
   */
  useEffect(() => {
    if (!offerOpen) return;
    const t = window.setTimeout(() => {
      saveUi(me, conversationId, {
        composer: {
          stepNo, side, assetType, assetRef, title, amount, note, days, productId, counterOf,
        },
      });
    }, 350);
    return () => window.clearTimeout(t);
  }, [
    offerOpen, me, conversationId, stepNo, side, assetType, assetRef,
    title, amount, note, days, productId, counterOf,
  ]);

  // The timeline gets its cards from the cache before the server answers.
  const onDealsRef = useRef(onDeals);
  useEffect(() => { onDealsRef.current = onDeals; });
  useEffect(() => {
    if (cached?.deals?.length) onDealsRef.current?.(cached.deals);
    // Mount only: the live load below replaces this list in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  // Telegram ownership ticks only from a used bot code for this offer. An old
  // pass, or a bot-admin check, never ticks it.
  const telegramCodeProof = assetType === 'telegram_channel' || assetType === 'telegram_group';
  const ownershipOk = (!!checkResult?.passed && !telegramCodeProof)
    || (!!assetType && draftPass === `${assetType}|${refNorm(assetRef)}`);

  useEffect(() => { setCheckResult(null); }, [assetRef, assetType]);

  const refreshLinks = useCallback(async () => {
    setLinks(await loadIdentities(me));
  }, [me]);

  // A Discord, GitHub or Google transfer needs that identity before the check
  // can run, so the card reads it as soon as a transfer exists. This hook must
  // stay above every early return: React compares the hook count per render,
  // and a skipped hook (the one that used to sit below the composer) crashed
  // the whole screen to white when the composer opened.
  const activeMethod = activeTransfer?.method ?? null;
  useEffect(() => {
    if (!activeMethod || activeMethod === 'telegram_channel' || activeMethod === 'telegram_group') return;
    void refreshLinks();
  }, [activeMethod, refreshLinks]);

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

  // Step 2 reads both ticks from the server: the bot is an admin, and the
  // sender owns the chat. It runs when the step opens and again every time the
  // app comes back, so a check done in Telegram shows up by itself.
  const refreshChecks = useCallback(async () => {
    if (!assetType || assetRef.trim().length < 2) return;
    setChecking(true);
    const res = await runOwnershipPrecheck(
      assetType,
      assetRef.trim(),
      OFFER_FIELDS[assetType]?.botToken ? botToken.trim() : undefined,
    );
    setChecking(false);
    if (res?.error) {
      setStepError({ text: res.error, retry: () => { void refreshChecks(); } });
      return;
    }
    setBotAdded(res?.bot_admin ?? null);
    if (assetType === 'telegram_channel' || assetType === 'telegram_group') {
      // The bot tick may come from this check. Ownership comes only from a
      // used code, never from an old pass.
      setCheckResult(res?.manual ? res : null);
      setStepError(null);
    } else if (res?.passed || res?.manual) {
      setCheckResult(res);
      setStepError(null);
    } else {
      setCheckResult(null);
    }
  }, [assetType, assetRef, botToken]);

  useEffect(() => {
    if (!offerOpen || stepNo !== 2) return;
    void refreshChecks();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshChecks();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [offerOpen, stepNo, refreshChecks]);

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
    let data: any = null;
    let rpcError: any = null;
    try {
      const res = await supabase.rpc(fn, args);
      data = res.data;
      rpcError = res.error;
    } catch (e) {
      rpcError = e instanceof Error ? e : new Error(String(e));
    }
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
    setStepNo(1); setBotAdded(null); setStepError(null);
    // My own Cancel also clears the device copy of the form.
    saveUi(me, conversationId, { composer: null });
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
    if (!transferOn) {
      if (!title.trim() || title.trim().length < 2) {
        push('Give the offer a short title', 'error');
        return;
      }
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
      if (side === 'buying') {
        // The buyer just names the account and the price. The seller proves
        // ownership after accepting. No bot or check step for the buyer.
      }
      if (transferOn && (assetType === 'telegram_channel' || assetType === 'telegram_group')) {
        const trimmed = assetRef.trim();
        const isLink = /t\.me\//i.test(trimmed);
        const isHandle = /^@[A-Za-z0-9_]{3,}$/.test(trimmed);
        if (!isLink && !isHandle) {
          push('Enter a valid t.me link or @username', 'error');
          return;
        }
      }
      if (needsCheck && !ownershipOk) {
        push(telegramCodeProof
          ? 'Verify ownership with a new Telegram code first'
          : 'Run the ownership check first', 'error');
        return;
      }
      const ok = await call('create_transfer_offer', {
        p_conversation: conversationId,
        p_title: (title.trim() || (assetType ? assetOption(assetType).label : 'Transfer')).trim(),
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

  // ---------- USDT offers in this chat ----------
  const loadUsdt = useCallback(async () => {
    try {
      setUsdtOffers(await chatOffers(conversationId));
    } catch {
      setUsdtOffers([]);
    }
  }, [conversationId]);

  useEffect(() => { void loadUsdt(); }, [loadUsdt]);

  // An open USDT offer moves when the other side acts. Look again often.
  useEffect(() => {
    const active = usdtOffers.some(
      (o) => !['verified', 'cancelled', 'expired'].includes(o.status),
    );
    if (!active) return;
    const id = window.setInterval(() => { void loadUsdt(); }, 15000);
    return () => window.clearInterval(id);
  }, [usdtOffers, loadUsdt]);

  // ---------- offer composer (two steps) ----------
  // Step 1 collects the deal. Step 2 proves the channel. Only the current
  // action is active, and every field stays in the server-side draft.
  if (offerOpen) {
    const uAmt = Number(uAmount);
    const uRt = Number(uRate);
    const uTotal = Number.isFinite(uAmt) && Number.isFinite(uRt) ? uAmt * uRt : 0;

    const sendUsdtOffer = async () => {
      setStepError(null);
      if (!Number.isFinite(uAmt) || uAmt <= 0) {
        setStepError({ text: 'Enter the USDT amount.', retry: () => {} });
        return;
      }
      if (!Number.isFinite(uRt) || uRt <= 0) {
        setStepError({ text: 'Enter the rate in ETB per USDT.', retry: () => {} });
        return;
      }
      setUBusy(true);
      const res = await createOffer({
        conversationId, usdtAmount: uAmt, rateEtb: uRt, note: uNote,
      });
      setUBusy(false);
      if (res.error) {
        setStepError({ text: res.error, retry: () => { void sendUsdtOffer(); } });
        return;
      }
      setUAmount(''); setUNote(''); setAssetType(null);
      onOfferClose();
      push('USDT offer sent', 'success');
      await loadUsdt();
    };

    const renderUsdtComposer = () => (
      <div>
        <p className="mb-2 px-1 text-[11px] leading-relaxed text-muted">
          {side === 'buying'
            ? <>Only the seller sends a USDT offer. Ask {peerName || 'the other person'} to send it here.</>
            : <>You sell USDT to <span className="font-semibold text-fg">{peerName || 'this person'}</span>.
                They send birr from their wallet, you send USDT to their address. MelaSeek holds nothing.</>}
        </p>
        <div className="mb-2 relative">
          <input
            value={uAmount}
            onChange={(e) => { setUAmount(e.target.value.replace(/[^0-9.]/g, '')); setStepError(null); }}
            inputMode="decimal"
            placeholder="USDT amount"
            aria-label="USDT amount"
            className={`${field} pr-14 tabular-nums`}
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted">USDT</span>
        </div>
        <div className="mb-2 relative">
          <input
            value={uRate}
            onChange={(e) => { setURate(e.target.value.replace(/[^0-9.]/g, '')); setStepError(null); }}
            inputMode="decimal"
            placeholder="Rate"
            aria-label="Rate in ETB per USDT"
            className={`${field} pr-12 tabular-nums`}
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted">ETB</span>
        </div>
        <input
          value={uNote}
          onChange={(e) => setUNote(e.target.value.slice(0, 300))}
          placeholder="Note (optional)"
          aria-label="Note"
          className={`${field} mb-2`}
        />
        <p className="mb-2 px-1 text-[11px] text-muted">
          They pay <span className="font-bold text-fg">{birr(uTotal)}</span> for {uAmt || 0} USDT.
        </p>
        {side === 'selling' && (
          <button
            type="button"
            onClick={() => void sendUsdtOffer()}
            disabled={uBusy}
            className="w-full h-11 rounded-2xl bg-solid text-onbrand text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 shadow-float"
          >
            {uBusy ? <Loader2 size={16} className="animate-spin" /> : <Coins size={15} />}
            Send USDT offer
          </button>
        )}
        {stepErrorLine}
      </div>
    );

    const typeLabel = assetType ? assetOption(assetType).label : '';
    const telegramType = assetType === 'telegram_channel' || assetType === 'telegram_group';
    const amountValue = Number(amount);
    const addAdminLink = assetType === 'telegram_channel'
      ? `https://t.me/${TELEGRAM_BOT_USERNAME || 'MelaSeek_verify_bot'}?startchannel&admin=post_messages+invite_users`
      : `https://t.me/${TELEGRAM_BOT_USERNAME || 'MelaSeek_verify_bot'}?startgroup&admin=invite_users`;

    const saveDraftNow = async (): Promise<boolean> => {
      if (!assetType) return false;
      const res = await saveOfferDraft({
        conversationId, side, assetType, assetRef, title: typeLabel, amount, note,
        deliveryDays: days, productId, counterOf,
      });
      if ('error' in res) {
        setStepError({ text: res.error, retry: () => { void saveDraftNow(); } });
        return false;
      }
      setDraftId(res.id);
      return true;
    };

    const goStep2 = async () => {
      setStepError(null);
      if (!assetType) {
        setStepError({ text: 'Choose a product type.', retry: () => setPickerOpen(true) });
        return;
      }
      if (assetRef.trim().length < 2) {
        setStepError({ text: 'Add the channel link.', retry: () => {} });
        return;
      }
      if (!amountValue || amountValue <= 0) {
        setStepError({ text: 'Add a price above 0.', retry: () => {} });
        return;
      }
      if (!(await saveDraftNow())) return;
      setTitle(typeLabel);
      setStepNo(2);
    };

    const stepErrorLine = stepError ? (
      <>
        <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-danger break-words flex items-start gap-1">
          <CircleAlert size={12} className="mt-0.5 shrink-0" />
          <span className="min-w-0">{stepError.text}</span>
        </p>
        <button
          type="button"
          onClick={() => { setStepError(null); stepError.retry(); }}
          className="mt-1 w-full text-center text-[11px] font-bold text-muted"
        >
          Try again
        </button>
      </>
    ) : null;

    return (
      <div
        className="px-3 pt-2 desk:fixed desk:inset-0 desk:z-[90] desk:flex desk:items-center desk:justify-center desk:bg-scrim/60 desk:p-6 desk:backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Custom offer"
        onClick={(e) => { if (e.target === e.currentTarget) onOfferClose(); }}
      >
        <div className="max-w-3xl mx-auto w-full rounded-[20px] bg-surface backdrop-blur ring-1 ring-hairline/[0.07] p-3.5 sheet-in desk:w-[480px] desk:max-w-[calc(100vw-48px)] desk:max-h-[88dvh] desk:overflow-y-auto desk:rounded-[24px] desk:p-5 desk:shadow-[0_30px_80px_-20px_rgba(0,0,0,0.55)]">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-muted">
              {stepNo === 1 ? (usdtOn ? 'USDT offer' : 'Step 1 of 2') : 'Step 2 of 2'}
            </p>
            <button
              onClick={onOfferClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-surface2 text-muted flex items-center justify-center active:scale-95 shrink-0"
            >
              <X size={15} />
            </button>
          </div>

          {stepNo === 1 ? (
            <>
              <div
                role="radiogroup"
                aria-label="Which side of this offer are you on?"
                className="mb-2 grid grid-cols-2 gap-0.5 rounded-2xl bg-surface2 p-0.5"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={side === 'selling'}
                  onClick={() => setSide('selling')}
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
                  onClick={() => setSide('buying')}
                  className={`press h-9 rounded-[14px] text-[12.5px] font-semibold transition ${
                    side === 'buying' ? 'bg-raised text-fg shadow-sm' : 'text-muted'
                  }`}
                >
                  I'm buying
                </button>
              </div>

              <div className="relative mb-2">
                <button
                  type="button"
                  onClick={() => setPickerOpen((o) => !o)}
                  aria-expanded={pickerOpen}
                  aria-controls="offer-asset-list"
                  className={`${field} flex items-center justify-between gap-2 text-left ${assetType ? '' : 'text-muted'}`}
                >
                  <span className="truncate">{typeLabel || 'Product type'}</span>
                  <ChevronDown size={16} className={`shrink-0 text-muted transition ${pickerOpen ? 'rotate-180' : ''}`} />
                </button>
                {pickerOpen && (
                  <div
                    id="offer-asset-list"
                    role="listbox"
                    aria-label="Product types"
                    className="absolute left-0 right-0 top-full mt-1 z-30 max-h-64 overflow-y-auto rounded-2xl bg-surface ring-1 ring-hairline/[0.08] shadow-float p-1 sheet-in"
                  >
                    {ASSET_OPTIONS.map((o) => {
                      const selected = assetType === o.value;
                      return (
                        <button
                          key={o.value}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => { pickAsset(o); setStepError(null); }}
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

              {usdtOn ? renderUsdtComposer() : (<>
              <input
                value={assetRef}
                onChange={(e) => { setAssetRef(e.target.value.slice(0, 300)); setStepError(null); }}
                placeholder={transferOn ? 'Channel link' : 'Link or username'}
                aria-label={offerFields?.refLabel ?? 'Channel link'}
                className={`${field} mb-2`}
              />

              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 600))}
                rows={2}
                placeholder="Description (optional)"
                className={`${field} mb-2 h-auto resize-none py-2.5 leading-relaxed`}
              />

              <div className="mb-2 relative">
                <input
                  value={amount}
                  onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, '')); setStepError(null); }}
                  inputMode="decimal"
                  placeholder="Price"
                  className={`${field} pr-12 tabular-nums`}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted">ETB</span>
              </div>

              {transferOn && (
                <p className="mb-2 px-1 text-[10.5px] text-muted">Transfer within 24 hours after payment.</p>
              )}

              <button
                type="button"
                onClick={() => {
                  if (side === 'buying' && transferOn) {
                    void submitOffer();
                  } else {
                    void goStep2();
                  }
                }}
                disabled={busy === 'offer'}
                className="w-full h-11 rounded-2xl bg-solid text-onbrand text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50"
              >
                {side === 'buying' && transferOn ? 'Send offer' : 'Next'}
                {side === 'buying' && transferOn ? <Send size={15} /> : <ArrowRight size={15} />}
              </button>
              </>)}
              {stepErrorLine}
              {draftId && (
                <button
                  type="button"
                  onClick={() => void discardDraft()}
                  className="mt-1 w-full text-center text-[10.5px] font-bold text-muted"
                >
                  Cancel draft
                </button>
              )}
            </>
          ) : (
            <>
              <p className="mb-3 px-1 text-[11.5px] text-muted break-words">
                <span className="font-bold text-fg">{typeLabel}</span>
                {amountValue ? ` · ${amountValue} ETB` : ''}
                {assetRef ? ` · ${assetRef.trim()}` : ''}
              </p>

              {telegramType && (
                <div className="mb-2 rounded-2xl bg-surface2/60 ring-1 ring-hairline/[0.06] p-2.5">
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-muted">a) Add bot as admin</p>
                  {botAdded ? (
                    <p className="text-[11.5px] font-bold text-accent flex items-center gap-1">
                      <Check size={12} /> Bot added
                    </p>
                  ) : (
                    <a
                      href={addAdminLink}
                      target="_blank"
                      rel="noreferrer"
                      className="h-10 w-full rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center justify-center gap-1.5 active:scale-[0.99]"
                    >
                      <Plus size={13} /> Add bot as admin
                    </a>
                  )}
                </div>
              )}

              {needsCheck && assetType && (
                <div className="mb-2 rounded-2xl bg-surface2/60 ring-1 ring-hairline/[0.06] p-2.5">
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-muted">
                    {telegramType ? 'b) Verify ownership' : 'Verify ownership'}
                  </p>
                  {ownershipOk ? (
                    <p className="text-[11.5px] font-bold text-accent flex items-center gap-1">
                      <Check size={12} /> {"You're the owner"}
                    </p>
                  ) : telegramType ? (
                    <TelegramVerify
                      role="seller"
                      assetType={assetType}
                      assetRef={assetRef.trim()}
                      draftId={draftId}
                      ensureDraft={ensureDraft}
                      initial={restoredStart}
                      initialStatus={restoredStatus}
                      onDraftId={setDraftId}
                      compact
                      onVerified={() => { void refreshChecks(); void loadDraft(); }}
                      hint="The bot sends one code. It checks that you are the creator."
                    />
                  ) : (offerFields?.identity === 'discord' || offerFields?.identity === 'github') && !links[offerFields.identity] ? (
                    <button
                      type="button"
                      onClick={() => void connectOauth(offerFields.identity as 'discord' | 'github')}
                      className="h-10 w-full rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center justify-center gap-1.5"
                    >
                      <Link2 size={13} /> Connect {offerFields.identity === 'discord' ? 'Discord' : 'GitHub'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void refreshChecks()}
                      disabled={checking}
                      className="h-10 w-full rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      {checking ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
                      {checking ? 'Checking…' : 'Verify ownership'}
                    </button>
                  )}
                </div>
              )}

              <button
                onClick={() => { void submitOffer(); }}
                disabled={busy === 'offer' || (needsCheck && !ownershipOk)}
                className="w-full h-11 rounded-2xl bg-solid text-onbrand text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-50 shadow-float"
              >
                {busy === 'offer' ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
                {counterOf ? 'Send counter-offer' : 'Send offer'}
              </button>
              {stepErrorLine}
              {error && (
                <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-danger break-words flex items-start gap-1">
                  <CircleAlert size={12} className="mt-0.5 shrink-0" />
                  <span className="min-w-0">{error}</span>
                </p>
              )}

              <div className="mt-2 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => { setStepNo(1); setStepError(null); setError(null); }}
                  className="text-[11px] font-bold text-muted flex items-center gap-1"
                >
                  <ArrowRight size={12} className="rotate-180" /> Back
                </button>
                <button
                  type="button"
                  onClick={() => void discardDraft()}
                  className="text-[11px] font-bold text-muted"
                >
                  Cancel draft
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // USDT offers made in this chat. One card per offer. "Open" shows the
  // settlement, the seller address screen and the chain check.
  const USDT_LABEL: Record<string, string> = {
    pending: 'Waiting for them',
    accepted: 'Accepted',
    details_submitted: 'Address sent',
    verifying: 'Checking the chain',
    verified: 'Complete',
    failed: 'Needs attention',
    cancelled: 'Cancelled',
    expired: 'Expired',
  };

  // USDT offers sit with the other offer cards, and the card itself is the
  // whole deal. Same shape as a Telegram channel offer card.
  const usdtCards = usdtOffers.map((o) => (
    <UsdtChatCard key={o.id} offer={o} me={me} peerName={peerName} onChanged={loadUsdt} />
  ));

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

  // Every deal is a permanent card in the chat. Keep them all, oldest first.
  if (deals.length === 0) return <>{usdtCards}{draftBar}</>;
  const deal = deals.find((d) => ACTIVE.includes(d.status)) ?? deals[deals.length - 1];
  const closed = !ACTIVE.includes(deal.status);

  const myBalance = Number(profile?.balance ?? 0);
  // Roles and buttons come from ONE function fed only by the offer row and my
  // id — never from who started the DM and never from "buyer"/"seller".
  const view = offerView(deal, me, myBalance);
  const { isPayer, isPayee, isCreator, actions } = view;

  const can = (action: string) => actions.includes(action as never);
  const disputed = deal.status === 'disputed';
  const value = Number(deal.amount);
  const transfer = transfers[deal.id];
  const chat = chats[deal.id] ?? null;
  const myAck = isPayee ? transfer?.risk_ack_seller : isPayer ? transfer?.risk_ack_buyer : true;

  // The one step, from one pure function: both sides read the same words.
  const stepSide: 'seller' | 'buyer' | 'other' = isPayee ? 'seller' : isPayer ? 'buyer' : 'other';
  let step = dealStep({
    deal, transfer: transfer ?? null, chat, side: stepSide, isCreator, amountLabel: birr(value),
  });
  const adminLink = transfer?.method === 'telegram_channel'
    ? `https://t.me/${TELEGRAM_BOT_USERNAME || 'MelaSeek_verify_bot'}?startchannel&admin=post_messages+invite_users`
    : `https://t.me/${TELEGRAM_BOT_USERNAME || 'MelaSeek_verify_bot'}?startgroup&admin=invite_users`;
  const sellerAccepted = isPayee && !!transfer?.seller_accepted_at;
  const isAcceptFlash = acceptFlashId === deal.id;
  const channelHandle = transfer?.asset_ref?.startsWith('@')
    ? transfer.asset_ref
    : (transfer?.asset_ref
        ? `@${String(transfer.asset_ref).replace(/^https?:\/\/t\.me\//i, '').split('/')[0].replace(/^@/, '')}`
        : '@channel');
  if (isPayee && !isCreator && deal.status === 'pending' && activeIsTelegram) {
    if (!sellerAccepted) {
      // Screen 1: the seller accepts first. This is a saved UI step only.
      step = { ...step, heading: 'Accept the offer', body: null, action: { kind: 'accept', label: 'Accept offer' } };
    } else if (isAcceptFlash) {
      // Brief confirmation right after tapping Accept.
      step = { ...step, heading: '\u2713 Offer accepted', body: null, action: null };
    } else if (!transfer?.ownership_verified_at) {
      if (dealBotAdded === true) {
        // Screen 3: bot is admin, verify ownership.
        step = { ...step, heading: '\u2713 Bot is admin', body: null, action: { kind: 'telegram', label: 'Verify ownership' } };
      } else if (dealBotAdded === false) {
        // Screen 2, not found yet. Keep both buttons and the message.
        step = { ...step, heading: `Bot not found in ${channelHandle}`, body: 'Make the bot an administrator', action: { kind: 'link', label: 'Add bot as admin', href: adminLink } };
      } else {
        // Screen 2: accepted, waiting for the bot to be added.
        step = { ...step, heading: '\u2713 Offer accepted', body: 'Make the bot an administrator', action: { kind: 'link', label: 'Add bot as admin', href: adminLink } };
      }
    } else {
      // Screen 4: ownership verified, waiting for payment.
      step = { ...step, heading: '\u2713 Ownership verified. Waiting for payment.', body: null, action: null };
    }
  }

  // The confirmation sheet: what is bought, what it costs, how it is paid and
  // what happens to the money. Nothing is charged until Confirm.
  const openPayConfirm = () => {
    setPayMethod(Number(profile?.balance ?? 0) >= Number(deal.amount) ? 'wallet' : 'telebirr');
    setTermsOk(false);
    setError(null);
    setPayConfirm(true);
  };

  const confirmPayment = async () => {
    // One tap only: a second tap while the first is running does nothing.
    if (payBusy || !termsOk) return;
    setPayBusy(true);
    setError(null);
    if (payMethod === 'telebirr') {
      const res = await startDealCheckout(deal.id);
      if ('error' in res) {
        setPayBusy(false);
        setError(res.error);
        return;
      }
      // The normal checkout takes over. The deal is funded on the server only
      // after the receipt is verified.
      nav(`/pay/${res.order_id}`);
      return;
    }
    await call('accept_deal', { p_deal_id: deal.id }, 'accept');
    setPayBusy(false);
    setPayConfirm(false);
  };

  const openStats = async () => {
    setStatsOpen(true);
    if (statsLoading) return;
    setStatsLoading(true);
    setStatsError(null);
    const res = await loadChannelStats(deal.id);
    setStatsLoading(false);
    if ((res as { error?: string }).error) {
      setStatsError((res as { error: string }).error);
      return;
    }
    setStats(res as ChannelStats);
  };

  const runCheckBotAdmin = async () => {
    if (!transfer) return;
    setBusy('check');
    setCheckingBot(true);
    const res = await runOwnershipPrecheck(transfer.asset_type, transfer.asset_ref);
    setCheckingBot(false);
    setBusy(null);
    setDealBotAdded(res?.bot_admin ?? null);
  };

  const runStepAction = async () => {
    const kind = step.action?.kind;
    // The big button asks the Telegram box below it for a code.
    if (kind === 'telegram') {
      setBeginTick((n) => n + 1);
      return;
    }
    if (kind === 'pay') {
      openPayConfirm();
      return;
    }
    if (kind === 'check') {
      // Re-run the bot-admin check on demand.
      if (!transfer) return;
      const res = await runOwnershipPrecheck(transfer.asset_type, transfer.asset_ref);
      setDealBotAdded(res?.bot_admin ?? null);
      if (res?.bot_admin === false) {
        setError(null);
      }
      return;
    }
    if (kind === 'accept') {
      // The seller accepts a buyer's offer on the server. The sender cannot
      // accept their own offer: the server refuses it.
      if (activeIsTelegram && !transfer?.ownership_verified_at) {
        const ok = await call('transfer_accept_offer', { p_deal: deal.id }, 'accept');
        if (!ok) return;
        setAcceptFlashId(deal.id);
        window.setTimeout(() => {
          setAcceptFlashId((cur) => (cur === deal.id ? null : cur));
        }, 1500);
        return;
      }
      await call('accept_deal', { p_deal_id: deal.id }, 'accept');
      return;
    }
    if (kind === 'deliver') {
      await call('mark_deal_delivered', { p_deal: deal.id }, 'deliver');
      return;
    }
    if (kind === 'release') {
      if (transfer) {
        setBusy('release');
        const res = await releaseVerifiedTransfer(deal.id);
        setBusy(null);
        if (res?.error) { setError(res.error); push(res.error, 'error'); return; }
        push(res?.message ?? 'Funds released', 'success');
        await load();
        return;
      }
      await call('release_deal_escrow', { p_deal: deal.id }, 'release');
    }
  };

  const ackRisk = async () => {
    setBusy('ack');
    const { data } = await supabase.rpc('ack_transfer_risk', { p_deal: deal.id });
    setBusy(null);
    const res = data as { error?: string; success?: boolean } | null;
    if (res?.error) { push(res.error, 'error'); return; }
    await load();
  };

  // Manual re-check, the same server call the old panel used.
  const recheck = async () => {
    if (!transfer) return;
    setBusy('check');
    setCheckNote(null);
    const token = botTokenCheck.trim();
    const res = await runTransferCheck(deal.id, needToken && token ? token : undefined);
    if (res?.error) { setBusy(null); setCheckNote(res.error); return; }
    if (res?.needs_token) {
      setBusy(null);
      setNeedToken(true);
      setCheckNote(res.reason ?? 'This check needs the bot token from BotFather.');
      return;
    }
    setBusy(null);
    setNeedToken(false);
    setBotTokenCheck('');
    if (res?.manual) push('Sent to MelaSeek support', 'success');
    else if (res?.passed) push('The check passed', 'success');
    setCheckNote(res?.reason ?? (res?.passed ? 'The check passed.' : 'The check did not pass yet.'));
    await load();
  };

  const checkToken = async () => {
    if (!botTokenCheck.trim()) return;
    setBusy('token');
    const res = await runTransferCheck(deal.id, botTokenCheck.trim());
    setBusy(null);
    setBotTokenCheck('');
    if (res?.error) { setError(res.error); return; }
    await load();
  };

  const telegramStep = step.action?.kind === 'telegram';
  // The check needs an identity on this platform before it can run.
  const needIdentity: 'telegram' | 'discord' | 'github' | 'google' | null = !transfer ? null
    : transfer.method === 'telegram_channel' || transfer.method === 'telegram_group' ? 'telegram'
      : transfer.method === 'discord' ? 'discord'
        : transfer.method === 'github' ? 'github'
          : transfer.method === 'youtube' ? 'google'
            : null;
  // The old panel ran the same check by hand: the seller for ownership, the
  // buyer for the hand-over. Keep both taps.
  const ownershipStage = !!transfer && !transfer.ownership_verified_at;
  const canRecheck = !!transfer && (
    (ownershipStage && isPayee && !activeIsTelegram)
    || (!ownershipStage && isPayer && ['paid', 'delivered'].includes(deal.status))
  );
  const buyerJoins = activeIsTelegram && isPayer && deal.status === 'pending'
    && !!transfer?.ownership_verified_at && !transfer?.buyer_locked_at;
  const channelLink = chat?.link || (transfer?.asset_ref
    ? `https://t.me/${transfer.asset_ref.replace(/^@/, '')}` : null);

  const extra = (
    <>
      {telegramStep && transfer && (
        <TelegramVerify
          role={isPayee ? 'seller' : 'buyer'}
          dealId={deal.id}
          hideTrigger
          assetType={transfer.asset_type}
          assetRef={transfer.asset_ref}
          beginSignal={beginTick}
          onVerified={async () => { await load(); }}
          hint={isPayee
            ? 'The bot sends one code. It checks that you are the creator.'
            : 'The bot adds you to the channel and locks your account.'}
        />
      )}

      {buyerJoins && channelLink && (
        <div className="rounded-2xl bg-surface2/60 p-2.5">
          <p className="text-[11px] font-semibold text-muted">Join the channel first.</p>
          <a
            href={channelLink}
            target="_blank"
            rel="noreferrer"
            className="mt-1.5 h-9 w-full rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center justify-center gap-1.5"
          >
            <ExternalLink size={12} /> Open the channel
          </a>
        </div>
      )}

      {/* Before paying, the buyer can read the channel numbers. */}
      {isPayer && deal.status === 'pending' && activeIsTelegram && !!transfer?.ownership_verified_at && (
        <button
          type="button"
          onClick={() => void openStats()}
          className="w-full h-9 rounded-xl bg-surface2 text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center justify-center gap-1.5"
        >
          <BarChart3 size={12} /> Statistics
        </button>
      )}

      {needIdentity && needIdentity !== 'telegram' && !links[needIdentity] && (
        <button
          type="button"
          onClick={() => void connectOauth(needIdentity as 'discord' | 'github')}
          className="w-full h-9 rounded-xl bg-surface2 text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] flex items-center justify-center gap-1.5"
        >
          <Link2 size={12} /> Link {needIdentity === 'discord' ? 'Discord' : needIdentity === 'github' ? 'GitHub' : 'Google'}
        </button>
      )}

      {transfer?.method === 'domain' && transfer.ownership_verified_at && (
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(domainChallenge(deal.id));
              push('DNS code copied', 'success');
            } catch { push('Could not copy the code.', 'error'); }
          }}
          className="w-full rounded-xl bg-surface2 p-2.5 text-left"
        >
          <span className="block text-[10px] font-bold uppercase tracking-wide text-muted">
            Your DNS TXT record
          </span>
          <span className="mt-0.5 block text-[11px] font-mono text-fg break-all">
            _melaseek-challenge.{transfer.asset_ref.replace(/^https?:\/\//i, '').replace(/\/.*$/, '')}
            = {domainChallenge(deal.id)}
          </span>
        </button>
      )}

      {needToken && (
        <div className="rounded-2xl bg-surface2/60 p-2.5">
          <input
            value={botTokenCheck}
            onChange={(e) => setBotTokenCheck(e.target.value.trim())}
            placeholder="Bot token from BotFather"
            autoComplete="off"
            className="w-full h-10 px-3 rounded-xl bg-surface text-fg text-[12px] ring-1 ring-hairline/[0.08] outline-none"
          />
          <p className="mt-1 px-1 text-[10px] text-faint">Send the token only. Never send a password or a 2FA code.</p>
          <button
            type="button"
            onClick={() => void recheck()}
            disabled={busy === 'check' || botTokenCheck.length < 20}
            className="mt-1.5 h-9 w-full rounded-xl bg-surface text-fg text-[11.5px] font-bold ring-1 ring-hairline/[0.08] disabled:opacity-50"
          >
            {busy === 'check' ? <Loader2 size={13} className="animate-spin mx-auto" /> : 'Run the check'}
          </button>
        </div>
      )}

      {checkNote && (
        <p className="px-1 text-[11px] leading-relaxed text-muted break-words">{checkNote}</p>
      )}

      {transfer?.method === 'telegram_bot' && !transfer.ownership_verified_at && (
        <div className="rounded-2xl bg-surface2/60 p-2.5">
          <input
            value={botTokenCheck}
            onChange={(e) => setBotTokenCheck(e.target.value.trim())}
            placeholder="Bot token from BotFather"
            autoComplete="off"
            className="w-full h-10 px-3 rounded-xl bg-surface text-fg text-[12px] ring-1 ring-hairline/[0.08] outline-none"
          />
          <button
            type="button"
            onClick={() => void checkToken()}
            disabled={busy === 'token' || botTokenCheck.length < 20}
            className="mt-2 w-full h-10 rounded-xl bg-surface text-fg text-[12px] font-bold ring-1 ring-hairline/[0.08] disabled:opacity-50"
          >
            {busy === 'token' ? <Loader2 size={14} className="animate-spin mx-auto" /> : 'Check the bot'}
          </button>
        </div>
      )}

      {transfer?.risk === 'high' && !myAck && (
        <div className="rounded-2xl bg-danger/[var(--status-tint)] p-2.5">
          <p className="text-[11.5px] font-bold text-danger">High risk. This platform can ban the account.</p>
          <button
            type="button"
            onClick={() => void ackRisk()}
            disabled={busy === 'ack'}
            className="mt-2 h-9 px-3 rounded-xl bg-danger-solid text-onink text-[11.5px] font-bold"
          >
            I understand
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 p-2.5 rounded-2xl bg-danger/[var(--status-tint)] ring-1 ring-danger/[var(--status-ring)] text-danger">
          <CircleAlert size={14} className="shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-semibold leading-relaxed break-words">{error}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              {/balance|insufficient|top up|enough balance/i.test(error) && (
                <button
                  onClick={() => nav('/wallet')}
                  className="text-[11.5px] font-bold underline underline-offset-2"
                >
                  Add funds
                </button>
              )}
              <button
                onClick={() => { setError(null); lastErrorRef.current = null; void load(); }}
                className="text-[11.5px] font-bold underline underline-offset-2"
              >
                Retry
              </button>
            </div>
          </div>
          <button onClick={() => setError(null)} aria-label="Dismiss" className="shrink-0 p-0.5">
            <X size={13} />
          </button>
        </div>
      )}
    </>
  );

  const small = 'text-[12px] font-bold';
  const secondaryItems = [
    can('topup') ? (
      <button key="topup" onClick={() => nav('/wallet')} className={`${small} text-accent`}>Top up wallet</button>
    ) : null,
    can('counter') && !(isPayee && deal.status === 'pending' && activeIsTelegram) ? (
      <button key="counter" onClick={() => startCounter(deal)} disabled={!!busy} className={`${small} text-muted`}>
        Counter
      </button>
    ) : null,
    can('counter') && !(isPayee && deal.status === 'pending' && activeIsTelegram && !!transfer?.ownership_verified_at) ? (
      <button key="decline" onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')} disabled={!!busy} className={`${small} text-muted`}>
        Decline
      </button>
    ) : null,
    can('waiting') ? (
      <button key="cancel" onClick={() => call('decline_deal', { p_deal: deal.id }, 'decline')} disabled={!!busy} className={`${small} text-muted`}>
        Cancel offer
      </button>
    ) : null,
  ].filter(Boolean);
  const secondary = secondaryItems.length > 0 ? (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">{secondaryItems}</div>
  ) : null;

  // Everything technical stays here, folded away, and never repeats the step.
  const facts: Array<[string, string]> = [
    ['Deal ID', deal.id],
    ['Channel', transfer?.asset_chat_title || transfer?.asset_ref || deal.title || '—'],
    ['Price', birr(value)],
    ['Buyer', deal.buyer_id === me
      ? `You${transfer?.buyer_tg_username ? ` @${transfer.buyer_tg_username}` : ''}`
      : deal.buyer_id.slice(0, 8)],
    ['Seller', deal.seller_id === me ? 'You' : deal.seller_id.slice(0, 8)],
  ];
  if (transfer?.buyer_telegram_id) facts.push(['Buyer Telegram ID', String(transfer.buyer_telegram_id)]);
  if (transfer?.seller_telegram_id) facts.push(['Seller Telegram ID', String(transfer.seller_telegram_id)]);
  if (transfer?.asset_chat_id) facts.push(['Channel ID', String(transfer.asset_chat_id)]);
  facts.push(['Status', LABEL[deal.status] ?? deal.status]);
  facts.push(['Offer sent', new Date(deal.created_at).toLocaleString()]);
  if (transfer?.ownership_verified_at) facts.push(['Ownership verified', new Date(transfer.ownership_verified_at).toLocaleString()]);
  if (transfer?.transfer_verified_at) facts.push(['Transfer checked', new Date(transfer.transfer_verified_at).toLocaleString()]);
  if (transfer?.review_started_at) facts.push(['Review started', new Date(transfer.review_started_at).toLocaleString()]);
  if (transfer?.bot_removed_at) facts.push(['Bot removed', new Date(transfer.bot_removed_at).toLocaleString()]);
  if (transfer?.last_check?.reason) facts.push(['Last check', transfer.last_check.reason]);
  if (activeIsTelegram) facts.push(['Channel joined', chat?.joined ? 'Yes' : 'No']);

  // The red Dispute link is in Details, for the payer while money is held.
  const canDispute = isPayer && ['paid', 'delivered'].includes(deal.status) && !disputed;

  const loadAudit = async () => {
    setLogBusy(true);
    const { data } = await supabase
      .from('transfer_audit')
      .select('id,action,detail,created_at')
      .eq('deal_id', deal.id)
      .order('created_at', { ascending: false })
      .limit(20);
    setLogBusy(false);
    setLog((data as AuditRow[]) ?? []);
  };

  const details = (
    <div className="space-y-1">
      {facts.map(([label, text]) => (
        <p key={label} className="text-[10.5px] leading-relaxed text-muted break-words">
          {label} <span className="font-semibold text-fg">{text}</span>
        </p>
      ))}
      {/* The red Dispute link lives in Details, and still opens a dispute. */}
      {canDispute && (
        <div className="pt-1.5">
          {!disputeOpen ? (
            <button
              type="button"
              onClick={() => setDisputeOpen(true)}
              className="text-[11.5px] font-bold text-danger"
            >
              Dispute
            </button>
          ) : (
            <div className="space-y-2">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                placeholder="What went wrong?"
                className="w-full p-3 rounded-2xl bg-surface2 ring-1 ring-hairline/[0.05] outline-none text-[12.5px] resize-none"
              />
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    const ok = await call('dispute_deal', { p_deal: deal.id, p_reason: reason.trim() }, 'dispute');
                    if (ok) { setDisputeOpen(false); setReason(''); }
                  }}
                  disabled={busy === 'dispute'}
                  className="flex-1 h-10 rounded-xl bg-danger-solid text-onink text-[12px] font-bold"
                >
                  Open dispute
                </button>
                <button
                  onClick={() => { setDisputeOpen(false); setReason(''); }}
                  className="h-10 px-3 rounded-xl bg-surface2 text-muted text-[12px] font-bold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      <p className="pt-1.5 text-[10.5px] font-bold text-fg">Rules</p>
      <ul className="space-y-0.5 text-[10.5px] leading-relaxed text-muted">
        <li>· The MelaSeek bot stays in the channel until the money is released.</li>
        <li>· MelaSeek checks the new owner by itself.</li>
        <li>· A dispute freezes the money for support review.</li>
      </ul>
      {transfer && (
        <div className="pt-2">
          <button
            type="button"
            onClick={() => void loadAudit()}
            disabled={logBusy}
            className="text-[11px] font-bold text-accent flex items-center gap-1"
          >
            <History size={11} /> {log ? 'Refresh log' : 'Show audit log'}
          </button>
          {log && (
            <div className="mt-1.5 space-y-1">
              {log.length === 0 && <p className="text-[10.5px] text-faint">No entries yet.</p>}
              {log.map((row) => (
                <div key={row.id} className="flex items-start gap-1.5 text-[10px]">
                  <Check size={9} className="text-accent shrink-0 mt-1" />
                  <div className="min-w-0">
                    <p className="font-semibold text-fg break-words">
                      {row.action.replace('status:', 'Now: ').replace(/_/g, ' ')}
                    </p>
                    {row.detail?.reason && <p className="text-muted break-words">{row.detail.reason}</p>}
                    {row.detail?.note && <p className="text-muted break-words">{row.detail.note}</p>}
                    <p className="text-faint">{new Date(row.created_at).toLocaleString()}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  const statNum = (n: number | null | undefined) =>
    (n === null || n === undefined ? 'Not available' : n.toLocaleString());
  const statWhen = (iso: string | null | undefined) =>
    (iso ? new Date(iso).toLocaleString() : 'Not available');
  const statPosts = stats?.recent_posts ?? [];
  const statChart = (stats?.chart_posts && stats.chart_posts.length > 0)
    ? stats.chart_posts
    : statPosts;
  const statMax = Math.max(1, ...statChart.map((p) => p.views ?? 0));

  // The confirmation sheet. Nothing is charged here: Confirm runs the wallet
  // payment, or opens the normal checkout for Telebirr / CBE.
  const paySheet = payConfirm ? createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-black/50 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm payment"
    >
      <div className="w-full max-w-md rounded-[22px] bg-surface p-4 sheet-in">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[15px] font-bold text-fg">Confirm payment</p>
          <button
            type="button"
            onClick={() => { if (!payBusy) setPayConfirm(false); }}
            aria-label="Close"
            className="w-8 h-8 -mt-1 -mr-1 rounded-full text-muted flex items-center justify-center"
          >
            <X size={16} />
          </button>
        </div>

        <p className="mt-2 flex items-start justify-between gap-3 text-[12.5px]">
          <span className="text-muted">Product</span>
          <span className="min-w-0 text-right font-semibold text-fg break-words">
            {deal.title || 'Custom deal'}
          </span>
        </p>
        <p className="mt-1 flex items-center justify-between gap-3 text-[12.5px]">
          <span className="text-muted">Amount</span>
          <span className="font-bold text-fg tabular-nums">{birr(value)}</span>
        </p>

        <p className="mt-3 text-[10px] font-extrabold uppercase tracking-[0.14em] text-muted">Payment method</p>
        <div className="mt-1.5 grid grid-cols-2 gap-0.5 rounded-2xl bg-surface2 p-0.5">
          <button
            type="button"
            onClick={() => setPayMethod('wallet')}
            disabled={myBalance < value}
            className={`h-9 rounded-[14px] text-[12px] font-semibold disabled:opacity-40 ${
              payMethod === 'wallet' ? 'bg-raised text-fg shadow-sm' : 'text-muted'
            }`}
          >
            MelaSeek wallet
          </button>
          <button
            type="button"
            onClick={() => setPayMethod('telebirr')}
            className={`h-9 rounded-[14px] text-[12px] font-semibold ${
              payMethod === 'telebirr' ? 'bg-raised text-fg shadow-sm' : 'text-muted'
            }`}
          >
            Telebirr / CBE
          </button>
        </div>

        {payMethod === 'wallet' ? (
          <div className="mt-2 space-y-0.5 text-[11.5px] text-muted">
            <p className="flex justify-between"><span>Wallet balance</span><span className="tabular-nums text-fg">{birr(myBalance)}</span></p>
            <p className="flex justify-between"><span>Balance after payment</span><span className="tabular-nums text-fg">{birr(myBalance - value)}</span></p>
          </div>
        ) : (
          <p className="mt-2 text-[11.5px] text-muted">
            You pay on the checkout page. MelaSeek checks the receipt first.
          </p>
        )}

        <p className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
          Money goes to the seller automatically once ownership is verified.
        </p>

        <label className="mt-2.5 flex items-start gap-2 rounded-2xl bg-surface2/60 p-2.5 text-[11.5px] leading-relaxed text-fg">
          <input
            type="checkbox"
            checked={termsOk}
            onChange={(e) => setTermsOk(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[rgb(var(--accent))]"
          />
          <span className="min-w-0">
            Check the statistics first. Once ownership is verified, the sale is final: no disputes or refunds.
          </span>
        </label>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => setPayConfirm(false)}
            disabled={payBusy}
            className="h-11 flex-1 rounded-2xl bg-surface2 text-fg text-[13.5px] font-bold disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirmPayment()}
            disabled={payBusy || !termsOk || (payMethod === 'wallet' && myBalance < value)}
            className="h-11 flex-[1.4] rounded-2xl bg-solid text-onbrand text-[13.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {payBusy ? <Loader2 size={15} className="animate-spin" /> : null}
            {payMethod === 'wallet' ? `Confirm · ${birr(value)}` : 'Continue to payment'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  ) : null;

  // The statistics card. A number the server could not read says
  // "Not available"; nothing here is estimated.
  const statsSheet = statsOpen ? createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-black/50 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Channel statistics"
    >
      <div className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-[22px] bg-surface p-4 sheet-in">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[15px] font-bold text-fg truncate">Channel statistics</p>
            <p className="mt-0.5 text-[11.5px] text-muted truncate">
              {stats?.title || transfer?.asset_chat_title || transfer?.asset_ref || 'This channel'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStatsOpen(false)}
            aria-label="Close"
            className="w-8 h-8 -mt-1 -mr-1 rounded-full text-muted flex items-center justify-center shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {statsLoading && (
          <p className="mt-4 flex items-center gap-2 text-[12px] text-muted">
            <Loader2 size={13} className="animate-spin" /> Reading the channel…
          </p>
        )}
        {statsError && (
          <p className="mt-3 text-[12px] text-danger break-words">{statsError}</p>
        )}

        {!statsLoading && stats && (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-surface2/60 p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Subscribers</p>
                <p className="mt-0.5 text-[20px] font-bold text-fg tabular-nums">{statNum(stats.subscribers)}</p>
              </div>
              <div className="rounded-2xl bg-surface2/60 p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Average views, last 7 days</p>
                <p className="mt-0.5 text-[20px] font-bold text-fg tabular-nums">{statNum(stats.average_views)}</p>
                {stats.views_change_7d === null || stats.views_change_7d === undefined ? (
                  <p className="text-[10px] text-muted">vs previous 7 days: Not available</p>
                ) : (
                  <p className={`text-[10px] font-bold tabular-nums ${stats.views_change_7d < 0 ? 'text-danger' : 'text-fg'}`}>
                    {stats.views_change_7d >= 0 ? '+' : ''}{stats.views_change_7d.toLocaleString()}
                    {stats.views_change_percent_7d !== null && stats.views_change_percent_7d !== undefined
                      ? ` (${stats.views_change_percent_7d >= 0 ? '+' : ''}${stats.views_change_percent_7d}%)`
                      : ''} vs previous 7 days
                  </p>
                )}
                <p className="text-[10px] text-muted">{stats.posts_last_7d} posts</p>
                {stats.posts_last_7d === 0 && (
                  <p className="text-[10px] text-muted">Not enough posts in the last 7 days.</p>
                )}
              </div>
              <div className="rounded-2xl bg-surface2/60 p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Views per subscriber</p>
                <p className="mt-0.5 text-[20px] font-bold text-fg tabular-nums">
                  {stats.views_percent === null || stats.views_percent === undefined ? 'Not available' : `${stats.views_percent}%`}
                </p>
                <p className="text-[10px] text-muted">Based on the 7-day average</p>
              </div>
              <div className="rounded-2xl bg-surface2/60 p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Posts per week</p>
                <p className="mt-0.5 text-[20px] font-bold text-fg tabular-nums">{statNum(stats.posts_per_week)}</p>
              </div>
            </div>

            <div className="mt-2 rounded-2xl bg-surface2/60 p-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">
                Average views, last {stats.average_views_20_count ?? statChart.length ?? 20} posts
              </p>
              <p className="mt-0.5 text-[16px] font-bold text-fg tabular-nums">{statNum(stats.average_views_20)}</p>
            </div>

            {statChart.length > 0 && (
              <div className="mt-3 rounded-2xl bg-surface2/60 p-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Views of the last {statChart.length} posts</p>
                <div className="mt-1.5 flex h-20 items-end gap-0.5">
                  {statChart.map((p, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setChartTap(i)}
                      title={`${p.at ? new Date(p.at).toLocaleDateString() : 'Unknown date'}: ${p.views === null ? 'Not available' : p.views.toLocaleString()}`}
                      className="flex-1 rounded-t bg-accent/70"
                      style={{ height: `${Math.max(3, Math.round(((p.views ?? 0) / statMax) * 100))}%` }}
                    />
                  ))}
                </div>
                <div className="mt-1 flex items-center justify-between text-[9px] text-muted tabular-nums">
                  <span>{statChart[0]?.at ? new Date(statChart[0].at as string).toLocaleDateString() : ''}</span>
                  <span>{statChart[statChart.length - 1]?.at ? new Date(statChart[statChart.length - 1].at as string).toLocaleDateString() : ''}</span>
                </div>
                {chartTap !== null && statChart[chartTap] && (
                  <p className="mt-1 text-[10px] text-fg tabular-nums">
                    {statChart[chartTap].at ? new Date(statChart[chartTap].at as string).toLocaleDateString() : 'Unknown date'}:
                    {' '}{statChart[chartTap].views === null ? 'Not available' : statChart[chartTap].views?.toLocaleString()}
                  </p>
                )}
              </div>
            )}

            <div className="mt-2 space-y-0.5 text-[11.5px] text-muted">
              <p className="flex justify-between gap-3"><span>Last post</span><span className="text-fg text-right">{statWhen(stats.last_post_at)}</span></p>
              <p className="flex justify-between gap-3"><span>Channel created</span><span className="text-fg text-right">{statWhen(stats.created_at)}</span></p>
              <p className="flex justify-between gap-3">
                <span>Subscriber trend</span>
                <span className="text-fg text-right">
                  {stats.subscriber_trend
                    ? `${stats.subscriber_trend.change >= 0 ? '+' : ''}${stats.subscriber_trend.change.toLocaleString()} since ${stats.subscriber_trend.since ? new Date(stats.subscriber_trend.since).toLocaleDateString() : 'start'} (${stats.subscriber_trend.days} days)`
                    : 'Not enough history'}
                </span>
              </p>
              <p className="flex justify-between gap-3"><span>Updated at</span><span className="text-fg text-right">{statWhen(stats.updated_at)}</span></p>
            </div>

            {stats.reason && (
              <p className="mt-2 text-[11px] leading-relaxed text-muted break-words">{stats.reason}</p>
            )}

            {statPosts.length > 0 && (
              <div className="mt-2 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Recent posts</p>
                {statPosts.map((p, i) => (
                  <div key={i} className="rounded-xl bg-surface2/60 p-2">
                    <p className="flex items-center justify-between gap-2 text-[10px] text-muted">
                      <span>{statWhen(p.at)}</span>
                      <span className="tabular-nums">
                        {p.views === null ? 'Not available' : `${p.views.toLocaleString()} views`}
                      </span>
                    </p>
                    {p.text && (
                      <p className="mt-0.5 text-[11.5px] leading-relaxed text-fg break-words">{p.text}</p>
                    )}
                  </div>
                ))}
              </div>
            )}

            <p className="mt-2 text-[10px] leading-relaxed text-faint">
              Numbers come from Telegram. MelaSeek does not estimate them and does not judge followers.
            </p>
          </>
        )}

        <button
          type="button"
          onClick={() => setStatsOpen(false)}
          className="mt-3 h-11 w-full rounded-2xl bg-surface2 text-fg text-[13.5px] font-bold"
        >
          Close
        </button>
      </div>
    </div>,
    document.body,
  ) : null;

  const FINISHED = ['released', 'refunded', 'cancelled', 'declined', 'expired', 'closed', 'superseded'];

  // Each card is placed at its own date in the chat timeline via the slot the
  // chat provides. When no slot exists yet, it stays here so nothing vanishes.
  const openDetail = (dealId: string) => {
    setDetailId(dealId);
    setDetailAudit(null);
    const t = transfers[dealId];
    if (t && (t.method === 'telegram_channel' || t.method === 'telegram_group')) {
      void loadChatInfo(dealId).then((info) =>
        setChats((prev) => ({ ...prev, [dealId]: info }))
      );
    }
    setDetailBusy(true);
    void supabase
      .from('transfer_audit')
      .select('id,action,detail,created_at')
      .eq('deal_id', dealId)
      .order('created_at', { ascending: true })
      .limit(50)
      .then(({ data }) => {
        setDetailAudit((data as AuditRow[]) ?? []);
        setDetailBusy(false);
      });
  };

  const closeDetail = () => {
    setDetailId(null);
    setDetailAudit(null);
  };

  // The short id is for reading. Copy puts the full id on the clipboard so
  // support can find the exact deal.
  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      push('Copied', 'success');
    } catch {
      push('Copy failed. Select the text and copy it.', 'error');
    }
  };

  const detailDeal = detailId ? deals.find((d) => d.id === detailId) ?? null : null;
  const detailTransfer = detailId ? (transfers[detailId] ?? null) : null;
  const detailChat = detailId ? (chats[detailId] ?? null) : null;


  const cardNodes = deals.map((d) => {
    const isActive = d.id === deal.id;
    const dTransfer = transfers[d.id] ?? null;
    const dChat = chats[d.id] ?? null;
    const dStep = isActive ? step : dealStep({
      deal: d, transfer: dTransfer, chat: dChat,
      side: 'other',
      isCreator: d.created_by === me,
      amountLabel: birr(Number(d.amount)),
    });
    const node = (
      <DealCard
        key={d.id}
        title={d.title || 'Custom deal'}
        amount={birr(Number(d.amount))}
        statusLabel={LABEL[d.status] ?? d.status}
        step={dStep}
        busy={isActive ? !!busy : false}
        onAction={isActive ? () => { void runStepAction(); } : () => {}}
        onCheck={isActive ? () => { void runCheckBotAdmin(); } : () => {}}
        extra={isActive ? extra : null}
        secondary={isActive ? secondary : null}
        details={isActive ? details : null}
        channel={{
          name: dChat?.title || dTransfer?.asset_chat_title || dTransfer?.asset_ref || d.title || 'Custom deal',
          photo: dChat?.photo_url ?? null,
        }}
        compact={FINISHED.includes(d.status)}
        complete={d.status === 'released'}
        onOpen={FINISHED.includes(d.status) ? () => openDetail(d.id) : undefined}
      />
    );
    const slot = slots?.[d.id] ?? null;
    if (slot) return createPortal(node, slot);
    return <div key={d.id} className="mx-auto max-w-3xl">{node}</div>;
  });

  const cardNode = (
    <>
      {usdtCards}
      {draftBar}
      {cardNodes}
    </>
  );

  return (
    <>
      {cardNode}
      {paySheet}
      {statsSheet}
      {detailDeal && (
        <DealDetailsSheet
          deal={detailDeal}
          transfer={detailTransfer}
          chat={detailChat}
          audit={detailAudit}
          busy={detailBusy}
          me={me}
          peerName={peerName}
          onCopy={(text) => { void copyText(text); }}
          onClose={closeDetail}
        />
      )}
    </>
  );
}
