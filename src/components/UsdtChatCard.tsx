import { useEffect, useState } from 'react';
import { Check, Clock, Copy, Loader2, RefreshCw, Send, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';
import {
  NETWORK_ORDER, USDT_NETWORKS, isValidTxHash, isValidUsdtAddress, type UsdtNetwork,
} from '@/lib/usdtChains';
import {
  acceptOffer, cancelOffer, submitSettlement, submitTx, verifyNow, type P2pChatOffer,
} from '@/lib/usdt';

/**
 * A USDT offer card in the chat room. It is the whole deal: accept with the
 * address, pay, send, txid, chain check. No other page and no escrow.
 */
const CTA =
  'w-full h-12 rounded-2xl text-[15px] font-bold flex items-center justify-center gap-2 '
  + 'active:scale-[0.99] transition disabled:opacity-50 bg-solid text-onbrand shadow-float';

const INPUT =
  'w-full h-11 rounded-xl bg-surface2 text-fg ring-1 ring-hairline/[0.06] px-3 '
  + 'text-[13px] outline-none focus:ring-accent/40';

const PILL: Record<string, { text: string; cls: string }> = {
  pending: { text: 'Open offer', cls: 'bg-surface2 text-muted' },
  accepted: { text: 'Accepted', cls: 'bg-accent/12 text-accent' },
  details_submitted: { text: 'Address sent', cls: 'bg-accent/12 text-accent' },
  verifying: { text: 'Checking', cls: 'bg-accent/12 text-accent' },
  verified: { text: 'Complete ✓', cls: 'bg-accent/12 text-accent' },
  failed: { text: 'Check failed', cls: 'bg-danger/[var(--status-tint)] text-danger' },
  cancelled: { text: 'Cancelled', cls: 'bg-surface2 text-muted' },
  expired: { text: 'Expired', cls: 'bg-surface2 text-muted' },
};

export default function UsdtChatCard({
  offer, me, peerName, onChanged,
}: {
  offer: P2pChatOffer;
  me: string;
  peerName?: string | null;
  onChanged: () => void | Promise<void>;
}) {
  const { push } = useToast();
  const isSeller = offer.seller_id === me;
  const other = peerName || (isSeller ? 'the buyer' : 'the seller');

  const [network, setNetwork] = useState<UsdtNetwork>((offer.network ?? 'trc20') as UsdtNetwork);
  const [address, setAddress] = useState(offer.address ?? '');
  const [birrRef, setBirrRef] = useState('');
  const [txid, setTxid] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // A verifying offer updates itself, so the buyer sees the result too.
  useEffect(() => {
    if (offer.status !== 'verifying') return;
    const id = window.setInterval(() => { void onChanged(); }, 10000);
    return () => window.clearInterval(id);
  }, [offer.status, onChanged]);

  const addressOk = isValidUsdtAddress(network, address);
  const txidOk = isValidTxHash((offer.network ?? network) as UsdtNetwork, txid);

  const sendAddress = async (accept: boolean) => {
    setError(null);
    setBusy(accept ? 'accept' : 'address');
    try {
      if (accept) {
        const a = await acceptOffer(offer.id, birrRef);
        if (a?.error) { setError(a.error); return; }
      }
      const s = await submitSettlement({
        offerId: offer.id, usdtAmount: offer.usdt_amount, network, address,
      });
      if (s?.error) { setError(s.error); return; }
      push(accept ? 'Offer accepted. The seller has your address.' : 'Address sent to the seller', 'success');
      await onChanged();
    } finally {
      setBusy(null);
    }
  };

  const sendTx = async () => {
    setError(null);
    setBusy('tx');
    try {
      const res = await submitTx(offer.id, txid);
      if (res?.error) { setError(res.error); return; }
      const check = res.submission_id ? await verifyNow(res.submission_id) : null;
      if (check?.error) setError(check.error);
      else if (check?.status === 'verified') push('Transfer verified on chain', 'success');
      else push('Checking the chain now. The card updates by itself.', 'success');
      setTxid('');
      await onChanged();
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy('cancel');
    try {
      const res = await cancelOffer(offer.id, 'Cancelled in the chat');
      if (res?.error) { setError(res.error); return; }
      push('Offer cancelled', 'success');
      await onChanged();
    } finally {
      setBusy(null);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      push('Copy failed. Select the address and copy it.', 'error');
    }
  };

  const pill = PILL[offer.status] ?? PILL.pending;
  const done = offer.status === 'verified';
  const closed = offer.status === 'cancelled' || offer.status === 'expired';
  const needsAddress = isSeller
    ? false
    : offer.status === 'pending' || (offer.status === 'accepted' && !offer.address);
  const canCancel = !done && !closed && offer.status !== 'verifying';

  const addressBlock = offer.address ? (
    <div className="mt-3 rounded-2xl bg-surface2/70 ring-1 ring-hairline/[0.06] p-3">
      <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted">
        {USDT_NETWORKS[(offer.network ?? 'trc20') as UsdtNetwork].name} address for {offer.settlement_amount ?? offer.usdt_amount} USDT
      </p>
      <p className="mt-1 text-[12px] font-mono break-all text-fg">{offer.address}</p>
      <button
        type="button"
        onClick={() => void copy(offer.address as string)}
        className="mt-2 h-9 px-3 rounded-full bg-surface text-[11px] font-bold ring-1 ring-hairline/[0.07] flex items-center gap-1.5 active:scale-95"
      >
        {copied ? <Check size={13} className="text-accent" /> : <Copy size={13} />}
        {copied ? 'Copied' : 'Copy address'}
      </button>
    </div>
  ) : null;

  return (
    <div className="mx-auto max-w-3xl px-3 pt-2">
      <div className={`rounded-[22px] bg-surface ring-1 p-4 shadow-soft sheet-in ${
        offer.status === 'failed' ? 'ring-danger/30' : 'ring-hairline/[0.08]'
      }`}>
        {/* price and status */}
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-accent/12 text-accent flex items-center justify-center text-[15px] font-extrabold shrink-0">
            U
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-extrabold tracking-tight text-fg truncate">
              USDT · {isSeller ? 'you sell' : 'you buy'}
            </p>
            <span className={`mt-0.5 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-bold ${pill.cls}`}>
              {pill.text}
            </span>
          </div>
          <p className="text-[15px] font-extrabold text-fg tabular-nums leading-tight shrink-0 text-right">
            {offer.usdt_amount} USDT
            <span className="block text-[11px] font-bold text-muted">{birr(offer.etb_total)}</span>
          </p>
        </div>

        <div className="my-3.5 h-px bg-hairline/[0.07]" />

        {done && (
          <>
            <p className="text-[16.5px] font-extrabold text-accent flex items-center gap-2">
              <Check size={16} strokeWidth={3.5} /> Deal complete
            </p>
            <p className="mt-1 text-[12.5px] text-muted">
              The USDT transfer was verified on chain. Both sides are complete.
            </p>
          </>
        )}

        {closed && (
          <p className="text-[13px] font-semibold text-muted">
            This offer is {offer.status}. No money moved.
          </p>
        )}

        {offer.status === 'failed' && (
          <>
            <p className="text-[16px] font-extrabold text-danger flex items-center gap-2">
              <ShieldAlert size={16} /> Check failed
            </p>
            <p className="mt-1 text-[12.5px] text-muted">
              {offer.tx_reason || offer.failure_reason || 'The transfer could not be verified.'}
            </p>
          </>
        )}

        {/* buyer: accept and give the address */}
        {needsAddress && (
          <>
            <p className="text-[16px] font-extrabold text-fg">
              {offer.status === 'pending'
                ? `Accept · ${birr(offer.etb_total)}`
                : 'Send your USDT address'}
            </p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              {offer.status === 'pending'
                ? `Pay ${birr(offer.etb_total)} to ${other} first. Then enter the address where the USDT must go. The seller gets "send" at once.`
                : `Enter the network and the address. ${other} sends ${offer.usdt_amount} USDT there.`}
            </p>

            <div className="mt-3 grid grid-cols-2 gap-1.5">
              {NETWORK_ORDER.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setNetwork(n)}
                  className={`h-10 rounded-xl text-[12px] font-semibold border transition ${
                    network === n
                      ? 'border-accent bg-accent/10 text-fg'
                      : 'border-hairline/10 bg-surface2 text-muted'
                  }`}
                >
                  {USDT_NETWORKS[n].label}
                </button>
              ))}
            </div>

            <input
              value={address}
              onChange={(e) => { setAddress(e.target.value); setError(null); }}
              placeholder={USDT_NETWORKS[network].hint}
              spellCheck={false}
              className={`${INPUT} mt-2 font-mono`}
            />
            {address !== '' && !addressOk && (
              <p className="mt-1 px-1 text-[11px] text-danger">
                Not a {USDT_NETWORKS[network].label} address.
              </p>
            )}

            {offer.status === 'pending' && (
              <input
                value={birrRef}
                onChange={(e) => setBirrRef(e.target.value)}
                placeholder="Birr receipt number (optional)"
                className={`${INPUT} mt-2`}
              />
            )}

            <button
              type="button"
              onClick={() => void sendAddress(offer.status === 'pending')}
              disabled={!addressOk || !!busy}
              className={`${CTA} mt-2.5`}
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
              {offer.status === 'pending' ? 'I paid — accept offer' : 'Send my address'}
            </button>
          </>
        )}

        {/* seller: steps */}
        {isSeller && offer.status === 'pending' && (
          <>
            <p className="text-[16px] font-extrabold text-fg">Waiting for the buyer</p>
            <p className="mt-1 text-[12.5px] text-muted">
              {other} accepts and gives the address. Then you send {offer.usdt_amount} USDT there.
            </p>
          </>
        )}

        {isSeller && offer.status === 'accepted' && !offer.address && (
          <>
            <p className="text-[16px] font-extrabold text-fg">Offer accepted</p>
            <p className="mt-1 text-[12.5px] text-muted">
              {other} accepted. Waiting for the USDT address.
            </p>
          </>
        )}

        {isSeller && offer.address && offer.status !== 'verified' && offer.status !== 'cancelled' && offer.status !== 'expired' && (
          <>
            <p className="text-[16px] font-extrabold text-fg">
              Offer accepted — send {offer.settlement_amount ?? offer.usdt_amount} USDT
            </p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              Use this network and this address only. A different network or address fails the check.
            </p>
            {addressBlock}

            {['details_submitted', 'verifying', 'failed'].includes(offer.status) && (
              <>
                <input
                  value={txid}
                  onChange={(e) => { setTxid(e.target.value); setError(null); }}
                  placeholder="Transaction id (tx hash)"
                  spellCheck={false}
                  className={`${INPUT} mt-2.5 font-mono`}
                />
                {txid !== '' && !txidOk && (
                  <p className="mt-1 px-1 text-[11px] text-danger">That is not a valid tx id.</p>
                )}
                <button
                  type="button"
                  onClick={() => void sendTx()}
                  disabled={!txidOk || !!busy}
                  className={`${CTA} mt-2.5`}
                >
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  Submit and verify
                </button>
              </>
            )}
          </>
        )}

        {/* buyer: the address and the wait */}
        {!isSeller && offer.address && offer.status !== 'verified' && !closed && (
          <>
            <p className="text-[16px] font-extrabold text-fg mt-3">Waiting for the seller to send</p>
            <p className="mt-1 text-[12.5px] text-muted">
              {other} sends {offer.settlement_amount ?? offer.usdt_amount} USDT to this address.
            </p>
            {addressBlock}
          </>
        )}

        {offer.status === 'verifying' && (
          <div className="mt-3 rounded-2xl bg-surface2/70 p-3">
            <p className="text-[13px] font-bold text-fg flex items-center gap-2">
              <Clock size={15} className="text-accent" /> Checking the chain
            </p>
            <p className="mt-1 text-[11.5px] text-muted">
              {offer.tx_reason || 'Reading the transaction. This can take a few minutes.'}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-[10.5px] text-muted">
              <RefreshCw size={11} /> The card checks again by itself.
            </p>
          </div>
        )}

        {offer.txid && !done && offer.status !== 'failed' && (
          <p className="mt-2 px-1 text-[10.5px] font-mono break-all text-muted">tx {offer.txid}</p>
        )}

        {error && (
          <p className="mt-2 px-1 text-[11.5px] leading-relaxed text-danger break-words">{error}</p>
        )}

        {canCancel && (
          <button
            type="button"
            onClick={() => void cancel()}
            disabled={!!busy}
            className="mt-2 w-full text-[11px] font-semibold text-muted py-1"
          >
            Cancel this offer
          </button>
        )}
      </div>
    </div>
  );
}
