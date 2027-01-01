import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Wallet as WalletIcon, ArrowDownToLine, ArrowUpFromLine, Clock, CheckCircle2, XCircle, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';
import { AutoDepositModal, SendMoneyModal, WithdrawSheet } from '@/components/wallet/WalletSheets';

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
      <header className="sticky lg:static top-0 bg-canvas/85 backdrop-blur-xl z-20 safe-top border-b border-hairline/[0.07] desk:hidden">
        <div className="px-5 py-3 flex items-center gap-3 lg:max-w-none lg:mx-0 lg:px-0">
          <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-surface shadow-sm flex items-center justify-center active:scale-95 transition">
            <ArrowLeft size={16} className="text-fg" />
          </button>
          <h1 className="font-bold text-[17px] tracking-tight">Wallet</h1>
        </div>
      </header>

      <div className="d-page hidden px-6 pb-2 pt-8 desk:block">
        <h1 className="d-title">Wallet</h1>
        <p className="mt-1.5 text-[15px] text-muted">Balance, transfers and wallet history.</p>
      </div>
      <div className="nav-space px-5 pt-4 lg:mx-auto lg:max-w-[1200px] lg:px-0 lg:pt-8 desk:grid desk:grid-cols-[380px_minmax(0,1fr)] desk:gap-8 desk:items-start desk:px-6 desk:pb-20 desk:pt-4">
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
      {modal === 'withdraw' && <WithdrawSheet onClose={() => setModal('none')} onDone={() => { setModal('none'); refreshProfile(); load(); }} />}
    </div>
  );
}
