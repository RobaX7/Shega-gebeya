import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Wallet as WalletIcon, ArrowDownToLine, ArrowUpFromLine, Copy, Check, Clock, CheckCircle2, XCircle, Loader2, Send, Building2, Smartphone } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr, formatMemberId } from '@/lib/utils';
import Avatar from '@/components/ui/Avatar';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { isVerifiedUser } from '@/lib/chat';
import { resolveAvatarSources } from '@/lib/profile';

export default function Wallet() {
  const { user, profile, refreshProfile } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const [params] = useSearchParams();
  
  const [requests, setRequests] = useState<any[]>([]);
  const [txs, setTxs] = useState<any[]>([]);
  const [escrow, setEscrow] = useState({ held: 0, incoming: 0 });
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<'none' | 'deposit' | 'withdraw' | 'send'>('none');

  const load = async () => {
    if (!user) return;
    setLoading(true);
    const [reqRes, txRes, escRes] = await Promise.all([
      supabase.from('wallet_requests').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50),
      supabase.from('wallet_transactions').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50),
      supabase.from('escrow_ledger').select('deal_id, buyer_id, seller_id, amount, action').or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`).limit(200),
    ]);
    setRequests((reqRes.data as any[]) ?? []);
    setTxs((txRes.data as any[]) ?? []);

    // Escrow comes from the ledger the deal flow writes, so the card can never
    // disagree with the money that is actually held.
    const rows = (escRes.data as any[]) ?? [];
    const settled = new Set(rows.filter((r) => r.action === 'release' || r.action === 'refund').map((r) => r.deal_id));
    let held = 0;
    let incoming = 0;
    for (const l of rows) {
      if (l.action !== 'lock' || settled.has(l.deal_id)) continue;
      if (l.buyer_id === user.id) held += Number(l.amount ?? 0);
      if (l.seller_id === user.id) incoming += Number(l.amount ?? 0);
    }
    setEscrow({ held, incoming });
    setLoading(false);
  };

  useEffect(() => { load(); }, [user]);

  // The wallet card on the profile deep-links straight into an action
  // (`/wallet?action=send`), so Send and Deposit are always one tap away.
  useEffect(() => {
    const action = params.get('action');
    if (action === 'send' || action === 'deposit') setModal(action);
  }, [params]);

  const spendable = Number(profile?.balance ?? 0);
  const withdrawable = Number((profile as any)?.withdrawable_balance ?? 0);
  const locked = Math.max(Number((profile as any)?.locked_balance ?? 0), escrow.held);

  type Activity = { id: string; created_at: string; label: string; amount: number; positive: boolean; status?: string | null };
  const activity: Activity[] = [
    ...requests.map((r) => ({
      id: `wr-${r.id}`,
      created_at: r.created_at,
      label: r.type === 'deposit' ? 'Deposit' : 'Withdrawal',
      amount: Number(r.amount ?? 0),
      positive: r.type === 'deposit',
      status: r.status as string | null,
    })),
    ...txs.map((t) => {
      const reason = String(t.reason ?? '').toLowerCase();
      const positive = t.type === 'credit' || t.type === 'refund';
      const p2pLabel = (prefix: string) => {
        // "p2p sent — @name — note" → "Sent to @name"
        const rest = String(t.reason ?? '').slice(prefix.length).trim();
        const who = rest.split(' — ')[0].trim();
        return `${prefix.includes('sent') ? 'Sent to' : 'Received from'} ${who}`.trim();
      };
      const label = reason.startsWith('p2p sent')
        ? p2pLabel('p2p sent — ')
        : reason.startsWith('p2p received')
          ? p2pLabel('p2p received — ')
          : reason.startsWith('escrow hold')
            ? 'Held in escrow'
            : reason.startsWith('escrow release')
              ? 'Escrow released'
              : reason.startsWith('escrow refund') || t.type === 'refund'
                ? 'Escrow refunded'
                : t.type === 'credit'
                  ? 'Wallet credit'
                  : t.type === 'purchase'
                    ? 'Payment'
                    : 'Wallet debit';
      return { id: `tx-${t.id}`, created_at: t.created_at, label, amount: Number(t.amount ?? 0), positive, status: null };
    }),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return (
    <div className="min-h-screen bg-canvas text-fg">
      <Header desktopOnly />
      <header className="sticky lg:static top-0 bg-canvas/85 backdrop-blur-xl z-20 safe-top border-b border-hairline/[0.07]">
        <div className="px-5 py-3 flex items-center gap-3 lg:max-w-5xl lg:mx-auto">
          <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-surface shadow-sm flex items-center justify-center active:scale-95 transition">
            <ArrowLeft size={16} className="text-fg" />
          </button>
          <h1 className="font-bold text-[17px] tracking-tight">Wallet</h1>
        </div>
      </header>

      <div className="nav-space px-5 pt-4 lg:max-w-5xl lg:mx-auto min-[1000px]:grid min-[1000px]:grid-cols-[400px_1fr] lg:gap-6 lg:items-start">
        <div className="lg:sticky lg:top-28">
          {/* Main Balance Card */}
          <div className="rounded-[32px] p-6 bg-solid text-onbrand shadow-apple-lg relative overflow-hidden">
            <div className="absolute -top-10 -right-10 opacity-10"><WalletIcon size={140} /></div>
            <p className="text-[11px] font-bold text-onbrand/80">Available Balance</p>
            <p className="text-[40px] font-bold tracking-tighter mt-1 leading-none">{birr(spendable)}</p>
            
            <div className={`mt-6 pt-5 border-t border-onbrand/20 grid ${escrow.incoming > 0 ? 'grid-cols-3' : 'grid-cols-2'} gap-3`}>
              <div>
                <p className="text-[10px] font-bold text-onbrand/70">Withdrawable</p>
                <p className="text-[16px] font-bold mt-1">{birr(withdrawable)}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-onbrand/70">In Escrow (Locked)</p>
                <p className="text-[16px] font-bold mt-1">{birr(locked)}</p>
              </div>
              {escrow.incoming > 0 && (
                <div>
                  <p className="text-[10px] font-bold text-onbrand/70">Incoming Escrow</p>
                  <p className="text-[16px] font-bold mt-1">{birr(escrow.incoming)}</p>
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons — every wallet action is visible here: Deposit,
              Send and Withdraw, all the same height so none reads as missing. */}
          <div className="grid grid-cols-3 gap-2 mt-4">
            <button
              type="button"
              onClick={() => setModal('deposit')}
              aria-label="Deposit money"
              className="h-[60px] rounded-2xl bg-solid text-onbrand text-[12.5px] font-semibold flex flex-col items-center justify-center gap-1 active:scale-95 transition shadow-sm"
            >
              <ArrowDownToLine size={17} /> Deposit
            </button>
            <button
              type="button"
              onClick={() => setModal('send')}
              aria-label="Send money"
              className="h-[60px] rounded-2xl bg-surface text-accent shadow-sm text-[12.5px] font-semibold flex flex-col items-center justify-center gap-1 active:scale-95 transition border border-hairline/10"
            >
              <Send size={17} /> Send
            </button>
            <button
              type="button"
              onClick={() => { if (withdrawable < 10) return push('Min withdraw is 10 ETB', 'error'); setModal('withdraw'); }}
              aria-label="Withdraw money"
              className="h-[60px] rounded-2xl bg-surface text-fg shadow-sm text-[12.5px] font-semibold flex flex-col items-center justify-center gap-1 active:scale-95 transition border border-hairline/10"
            >
              <ArrowUpFromLine size={17} /> Withdraw
            </button>
          </div>

          <div className="mt-4 p-4 rounded-[20px] bg-surface shadow-apple text-[12px] text-muted leading-relaxed">
            <span className="font-bold text-fg">Info:</span> Funds in your Available Balance can be used for 1-Click Buys and Deals. Only refunded money goes to Withdrawable.
          </div>
        </div>

        {/* Transactions List */}
        <section className="mt-8 lg:mt-0">
          <h2 className="text-[18px] font-bold tracking-tight mb-3 px-1">Recent Activity</h2>
          {loading ? (
            <p className="mt-4 text-sm text-muted px-1">Loading…</p>
          ) : activity.length === 0 ? (
            <div className="mt-4 bg-surface rounded-[20px] shadow-apple py-12 text-center">
              <WalletIcon size={24} className="text-faint mx-auto mb-2" />
              <p className="font-semibold text-[14px]">No transactions yet</p>
            </div>
          ) : (
            <div className="bg-surface rounded-[28px] shadow-apple overflow-hidden ">
              {activity.map((r, i) => {
                const isIn = r.positive;
                return (
                  <div key={r.id} className={`p-4 ${i !== activity.length - 1 ? 'border-b border-hairline/[0.07]' : ''}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${isIn ? 'bg-info/[var(--status-tint)] text-info' : 'bg-accent/12 text-accent'}`}>
                          {isIn ? <ArrowDownToLine size={18} /> : <ArrowUpFromLine size={18} />}
                        </div>
                        <div>
                          <p className="text-[15px] font-semibold text-fg tracking-tight">{r.label}</p>
                          <p className="text-[11px] font-medium text-faint mt-0.5">{new Date(r.created_at).toLocaleString()}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className={`text-[15px] font-bold tracking-tight ${isIn ? 'text-accent' : 'text-fg'}`}>
                          {isIn ? '+' : '−'}{birr(r.amount)}
                        </p>
                        {r.status && (
                          <div className="flex items-center justify-end gap-1 mt-0.5">
                            {r.status === 'completed' && <CheckCircle2 size={12} className="text-accent" />}
                            {r.status === 'rejected' && <XCircle size={12} className="text-danger" />}
                            {r.status === 'pending' && <Clock size={12} className="text-warn" />}
                            <span className={`text-[10px] font-bold ${r.status === 'completed' ? 'text-accent' : r.status === 'rejected' ? 'text-danger' : 'text-warn'}`}>{r.status}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {modal === 'deposit' && <AutoDepositModal onClose={() => setModal('none')} onDone={() => { setModal('none'); refreshProfile(); load(); }} />}
      {modal === 'send' && <SendMoneyModal onClose={() => setModal('none')} onDone={() => { setModal('none'); refreshProfile(); load(); }} />}
      {modal === 'withdraw' && <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/55" onClick={() => setModal('none')}><div className="bg-surface p-6 rounded-2xl" onClick={e=>e.stopPropagation()}>Withdraw Logic Here</div></div>}
    </div>
  );
}

// MODALS (AutoDeposit & SendMoney remain exactly the same as previous message)
type Topup = {
  id: string;
  amount: number;
  method: 'cbe' | 'telebirr';
  status: string;
  pay_to: string;
  pay_to_name: string;
  created_at: string;
  expires_at: string;
};

const QUICK_TOPUP = [50, 100, 200, 500, 1000];

function AutoDepositModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { push } = useToast();
  const [step, setStep] = useState<'amount' | 'pay'>('amount');
  const [method, setMethod] = useState<'cbe' | 'telebirr'>('cbe');
  const [amount, setAmount] = useState('');
  const [topup, setTopup] = useState<Topup | null>(null);
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      push('Copy failed', 'error');
    }
  };

  const createTopup = async () => {
    const n = Number(amount);
    if (!n || n < 10) return push('Minimum top up is 10 ETB', 'error');
    setError(null);
    setBusy(true);
    const { data, error: invokeErr } = await supabase.functions.invoke('wallet-deposit-verify', {
      body: { action: 'create', amount: n, method },
    });
    setBusy(false);
    if (invokeErr) return setError(invokeErr.message);
    const res = data as any;
    if (!res?.ok || !res?.topup) return setError(res?.reason || res?.error || 'Could not start the top up');
    setTopup(res.topup as Topup);
    setReference('');
    setStep('pay');
  };

  const verifyTopup = async () => {
    if (!topup) return;
    const ref = reference.trim();
    if (topup.method === 'cbe' && ref.length < 10) return setError('Paste the full CBE receipt link');
    if (topup.method === 'telebirr' && ref.length < 6) return setError('Enter the Telebirr transaction ID');
    setError(null);
    setBusy(true);
    const { data, error: invokeErr } = await supabase.functions.invoke('wallet-deposit-verify', {
      body: { action: 'verify', topup_id: topup.id, reference: ref },
    });
    setBusy(false);
    if (invokeErr) return setError(invokeErr.message);
    const res = data as any;
    if (!res?.ok) return setError(res?.reason || res?.error || 'Verification failed');
    push(`Top up of ${birr(Number(res.amount ?? topup.amount))} added!`, 'success');
    onDone();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-scrim/55 backdrop-blur-sm">
      <div className="relative w-full max-w-md bg-surface rounded-t-[32px] sm:rounded-[32px] p-6 shadow-2xl animate-slide-up max-h-[92vh] overflow-y-auto">
        <h3 className="font-bold text-[20px] text-center mb-1">Deposit to Wallet</h3>
        <p className="text-[13px] text-center text-muted mb-4">
          {step === 'amount'
            ? 'Choose the amount and how you will pay.'
            : 'Send the exact amount, then verify with your reference.'}
        </p>

        {step === 'amount' ? (
          <>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <button onClick={() => setMethod('cbe')} className={`h-11 rounded-xl border text-[13px] font-bold flex items-center justify-center gap-1.5 transition ${method === 'cbe' ? 'border-accent bg-accent/10 text-accent' : 'border-hairline/10 text-muted'}`}>
                <Building2 size={15} /> CBE
              </button>
              <button onClick={() => setMethod('telebirr')} className={`h-11 rounded-xl border text-[13px] font-bold flex items-center justify-center gap-1.5 transition ${method === 'telebirr' ? 'border-accent bg-accent/10 text-accent' : 'border-hairline/10 text-muted'}`}>
                <Smartphone size={15} /> Telebirr
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 mb-3">
              {QUICK_TOPUP.map((q) => (
                <button key={q} onClick={() => setAmount(String(q))} className={`h-10 rounded-xl border text-[13px] font-bold transition ${Number(amount) === q ? 'border-accent bg-accent/10 text-accent' : 'border-hairline/10 text-muted'}`}>
                  {q}
                </button>
              ))}
            </div>

            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Amount (ETB)"
              className="w-full h-12 px-5 rounded-xl bg-surface2 border border-hairline/10 focus:border-accent outline-none font-bold"
            />

            {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}

            <button disabled={busy} onClick={createTopup} className="w-full h-12 rounded-xl bg-solid text-onbrand font-bold disabled:opacity-50 mt-3">
              {busy ? 'Preparing…' : 'Continue'}
            </button>
          </>
        ) : topup && (
          <>
            <div className="rounded-2xl bg-solid text-onbrand p-4">
              <p className="text-[11px] font-bold text-onbrand/70">Amount to send</p>
              <p className="text-[28px] font-bold leading-none mt-1">{birr(topup.amount)}</p>
              <p className="text-[11px] text-onbrand/70 mt-2">
                Top up #{topup.id.slice(0, 8)} · {topup.method === 'telebirr' ? 'Telebirr' : 'CBE'}
              </p>
            </div>

            <div className="mt-3 bg-surface2 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] text-muted">{topup.method === 'telebirr' ? 'Telebirr number' : 'CBE account'}</p>
                  <p className="text-[15px] font-bold font-mono text-fg truncate">{topup.pay_to}</p>
                </div>
                <button onClick={() => copy(topup.pay_to, 'to')} className="shrink-0 w-9 h-9 rounded-xl bg-surface flex items-center justify-center shadow-sm active:scale-95 transition">
                  {copied === 'to' ? <Check size={14} className="text-accent" /> : <Copy size={14} />}
                </button>
              </div>
              <div className="border-t border-hairline/10" />
              <div>
                <p className="text-[11px] text-muted">Account name</p>
                <p className="text-[14px] font-bold text-fg">{topup.pay_to_name}</p>
              </div>
            </div>

            <div className="mt-3 flex items-start gap-2 p-3 rounded-xl bg-warn/[var(--status-tint)] ring-1 ring-warn/[var(--status-ring)] text-warn text-[11px]">
              <Clock size={14} className="shrink-0 mt-0.5" />
              <p>
                Send the exact amount. This top up is valid until {new Date(topup.expires_at).toLocaleTimeString()}, then paste the{' '}
                {topup.method === 'telebirr' ? 'transaction ID' : 'CBE receipt link'} below.
              </p>
            </div>

            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder={topup.method === 'cbe' ? 'Paste CBE Receipt Link (https://mbreciept...)' : 'Telebirr transaction ID (e.g. DIO13ITXCV)'}
              className="w-full h-12 px-5 rounded-xl bg-surface2 border border-hairline/10 focus:border-accent outline-none font-mono text-sm mt-3"
            />

            {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}

            <button disabled={busy} onClick={verifyTopup} className="w-full h-12 rounded-xl bg-solid text-onbrand font-bold disabled:opacity-50 mt-3">
              {busy ? 'Verifying...' : 'Verify & Top Up'}
            </button>
            <button onClick={() => { setStep('amount'); setError(null); }} className="w-full h-11 rounded-xl text-[13px] font-semibold text-muted mt-1">
              Change amount or method
            </button>
          </>
        )}
      </div>
    </div>
  );
}

type TransferRecipient = {
  id: string;
  full_name: string | null;
  username: string | null;
  member_id: string | null;
  avatar_url: string | null;
  is_self?: boolean;
  is_verified?: boolean;
};

/**
 * Send Money — two steps, never a fake success.
 *
 * Step 1 looks the recipient up on the server and shows nothing else.
 * Step 2 is a confirmation screen with who they are (name, @username, Shega
 * ID), the exact amount and a one-time request id. Only after the second tap
 * does the atomic `send_p2p_money` RPC move money; "Sent" is shown only when
 * that call returns success, which it does only after both balances really
 * changed.
 */
function SendMoneyModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { push } = useToast();
  const { profile } = useAuth();
  const [step, setStep] = useState<'details' | 'confirm'>('details');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [to, setTo] = useState<TransferRecipient | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [avatarFallback, setAvatarFallback] = useState<string | null>(null);
  // One id per confirmation. A double tap replays it and the server returns
  // the same receipt instead of taking the money twice.
  const [requestId, setRequestId] = useState('');

  const spendable = Number(profile?.balance ?? 0);
  const n = Number(amount);

  const lookup = async () => {
    setError(null);
    if (!recipient.trim()) return setError('Enter the username, email or Shega ID');
    if (!n || n < 1) return setError('Enter an amount of at least 1 ETB');
    if (n > spendable) {
      return setError(`That is more than your available balance (${birr(spendable)})`);
    }

    setBusy(true);
    const { data, error: rpcError } = await supabase.rpc('resolve_transfer_recipient', {
      p_input: recipient.trim(),
    });
    setBusy(false);
    if (rpcError) return setError(rpcError.message);

    const res = data as (TransferRecipient & { found?: boolean; error?: string }) | null;
    if (!res?.found) {
      return setError(res?.error || 'No Shega account matches that username, email or ID');
    }
    if (res.is_self) return setError('You cannot send money to yourself');

    setTo(res);
    setAvatar(null);
    setAvatarFallback(null);
    setRequestId(
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`
    );
    setStep('confirm');
    if (res.avatar_url) {
      void resolveAvatarSources(res.avatar_url).then(({ src, fallbackSrc }) => {
        if (src) setAvatar(src);
        if (fallbackSrc) setAvatarFallback(fallbackSrc);
      });
    }
  };

  const confirm = async () => {
    if (!to || busy) return;
    setError(null);
    setBusy(true);
    const { data, error: rpcError } = await supabase.rpc('send_p2p_money', {
      p_recipient_input: recipient.trim(),
      p_amount: n,
      p_note: note.trim() || null,
      p_request_id: requestId || null,
    });
    setBusy(false);

    if (rpcError) {
      // A database that has not had the transfer migration applied yet must say
      // so plainly instead of failing silently or claiming a send.
      const missing = rpcError.code === 'PGRST202' || rpcError.code === '42883';
      console.error('[transfer] rpc failed', rpcError);
      return setError(
        missing
          ? 'Transfers are temporarily unavailable. No money was sent.'
          : rpcError.message
      );
    }
    const res = data as {
      success?: boolean;
      error?: string;
      amount?: number;
      receiver_name?: string;
      receiver_username?: string | null;
    } | null;

    if (!res?.success) {
      return setError(res?.error || 'The transfer did not go through. No money was sent.');
    }

    const label = res.receiver_username
      ? `@${res.receiver_username}`
      : res.receiver_name || to.full_name || 'the recipient';
    push(`Sent ${birr(Number(res.amount ?? n))} to ${label}`, 'success');
    onDone();
  };

  const backToDetails = () => {
    if (busy) return;
    setError(null);
    setStep('details');
    setTo(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-scrim/55 backdrop-blur-sm">
      {/* Scrolls on a short screen so the Send button is never pushed off the
          bottom of the sheet. */}
      <div className="relative w-full max-w-md bg-surface rounded-t-[32px] sm:rounded-[32px] p-6 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] shadow-2xl animate-slide-up max-h-[92vh] overflow-y-auto overscroll-contain">
        {step === 'details' ? (
          <>
            <h3 className="font-bold text-[20px] text-center mb-1">Send Money</h3>
            <p className="text-[12.5px] text-center text-muted mb-4">
              You will see who receives it before anything is sent.
            </p>
            <div className="space-y-3">
              <input
                value={recipient}
                onChange={(e) => { setRecipient(e.target.value); setError(null); }}
                placeholder="Username, email or Shega ID"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full h-12 px-5 rounded-xl bg-surface2 border border-hairline/10 focus:border-accent outline-none font-bold"
              />
              <input
                type="number"
                inputMode="decimal"
                value={amount}
                onChange={(e) => { setAmount(e.target.value); setError(null); }}
                placeholder="Amount (ETB)"
                className="w-full h-12 px-5 rounded-xl bg-surface2 border border-hairline/10 focus:border-accent outline-none font-bold"
              />
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note (optional)"
                maxLength={120}
                className="w-full h-12 px-5 rounded-xl bg-surface2 border border-hairline/10 focus:border-accent outline-none text-sm"
              />
              <p className="text-[11.5px] text-muted px-1">
                Available balance: <span className="font-semibold text-fg">{birr(spendable)}</span>
              </p>
              {error && <p className="text-[12px] text-danger">{error}</p>}
              <button
                disabled={busy}
                onClick={lookup}
                className="w-full h-12 rounded-xl bg-solid text-onbrand font-bold disabled:opacity-50 mt-2 flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : null}
                {busy ? 'Checking…' : 'Continue'}
              </button>
              <button
                disabled={busy}
                onClick={onClose}
                className="w-full h-11 rounded-xl text-[13px] font-semibold text-muted disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </>
        ) : to && (
          <>
            <h3 className="font-bold text-[20px] text-center mb-1">Confirm transfer</h3>
            <p className="text-[12.5px] text-center text-muted mb-4">Check the recipient before you send.</p>

            <div className="rounded-[22px] bg-surface2 p-4 flex items-center gap-3">
              <Avatar
                src={avatar}
                fallbackSrc={avatarFallback}
                name={to.full_name}
                size={52}
                ring
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[15.5px] font-bold text-fg">
                  <span className="truncate">{to.full_name || 'Shega user'}</span>
                  {(to.is_verified || isVerifiedUser(to.username)) && <VerifiedBadge size={15} />}
                </p>
                {to.username && (
                  <p className="text-[12.5px] text-muted truncate">@{to.username}</p>
                )}
                {to.member_id && (
                  <p className="text-[11px] text-faint tnum mt-0.5">ID {formatMemberId(to.member_id)}</p>
                )}
              </div>
            </div>

            <div className="mt-3 rounded-[22px] bg-surface2 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-muted">Amount</span>
                <span className="font-bold text-fg tnum">{birr(n)}</span>
              </div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-muted">Fee</span>
                <span className="font-bold text-fg tnum">{birr(0)}</span>
              </div>
              {note.trim() && (
                <div className="flex items-start justify-between gap-4 text-[13px]">
                  <span className="text-muted shrink-0">Note</span>
                  <span className="font-medium text-fg text-right break-words">{note.trim()}</span>
                </div>
              )}
              <div className="border-t border-hairline/10" />
              <div className="flex items-center justify-between text-[14px]">
                <span className="font-semibold text-fg">Total</span>
                <span className="font-bold text-fg tnum">{birr(n)}</span>
              </div>
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="text-muted">Balance after</span>
                <span className="text-muted tnum">{birr(Math.max(spendable - n, 0))}</span>
              </div>
            </div>

            <p className="mt-3 text-[11.5px] leading-relaxed text-warn px-1">
              Money is sent immediately and cannot be reversed. Only continue if you know this person.
            </p>

            {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}

            <button
              disabled={busy}
              onClick={confirm}
              className="w-full h-12 rounded-xl bg-solid text-onbrand font-bold disabled:opacity-50 mt-3 flex items-center justify-center gap-2"
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              {busy ? 'Sending…' : `Confirm & send ${birr(n)}`}
            </button>
            <button
              disabled={busy}
              onClick={backToDetails}
              className="w-full h-11 rounded-xl text-[13px] font-semibold text-muted disabled:opacity-50 mt-1"
            >
              Edit details
            </button>
          </>
        )}
      </div>
    </div>
  );
}
