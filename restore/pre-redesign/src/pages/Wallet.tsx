import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Wallet as WalletIcon, ArrowDownToLine, ArrowUpFromLine, Copy, Check, Clock, CheckCircle2, XCircle, Loader2, Send, Building2, Smartphone } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';

export default function Wallet() {
  const { user, profile, refreshProfile } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  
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
      const label = reason.startsWith('escrow hold')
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
    <div className="min-h-screen bg-ink-50">
      <Header desktopOnly />
      <header className="sticky lg:static top-0 bg-ink-50/80 backdrop-blur-xl z-20 safe-top border-b border-black/5">
        <div className="px-4 py-3 flex items-center gap-3 lg:max-w-5xl lg:mx-auto">
          <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-white shadow-sm flex items-center justify-center active:scale-95 transition">
            <ArrowLeft size={16} className="text-ink-900" />
          </button>
          <h1 className="font-bold text-[17px] tracking-tight">Wallet</h1>
        </div>
      </header>

      <div className="px-4 pb-28 pt-4 lg:max-w-5xl lg:mx-auto min-[1000px]:grid min-[1000px]:grid-cols-[400px_1fr] lg:gap-6 lg:items-start">
        <div className="lg:sticky lg:top-28">
          {/* Main Balance Card */}
          <div className="rounded-[32px] p-6 bg-gradient-to-br from-[#0a4d2c] to-[#178a49] text-white shadow-apple-lg relative overflow-hidden">
            <div className="absolute -top-10 -right-10 opacity-10"><WalletIcon size={140} /></div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-white/80">Available Balance</p>
            <p className="text-[40px] font-bold tracking-tighter mt-1 leading-none">{birr(spendable)}</p>
            
            <div className={`mt-6 pt-5 border-t border-white/20 grid ${escrow.incoming > 0 ? 'grid-cols-3' : 'grid-cols-2'} gap-3`}>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-white/70">Withdrawable</p>
                <p className="text-[16px] font-bold mt-1">{birr(withdrawable)}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-white/70">In Escrow (Locked)</p>
                <p className="text-[16px] font-bold mt-1">{birr(locked)}</p>
              </div>
              {escrow.incoming > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/70">Incoming Escrow</p>
                  <p className="text-[16px] font-bold mt-1">{birr(escrow.incoming)}</p>
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-3 gap-2 mt-4">
            <button onClick={() => setModal('deposit')} className="h-12 rounded-2xl bg-[#178a49] text-white text-[13px] font-semibold flex flex-col items-center justify-center gap-0.5 active:scale-95 transition shadow-sm">
              <ArrowDownToLine size={16} /> Top Up
            </button>
            <button onClick={() => setModal('send')} className="h-12 rounded-2xl bg-white text-[#178a49] shadow-sm text-[13px] font-semibold flex flex-col items-center justify-center gap-0.5 active:scale-95 transition border border-gray-200">
              <Send size={16} /> Send
            </button>
            <button onClick={() => { if (withdrawable < 10) return push('Min withdraw is 10 ETB', 'error'); setModal('withdraw'); }} className="h-12 rounded-2xl bg-white text-ink-900 shadow-sm text-[13px] font-semibold flex flex-col items-center justify-center gap-0.5 active:scale-95 transition border border-gray-200">
              <ArrowUpFromLine size={16} /> Withdraw
            </button>
          </div>

          <div className="mt-4 p-4 rounded-[24px] bg-white shadow-apple text-[12px] text-ink-600 leading-relaxed">
            <span className="font-bold text-ink-900">Info:</span> Funds in your Available Balance can be used for 1-Click Buys and Deals. Only refunded money goes to Withdrawable.
          </div>
        </div>

        {/* Transactions List */}
        <section className="mt-8 lg:mt-0">
          <h2 className="text-[18px] font-bold tracking-tight mb-3 px-1">Recent Activity</h2>
          {loading ? (
            <p className="mt-4 text-sm text-ink-500 px-1">Loading…</p>
          ) : activity.length === 0 ? (
            <div className="mt-4 bg-white rounded-[24px] shadow-apple py-12 text-center">
              <WalletIcon size={24} className="text-ink-300 mx-auto mb-2" />
              <p className="font-semibold text-[14px]">No transactions yet</p>
            </div>
          ) : (
            <div className="bg-white rounded-[28px] shadow-apple overflow-hidden lg:border lg:border-ink-900/[0.06]">
              {activity.map((r, i) => {
                const isIn = r.positive;
                return (
                  <div key={r.id} className={`p-4 ${i !== activity.length - 1 ? 'border-b border-ink-100' : ''}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${isIn ? 'bg-blue-50 text-blue-600' : 'bg-purple-50 text-purple-600'}`}>
                          {isIn ? <ArrowDownToLine size={18} /> : <ArrowUpFromLine size={18} />}
                        </div>
                        <div>
                          <p className="text-[15px] font-semibold text-ink-900 tracking-tight">{r.label}</p>
                          <p className="text-[11px] font-medium text-ink-400 mt-0.5">{new Date(r.created_at).toLocaleString()}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className={`text-[15px] font-bold tracking-tight ${isIn ? 'text-[#178a49]' : 'text-ink-900'}`}>
                          {isIn ? '+' : '−'}{birr(r.amount)}
                        </p>
                        {r.status && (
                          <div className="flex items-center justify-end gap-1 mt-0.5">
                            {r.status === 'completed' && <CheckCircle2 size={12} className="text-[#178a49]" />}
                            {r.status === 'rejected' && <XCircle size={12} className="text-red-500" />}
                            {r.status === 'pending' && <Clock size={12} className="text-amber-500" />}
                            <span className={`text-[10px] font-bold uppercase tracking-wider ${r.status === 'completed' ? 'text-[#178a49]' : r.status === 'rejected' ? 'text-red-500' : 'text-amber-500'}`}>{r.status}</span>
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
      {modal === 'withdraw' && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setModal('none')}><div className="bg-white p-6 rounded-2xl" onClick={e=>e.stopPropagation()}>Withdraw Logic Here</div></div>}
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm">
      <div className="relative w-full max-w-md bg-white rounded-t-[32px] sm:rounded-[32px] p-6 shadow-2xl animate-slide-up max-h-[92vh] overflow-y-auto">
        <h3 className="font-bold text-[20px] text-center mb-1">Top Up Wallet</h3>
        <p className="text-[13px] text-center text-gray-500 mb-4">
          {step === 'amount'
            ? 'Choose the amount and how you will pay.'
            : 'Send the exact amount, then verify with your reference.'}
        </p>

        {step === 'amount' ? (
          <>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <button onClick={() => setMethod('cbe')} className={`h-11 rounded-xl border text-[13px] font-bold flex items-center justify-center gap-1.5 transition ${method === 'cbe' ? 'border-[#178a49] bg-[#178a49]/10 text-[#178a49]' : 'border-gray-200 text-gray-600'}`}>
                <Building2 size={15} /> CBE
              </button>
              <button onClick={() => setMethod('telebirr')} className={`h-11 rounded-xl border text-[13px] font-bold flex items-center justify-center gap-1.5 transition ${method === 'telebirr' ? 'border-[#178a49] bg-[#178a49]/10 text-[#178a49]' : 'border-gray-200 text-gray-600'}`}>
                <Smartphone size={15} /> Telebirr
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 mb-3">
              {QUICK_TOPUP.map((q) => (
                <button key={q} onClick={() => setAmount(String(q))} className={`h-10 rounded-xl border text-[13px] font-bold transition ${Number(amount) === q ? 'border-[#178a49] bg-[#178a49]/10 text-[#178a49]' : 'border-gray-200 text-gray-600'}`}>
                  {q}
                </button>
              ))}
            </div>

            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Amount (ETB)"
              className="w-full h-12 px-4 rounded-xl bg-gray-50 border border-gray-200 focus:border-[#178a49] outline-none font-bold"
            />

            {error && <p className="mt-2 text-[12px] text-red-600">{error}</p>}

            <button disabled={busy} onClick={createTopup} className="w-full h-12 rounded-xl bg-[#178a49] text-white font-bold disabled:opacity-50 mt-3">
              {busy ? 'Preparing…' : 'Continue'}
            </button>
          </>
        ) : topup && (
          <>
            <div className="rounded-2xl bg-gradient-to-br from-[#0a4d2c] to-[#178a49] text-white p-4">
              <p className="text-[11px] font-bold uppercase tracking-widest text-white/70">Amount to send</p>
              <p className="text-[28px] font-bold leading-none mt-1">{birr(topup.amount)}</p>
              <p className="text-[11px] text-white/70 mt-2">
                Top up #{topup.id.slice(0, 8)} · {topup.method === 'telebirr' ? 'Telebirr' : 'CBE'}
              </p>
            </div>

            <div className="mt-3 bg-gray-50 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] text-gray-500">{topup.method === 'telebirr' ? 'Telebirr number' : 'CBE account'}</p>
                  <p className="text-[15px] font-bold font-mono text-gray-900 truncate">{topup.pay_to}</p>
                </div>
                <button onClick={() => copy(topup.pay_to, 'to')} className="shrink-0 w-9 h-9 rounded-xl bg-white flex items-center justify-center shadow-sm active:scale-95 transition">
                  {copied === 'to' ? <Check size={14} className="text-[#178a49]" /> : <Copy size={14} />}
                </button>
              </div>
              <div className="border-t border-gray-200" />
              <div>
                <p className="text-[11px] text-gray-500">Account name</p>
                <p className="text-[14px] font-bold text-gray-900">{topup.pay_to_name}</p>
              </div>
            </div>

            <div className="mt-3 flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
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
              className="w-full h-12 px-4 rounded-xl bg-gray-50 border border-gray-200 focus:border-[#178a49] outline-none font-mono text-sm mt-3"
            />

            {error && <p className="mt-2 text-[12px] text-red-600">{error}</p>}

            <button disabled={busy} onClick={verifyTopup} className="w-full h-12 rounded-xl bg-[#178a49] text-white font-bold disabled:opacity-50 mt-3">
              {busy ? 'Verifying...' : 'Verify & Top Up'}
            </button>
            <button onClick={() => { setStep('amount'); setError(null); }} className="w-full h-11 rounded-xl text-[13px] font-semibold text-gray-500 mt-1">
              Change amount or method
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function SendMoneyModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { push } = useToast();
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const n = Number(amount);
    if (!recipient.trim()) return push('Enter username or email', 'error');
    if (!n || n < 1) return push('Minimum amount is 1 ETB', 'error');
    
    setBusy(true);
    const { data, error } = await supabase.rpc('send_p2p_money', {
      p_recipient_input: recipient.trim(),
      p_amount: n,
      p_note: note.trim() || null
    });
    setBusy(false);

    if (error) return push(error.message, 'error');
    if (!data.success) return push(data.error || 'Transfer failed', 'error');
    
    push(`Sent ${n} ETB to ${data.receiver_name}!`, 'success');
    onDone();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm">
      <div className="relative w-full max-w-md bg-white rounded-t-[32px] sm:rounded-[32px] p-6 shadow-2xl animate-slide-up">
        <h3 className="font-bold text-[20px] text-center mb-5">Send Money</h3>
        <div className="space-y-3">
          <input value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="Recipient Username or Email" className="w-full h-12 px-4 rounded-xl bg-gray-50 border border-gray-200 focus:border-[#178a49] outline-none font-bold" />
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (ETB)" className="w-full h-12 px-4 rounded-xl bg-gray-50 border border-gray-200 focus:border-[#178a49] outline-none font-bold" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (Optional)" className="w-full h-12 px-4 rounded-xl bg-gray-50 border border-gray-200 focus:border-[#178a49] outline-none text-sm" />
          <button disabled={busy} onClick={submit} className="w-full h-12 rounded-xl bg-[#0a4d2c] text-white font-bold disabled:opacity-50 mt-2">
            {busy ? 'Sending...' : 'Send Money Now'}
          </button>
        </div>
      </div>
    </div>
  );
}
