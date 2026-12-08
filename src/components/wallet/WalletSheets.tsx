import { useState } from 'react';
import {
  ArrowUpFromLine, Building2, Check, Clock, Copy, Loader2, Send, Smartphone,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr, formatMemberId } from '@/lib/utils';
import { isVerifiedUser } from '@/lib/chat';
import { resolveAvatarSources } from '@/lib/profile';
import Avatar from '@/components/ui/Avatar';
import VerifiedBadge from '@/components/ui/VerifiedBadge';

type SheetProps = { onClose: () => void; onDone: () => void };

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

export function AutoDepositModal({ onClose, onDone }: SheetProps) {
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
export function SendMoneyModal({ onClose, onDone }: SheetProps) {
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

/**
 * Withdraw — files a payout request against the same `withdrawals` table the
 * admin reviews, so the money leaves only after a human approves it.
 */
export function WithdrawSheet({ onClose, onDone }: SheetProps) {
  const { user, profile } = useAuth();
  const { push } = useToast();
  const withdrawable = Number((profile as any)?.withdrawable_balance ?? 0);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('telebirr');
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Number(amount);

  const submit = async () => {
    setError(null);
    if (!n || n < 50) return setError('Minimum withdrawal is 50 ETB');
    if (n > withdrawable) return setError(`That is more than your withdrawable balance (${birr(withdrawable)})`);
    if (account.trim().length < 5) return setError('Enter the account number or phone to pay out to');
    if (!user) return setError('Sign in again to request a withdrawal');

    setBusy(true);
    const { error: insertError } = await supabase.from('withdrawals').insert({
      seller_id: user.id,
      amount: n,
      account_type: method,
      account_number: account.trim(),
    });
    setBusy(false);
    if (insertError) return setError(insertError.message);

    push(`Withdrawal request for ${birr(n)} submitted`, 'success');
    onDone();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-scrim/55 backdrop-blur-sm">
      <div className="relative w-full max-w-md bg-surface rounded-t-[32px] sm:rounded-[32px] p-6 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] shadow-2xl animate-slide-up max-h-[92vh] overflow-y-auto overscroll-contain">
        <h3 className="font-bold text-[20px] text-center mb-1">Withdraw money</h3>
        <p className="text-[12.5px] text-center text-muted mb-4">
          Requests are reviewed and paid out within 24–48 hours.
        </p>

        <div className="rounded-[22px] bg-surface2 p-4">
          <p className="text-[11px] font-semibold text-muted">Withdrawable</p>
          <p className="tnum mt-1 text-[26px] font-bold leading-none text-fg">{birr(withdrawable)}</p>
          <p className="mt-1.5 text-[11px] text-muted">Only refunded money can be withdrawn.</p>
        </div>

        <div className="mt-3 space-y-3">
          <input
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => { setAmount(e.target.value); setError(null); }}
            placeholder="Amount (ETB, min 50)"
            className="w-full h-12 px-5 rounded-xl bg-surface2 border border-hairline/10 focus:border-accent outline-none font-bold"
          />

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setMethod('telebirr')}
              className={`h-11 rounded-xl border text-[13px] font-bold flex items-center justify-center gap-1.5 transition ${method === 'telebirr' ? 'border-accent bg-accent/10 text-accent' : 'border-hairline/10 text-muted'}`}
            >
              <Smartphone size={15} /> Telebirr
            </button>
            <button
              onClick={() => setMethod('cbe')}
              className={`h-11 rounded-xl border text-[13px] font-bold flex items-center justify-center gap-1.5 transition ${method === 'cbe' ? 'border-accent bg-accent/10 text-accent' : 'border-hairline/10 text-muted'}`}
            >
              <Building2 size={15} /> Bank
            </button>
          </div>

          <input
            value={account}
            onChange={(e) => { setAccount(e.target.value); setError(null); }}
            placeholder={method === 'telebirr' ? 'Telebirr number' : 'Bank account number'}
            inputMode={method === 'telebirr' ? 'tel' : 'numeric'}
            className="w-full h-12 px-5 rounded-xl bg-surface2 border border-hairline/10 focus:border-accent outline-none font-bold"
          />

          {error && <p className="text-[12px] text-danger">{error}</p>}

          <button
            disabled={busy}
            onClick={submit}
            className="w-full h-12 rounded-xl bg-solid text-onbrand font-bold disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <ArrowUpFromLine size={15} />}
            {busy ? 'Submitting…' : 'Request withdrawal'}
          </button>
          <button
            disabled={busy}
            onClick={onClose}
            className="w-full h-11 rounded-xl text-[13px] font-semibold text-muted disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
