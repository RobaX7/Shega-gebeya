import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Wallet as WalletIcon, ArrowDownToLine, ArrowUpFromLine,
  Copy, Check, Clock, CheckCircle2, XCircle, Loader2
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';
import type { PaymentMethod } from '@/lib/types';

interface WalletRequest {
  id: string;
  type: 'deposit' | 'withdraw';
  amount: number;
  method: string;
  phone: string | null;
  txn_id: string | null;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'completed';
  admin_note: string | null;
  created_at: string;
}

type Modal = 'none' | 'deposit' | 'withdraw';

export default function Wallet() {
  const { user, profile, refreshProfile } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const [requests, setRequests] = useState<WalletRequest[]>([]);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<Modal>('none');

  const load = async () => {
    if (!user) return;
    setLoading(true);
    const [{ data: reqs }, { data: pm }] = await Promise.all([
      supabase.from('wallet_requests').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50),
      supabase.from('payment_methods').select('*').eq('is_active', true).order('position').limit(1).maybeSingle()
    ]);
    setRequests((reqs as WalletRequest[]) ?? []);
    setMethod(pm);
    setLoading(false);
  };

  useEffect(() => { load(); }, [user]);

  const spendable = Number(profile?.balance ?? 0);
  const withdrawable = Number((profile as any)?.withdrawable_balance ?? 0);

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
        <div className="rounded-[32px] p-6 bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-apple-lg relative overflow-hidden">
          <div className="absolute -top-10 -right-10 opacity-10">
            <WalletIcon size={140} />
          </div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-white/80">Total Balance</p>
          <p className="text-[40px] font-bold tracking-tighter mt-1 leading-none">{birr(spendable)}</p>
          
          <div className="mt-6 pt-5 border-t border-white/20 grid grid-cols-2 gap-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/70">Spendable</p>
              <p className="text-[16px] font-bold mt-1">{birr(spendable)}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/70">Withdrawable</p>
              <p className="text-[16px] font-bold mt-1">{birr(withdrawable)}</p>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-3 mt-4">
          <button onClick={() => setModal('deposit')} className="h-12 rounded-full bg-ink-900 lg:bg-brand-600 text-white text-[14px] font-semibold flex items-center justify-center gap-2 active:scale-95 transition shadow-md">
            <ArrowDownToLine size={16} /> Deposit
          </button>
          <button onClick={() => {
            if (withdrawable < 10) return push('You can only withdraw refunded money (min 10 ETB)', 'error');
            setModal('withdraw');
          }} className="h-12 rounded-full bg-white lg:bg-blue-600 text-ink-900 lg:text-white shadow-apple text-[14px] font-semibold flex items-center justify-center gap-2 active:scale-95 transition">
            <ArrowUpFromLine size={16} /> Withdraw
          </button>
        </div>

        {/* Info Banner */}
        <div className="mt-4 p-4 rounded-[24px] bg-white lg:bg-amber-50 lg:border lg:border-amber-100 shadow-apple text-[12px] text-ink-600 leading-relaxed">
          <span className="font-bold text-ink-900">How it works:</span> Deposits fund your spendable balance. Only money from <span className="italic">refunds</span> can be withdrawn back to Telebirr.
        </div>
        </div>

        {/* Transactions List (Apple Style) */}
        <section className="mt-8 lg:mt-0">
          <h2 className="text-[18px] font-bold tracking-tight mb-3 px-1">Transactions</h2>

          {loading ? (
            <p className="mt-4 text-sm text-ink-500 px-1">Loading…</p>
          ) : requests.length === 0 ? (
            <div className="mt-4 bg-white rounded-[24px] shadow-apple py-12 text-center">
              <WalletIcon size={24} className="text-ink-300 mx-auto mb-2" />
              <p className="font-semibold text-[14px]">No transactions yet</p>
            </div>
          ) : (
            <div className="bg-white rounded-[28px] shadow-apple overflow-hidden lg:border lg:border-ink-900/[0.06]">
              {requests.map((r, i) => {
                const isDeposit = r.type === 'deposit';
                return (
                  <div key={r.id} className={`p-4 ${i !== requests.length - 1 ? 'border-b border-ink-100' : ''}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${isDeposit ? 'bg-ink-50 lg:bg-blue-50 text-ink-900 lg:text-blue-600' : 'bg-brand-50 lg:bg-purple-50 text-brand-600 lg:text-purple-600'}`}>
                          {isDeposit ? <ArrowDownToLine size={18} /> : <ArrowUpFromLine size={18} />}
                        </div>
                        <div>
                          <p className="text-[15px] font-semibold text-ink-900 tracking-tight">{isDeposit ? 'Deposit' : 'Withdrawal'}</p>
                          <p className="text-[11px] font-medium text-ink-400 mt-0.5">{new Date(r.created_at).toLocaleString()}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className={`text-[15px] font-bold tracking-tight ${isDeposit ? 'text-ink-900' : 'text-brand-600'}`}>
                          {isDeposit ? '+' : '−'}{birr(r.amount)}
                        </p>
                        <div className="flex items-center justify-end gap-1 mt-0.5">
                          {r.status === 'completed' && <CheckCircle2 size={12} className="text-brand-500" />}
                          {r.status === 'rejected' && <XCircle size={12} className="text-red-500" />}
                          {r.status === 'pending' && <Clock size={12} className="text-amber-500" />}
                          <span className={`text-[10px] font-bold uppercase tracking-wider ${
                            r.status === 'completed' ? 'text-brand-500' : r.status === 'rejected' ? 'text-red-500' : 'text-amber-500'
                          }`}>{r.status}</span>
                        </div>
                      </div>
                    </div>
                    
                    {(r.txn_id || r.phone || r.admin_note) && (
                      <div className="mt-2.5 pt-2.5 border-t border-ink-50 space-y-1 text-[11px]">
                        {r.txn_id && <p className="text-ink-500">Txn: <span className="font-mono text-ink-900">{r.txn_id}</span></p>}
                        {r.phone && <p className="text-ink-500">To: <span className="font-mono text-ink-900">{r.phone}</span></p>}
                        {r.admin_note && <p className="text-ink-500 italic">"{r.admin_note}"</p>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {modal === 'deposit' && <DepositModal method={method} onClose={() => setModal('none')} onDone={() => { setModal('none'); load(); }} />}
      {modal === 'withdraw' && <WithdrawModal max={withdrawable} onClose={() => setModal('none')} onDone={async () => { setModal('none'); await refreshProfile(); load(); }} />}
    </div>
  );
}

// Deposit and Withdraw modals (already styled Apple-like in previous steps, reusing logic)
function DepositModal({ method, onClose, onDone }: { method: PaymentMethod | null; onClose: () => void; onDone: () => void; }) {
  const { push } = useToast();
  const [amount, setAmount] = useState('');
  const [txnId, setTxnId] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const n = Number(amount);
    if (!n || n < 10) return push('Minimum deposit is 10 ETB', 'error');
    if (txnId.trim().length < 4) return push('Enter the transaction ID', 'error');
    setBusy(true);
    const { error } = await supabase.rpc('request_deposit', { p_amount: n, p_txn_id: txnId.trim(), p_method: 'telebirr', p_note: null });
    setBusy(false);
    if (error) return push(error.message, 'error');
    push('Deposit submitted', 'success');
    onDone();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-ink-900/40 backdrop-blur-md" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-t-[32px] sm:rounded-[32px] shadow-apple-lg p-6 animate-slide-up">
        <h3 className="font-bold text-[18px] text-center mb-5">Deposit Funds</h3>
        {method && (
          <div className="bg-ink-50 rounded-2xl p-4 space-y-3 mb-4">
            <div className="flex justify-between items-center"><span className="text-[11px] font-bold text-ink-400 uppercase">Account</span><span className="font-mono text-[15px] font-bold">{method.account_number}</span></div>
            <div className="flex justify-between items-center"><span className="text-[11px] font-bold text-ink-400 uppercase">Holder</span><span className="text-[15px] font-semibold">{method.account_holder}</span></div>
          </div>
        )}
        <div className="space-y-3">
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (ETB)" className="w-full h-12 px-4 rounded-2xl bg-ink-50 focus:bg-white border border-transparent focus:border-brand-500 outline-none font-medium transition" />
          <input value={txnId} onChange={(e) => setTxnId(e.target.value)} placeholder="Transaction ID" className="w-full h-12 px-4 rounded-2xl bg-ink-50 focus:bg-white border border-transparent focus:border-brand-500 outline-none font-mono transition" />
          <button disabled={busy} onClick={submit} className="w-full h-12 rounded-full bg-ink-900 text-white font-semibold disabled:opacity-50 mt-2">{busy ? 'Submitting…' : 'Submit Deposit'}</button>
        </div>
      </div>
    </div>
  );
}

function WithdrawModal({ max, onClose, onDone }: { max: number; onClose: () => void; onDone: () => void; }) {
  const { push } = useToast();
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const n = Number(amount);
    if (!n || n < 10) return push('Minimum is 10 ETB', 'error');
    if (n > max) return push(`Max is ${max} ETB`, 'error');
    if (phone.trim().length < 9) return push('Enter a valid Telebirr number', 'error');
    setBusy(true);
    const { error } = await supabase.rpc('request_withdraw', { p_amount: n, p_phone: phone.trim(), p_method: 'telebirr', p_note: null });
    setBusy(false);
    if (error) return push(error.message, 'error');
    push('Withdrawal requested', 'success');
    onDone();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-ink-900/40 backdrop-blur-md" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-t-[32px] sm:rounded-[32px] shadow-apple-lg p-6 animate-slide-up">
        <h3 className="font-bold text-[18px] text-center mb-5">Withdraw to Telebirr</h3>
        <div className="bg-brand-50 rounded-2xl p-4 text-center mb-4">
          <p className="text-[11px] font-bold text-brand-700 uppercase tracking-widest">Available to Withdraw</p>
          <p className="text-[28px] font-bold text-brand-800 tracking-tighter mt-1">{birr(max)}</p>
        </div>
        <div className="space-y-3">
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (ETB)" className="w-full h-12 px-4 rounded-2xl bg-ink-50 focus:bg-white border border-transparent focus:border-brand-500 outline-none font-medium transition" />
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Your Telebirr number" className="w-full h-12 px-4 rounded-2xl bg-ink-50 focus:bg-white border border-transparent focus:border-brand-500 outline-none font-mono transition" />
          <button disabled={busy} onClick={submit} className="w-full h-12 rounded-full bg-brand-600 text-white font-semibold disabled:opacity-50 mt-2">{busy ? 'Requesting…' : 'Request Withdrawal'}</button>
        </div>
      </div>
    </div>
  );
}
