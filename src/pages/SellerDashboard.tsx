import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Wallet, Package, TrendingUp, Plus, ArrowUpRight, Loader2, Store, ChevronRight, Clock, CheckCircle2, XCircle, Copy, X, BarChart3, ArrowDownRight, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { birr, productSlug } from '@/lib/utils';
import { normalizeFileKey } from '@/lib/media';
import { useToast } from '@/context/ToastContext';
import type { Product } from '@/lib/types';

type Payout = {
  id: string;
  amount: number;
  account_type: string | null;
  account_number: string | null;
  status: string | null;
  created_at: string;
};

/** Orders in these states are paid. Anything else (pending, payment_pending,
 *  cancelled, failed) has no money behind it and must not count as a sale. */
const PAID_ORDER_STATUS = ['paid', 'completed'];
/** A payout still holds money while it is pending or already sent. A rejected
 *  payout never left the account, so it must not cut the balance. */
const HELD_PAYOUT_STATUS = ['pending', 'approved'];
const PLATFORM_FEE = 0.10;
/** The payout methods a seller can pick. Shown as buttons, so the choice is
 *  visible without opening a dropdown. */
const PAYOUT_METHODS = [
  { value: 'telebirr', label: 'Telebirr' },
  { value: 'cbe', label: 'CBE' },
  { value: 'awash', label: 'Awash Bank' },
  { value: 'dashen', label: 'Dashen Bank' },
];

export default function SellerDashboard() {
  const nav = useNavigate();
  const { user, profile } = useAuth();
  const { push } = useToast();
  
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [stats, setStats] = useState({ balance: 0, totalSales: 0, products: 0 });
  
  const [chartData, setChartData] = useState<{ day: string; amount: number }[]>([]);
  const [recentSales, setRecentSales] = useState<any[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [heldPayouts, setHeldPayouts] = useState(0);

  const [modal, setModal] = useState<'withdraw' | 'history' | 'terms' | null>(null);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [accountType, setAccountType] = useState('telebirr');
  const [accountNumber, setAccountNumber] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const fetchDashboard = async () => {
    if (!user) return;
    setLoading(true);

    const { data: prods } = await supabase.from('products').select('*').eq('seller_id', user.id).order('created_at', { ascending: false });
    const productList = prods ?? [];
    setProducts(productList);

    const newThumbUrls: Record<string, string> = {};
    for (const p of productList) {
      const thumbKey = normalizeFileKey(p.thumbnail);
      if (thumbKey && !thumbKey.startsWith('http')) {
        const { data: r2Data } = await supabase.functions.invoke('r2-download', { body: { fileKey: thumbKey } });
        if (r2Data?.downloadUrl) newThumbUrls[p.id] = r2Data.downloadUrl;
      } else if (thumbKey) {
        newThumbUrls[p.id] = thumbKey;
      }
    }
    setThumbUrls(newThumbUrls);

    const last7Days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(); d.setDate(d.getDate() - (6 - i));
      return { date: d.toISOString().split('T')[0], day: d.toLocaleDateString('en-US', { weekday: 'short' }), amount: 0 };
    });

    let totalSales = 0;
    let held = 0;
    let recent: any[] = [];

    // A seller cannot read `order_items` directly: row level security only lets
    // the buyer and admins through. The database function scopes the numbers to
    // this seller's own products, so it is the real source. The plain queries
    // below stay as a fallback for a database without that migration.
    const { data: rpc, error: rpcError } = await supabase.rpc('seller_dashboard');
    if (!rpcError && rpc) {
      const r = rpc as any;
      totalSales = Number(r.total_sales ?? 0);
      held = Number(r.withdrawn ?? 0);
      recent = Array.isArray(r.recent) ? r.recent : [];
      for (const row of (Array.isArray(r.chart) ? r.chart : [])) {
        const dayObj = last7Days.find(d => d.date === String(row.date).slice(0, 10));
        if (dayObj) dayObj.amount += Number(row.amount ?? 0);
      }
      setPayouts(Array.isArray(r.payouts) ? r.payouts : []);
    } else {
      // Only paid sales count, and only pending/approved payouts hold money.
      const productIds = productList.map(p => p.id);
      if (productIds.length > 0) {
        const { data: items } = await supabase.from('order_items').select('id, order_id, product_id, product_name, unit_price, quantity, status, created_at').in('product_id', productIds).order('created_at', { ascending: false });
        const rows = items ?? [];
        const orderIds = Array.from(new Set(rows.map((i: any) => i.order_id).filter(Boolean))) as string[];
        let paidOrderIds = new Set<string>();
        if (orderIds.length > 0) {
          const { data: orders } = await supabase.from('orders').select('id, status').in('id', orderIds);
          paidOrderIds = new Set((orders ?? []).filter((o: any) => PAID_ORDER_STATUS.includes(o.status)).map((o: any) => o.id));
        }
        const paidRows = rows.filter((i: any) => i.order_id && paidOrderIds.has(i.order_id) && i.status !== 'refunded');
        totalSales = paidRows.reduce((sum: number, i: any) => sum + Number(i.quantity) * Number(i.unit_price), 0);
        recent = paidRows.slice(0, 10);
        paidRows.forEach((i: any) => {
          const dayObj = last7Days.find(d => d.date === String(i.created_at).slice(0, 10));
          if (dayObj) dayObj.amount += Number(i.quantity) * Number(i.unit_price);
        });
      }

      const { data: withdrawals } = await supabase.from('withdrawals').select('id, amount, account_type, account_number, status, created_at').eq('seller_id', user.id).order('created_at', { ascending: false });
      const list = (withdrawals ?? []) as Payout[];
      setPayouts(list);
      held = list
        .filter(w => HELD_PAYOUT_STATUS.includes(w.status ?? 'pending'))
        .reduce((sum, w) => sum + Number(w.amount), 0);
    }

    setRecentSales(recent);
    setChartData(last7Days);
    setHeldPayouts(held);

    const netEarned = totalSales * (1 - PLATFORM_FEE);
    setStats({ balance: Math.max(netEarned - held, 0), totalSales: totalSales, products: productList.filter(p => p.is_active).length });
    setLoading(false);
  };

  useEffect(() => { fetchDashboard(); }, [user]);

  const getStatusBadge = (status: string) => {
    if (status === 'approved') return <span className="flex items-center gap-1 text-[10px] font-bold text-ok bg-ok/[var(--status-tint)] px-2 py-0.5 rounded-full"><CheckCircle2 size={10}/> Approved</span>;
    if (status === 'rejected') return <span className="flex items-center gap-1 text-[10px] font-bold text-danger bg-danger/[var(--status-tint)] px-2 py-0.5 rounded-full"><XCircle size={10}/> Rejected</span>;
    return <span className="flex items-center gap-1 text-[10px] font-bold text-warn bg-warn/[var(--status-tint)] px-2 py-0.5 rounded-full"><Clock size={10}/> Pending</span>;
  };

  const payoutBadge = (status: string | null) => {
    if (status === 'approved') return <span className="text-[10px] font-bold text-ok bg-ok/[var(--status-tint)] px-2 py-0.5 rounded-full">Sent</span>;
    if (status === 'rejected') return <span className="text-[10px] font-bold text-danger bg-danger/[var(--status-tint)] px-2 py-0.5 rounded-full">Rejected</span>;
    return <span className="text-[10px] font-bold text-warn bg-warn/[var(--status-tint)] px-2 py-0.5 rounded-full">Pending</span>;
  };

  const handleCopyLink = (e: React.MouseEvent, p: any) => {
    e.preventDefault(); e.stopPropagation();
    navigator.clipboard.writeText(`${window.location.origin}/product/${productSlug(p)}`);
    push('Checkout link copied!', 'success');
  };

  const handleDeleteProduct = async (e: React.MouseEvent, id: string) => {
    e.preventDefault(); e.stopPropagation();
    if (!window.confirm("Are you sure? If anyone bought this product, it will be archived so they keep access. If no one bought it, it will be permanently deleted.")) return;
    
    setBusyId(id);

    const { count } = await supabase.from('order_items').select('*', { count: 'exact', head: true }).eq('product_id', id);
    
    let error;
    if (count && count > 0) {
      // Soft Delete (Archive) with Timestamp
      const res = await supabase.from('products').update({ is_active: false, approval_status: 'archived', archived_at: new Date().toISOString() }).eq('id', id);
      error = res.error;
      if (!error) push('Product archived. Buyers keep access.', 'success');
    } else {
      const res = await supabase.from('products').delete().eq('id', id);
      error = res.error;
      if (!error) push('Product permanently deleted.', 'success');
    }

    if (error) push(error.message, 'error');
    else fetchDashboard();
    setBusyId(null);
  };

  const handleWithdraw = async () => {
    if (!agreeTerms) return push('Please accept the Terms & Conditions', 'error');
    const amt = Number(withdrawAmount);
    if (amt < 50) return push('Minimum withdrawal is ETB 50', 'error');
    if (amt > stats.balance) return push('Insufficient balance', 'error');
    if (!accountNumber || accountNumber.length < 5) return push('Please enter a valid account number', 'error');
    
    setIsSubmitting(true);
    const { error } = await supabase.from('withdrawals').insert({ seller_id: user?.id, amount: amt, account_type: accountType, account_number: accountNumber, status: 'pending' });
    if (error) push(error.message, 'error');
    else {
      push('Withdrawal request submitted successfully!', 'success');
      setModal(null); setWithdrawAmount(''); setAccountNumber(''); setAgreeTerms(false);
      fetchDashboard();
    }
    setIsSubmitting(false);
  };

  if (loading) return <div className="min-h-screen bg-canvas flex items-center justify-center"><Loader2 className="animate-spin text-accent" size={32} /></div>;

  const maxChartVal = Math.max(...chartData.map(d => d.amount), 100);

  return (
    <div className="min-h-screen bg-canvas nav-space relative desk:pb-10">
      <div className="d-page hidden px-6 pb-4 pt-8 desk:block">
        <h1 className="d-title">Seller Dashboard</h1>
        <p className="mt-1.5 text-[15px] text-muted">Welcome back, {profile?.full_name?.split(' ')[0] || 'Seller'}. Track sales, products and payouts.</p>
      </div>
      <div className="bg-surface px-4 py-4 flex items-center justify-between sticky top-0 z-30 shadow-sm desk:hidden">
        <div className="flex items-center gap-3">
          <button onClick={() => nav('/profile')} className="w-10 h-10 rounded-full bg-surface2 flex items-center justify-center text-muted active:scale-95 transition"><ArrowLeft size={20} /></button>
          <div><h1 className="text-[18px] font-bold text-fg">Seller Dashboard</h1><p className="text-[11px] text-muted font-medium">Welcome back, {profile?.full_name?.split(' ')[0] || 'Seller'}</p></div>
        </div>
        <div className="w-10 h-10 rounded-full bg-accent/10 flex items-center justify-center text-accent"><Store size={20} /></div>
      </div>

      <div className="px-5 pt-6 max-w-lg mx-auto desk:max-w-[1140px] desk:px-6 desk:pt-0">
        <div className="bg-solid rounded-[20px] p-6 shadow-lift relative overflow-hidden mb-6">
          <div className="absolute top-0 right-0 p-4 opacity-10"><TrendingUp size={100} /></div>
          <p className="text-[13px] font-semibold text-onbrand/80 mb-1">Available Balance</p>
          <h2 className="text-[36px] font-extrabold text-onbrand tracking-tight mb-6">{birr(stats.balance)}</h2>
          <div className="flex gap-3">
            <button onClick={() => setModal('withdraw')} className="flex-1 bg-surface text-accent py-3 rounded-xl font-bold text-[14px] shadow-sm active:scale-95 transition flex items-center justify-center gap-1.5"><ArrowUpRight size={16} /> Withdraw</button>
            <button onClick={() => setModal('history')} className="flex-1 bg-onbrand/15 backdrop-blur text-onbrand py-3 rounded-xl font-bold text-[14px] active:scale-95 transition flex items-center justify-center gap-1.5 border border-onbrand/25"><Wallet size={16} /> History</button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-6">
          <div className="bg-surface rounded-tile p-4 shadow-sm border border-hairline/[0.07]">
            <div className="w-8 h-8 rounded-lg bg-info/[var(--status-tint)] text-info flex items-center justify-center mb-3"><Package size={16} /></div>
            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-1">Active Products</p>
            <p className="text-[22px] font-extrabold text-fg">{stats.products}</p>
          </div>
          <div className="bg-surface rounded-tile p-4 shadow-sm border border-hairline/[0.07]">
            <div className="w-8 h-8 rounded-lg bg-accent/12 text-accent flex items-center justify-center mb-3"><TrendingUp size={16} /></div>
            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-1">Total Sales</p>
            <p className="text-[22px] font-extrabold text-fg">{birr(stats.totalSales)}</p>
          </div>
        </div>

        <div className="bg-surface rounded-tile p-5 shadow-sm border border-hairline/[0.07] mb-6">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2"><BarChart3 size={16} className="text-accent" /><h3 className="text-[14px] font-bold text-fg">Last 7 Days Sales</h3></div>
            <p className="text-[11px] font-semibold text-faint">ETB</p>
          </div>
          <div className="flex items-end justify-between h-[120px] gap-2">
            {chartData.map((d, i) => {
              const heightPercent = (d.amount / maxChartVal) * 100;
              return (
                <div key={i} className="flex flex-col items-center flex-1 gap-2 group h-full justify-end">
                  <div className="relative w-full flex-1 flex items-end justify-center rounded-t-md bg-surface2 overflow-hidden">
                    <div className="w-full bg-solid rounded-t-md transition-all duration-500 ease-out" style={{ height: `${Math.max(heightPercent, 5)}%` }} />
                    <div className="absolute -top-8 bg-inkcard text-onink text-[10px] py-1 px-2 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10 pointer-events-none">{birr(d.amount)}</div>
                  </div>
                  <span className="text-[10px] font-bold text-faint shrink-0">{d.day}</span>
                </div>
              );
            })}
          </div>
        </div>

        <button onClick={() => nav('/seller/upload')} className="w-full bg-surface border-2 border-dashed border-accent/30 text-accent py-5 rounded-tile font-bold text-[16px] flex items-center justify-center gap-2 hover:bg-accent/10 transition-colors mb-6">
          <div className="w-8 h-8 rounded-full bg-solid text-onbrand flex items-center justify-center"><Plus size={18} /></div>
          Upload New Product
        </button>

        <div>
          <h3 className="text-[16px] font-bold text-fg mb-3">My Products</h3>
          {products.length === 0 ? (
            <div className="bg-surface rounded-tile p-8 text-center border border-hairline/[0.07] shadow-sm"><Package size={32} className="mx-auto text-faint mb-3" /><p className="text-[14px] font-semibold text-fg">No products yet</p></div>
          ) : (
            <div className="space-y-3 desk:grid desk:grid-cols-2 desk:gap-4 desk:space-y-0">
              {products.map((p) => {
                const isApproved = (p as any).approval_status === 'approved';
                const isArchived = (p as any).approval_status === 'archived' || !p.is_active;
                const imageSrc = thumbUrls[p.id];

                if (isArchived) return null; // Hide archived products from this list (but they still exist in DB for buyers)

                return (
                  <Link key={p.id} to={`/seller/product/${p.id}`} className="flex items-center gap-3 bg-surface rounded-tile p-3 shadow-sm border border-hairline/[0.07] active:scale-[0.98] transition-transform">
                    <div className="img-bed w-14 h-14 rounded-xl overflow-hidden shrink-0 flex items-center justify-center">
                      {imageSrc ? <img src={imageSrc} alt="" className="w-full h-full object-cover object-center" /> : <Package size={20} className="text-faint" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-bold text-fg truncate">{p.name}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <p className="text-[13px] font-bold text-accent">{birr(p.price)}</p>
                        {getStatusBadge((p as any).approval_status || 'pending')}
                        
                        {isApproved && (
                          <button onClick={(e) => handleCopyLink(e, p)} className="flex items-center gap-1 text-[10px] font-bold text-info bg-info/[var(--status-tint)] px-2 py-0.5 rounded-full hover:bg-info/20 transition">
                            <Copy size={10} /> Link
                          </button>
                        )}

                        <button onClick={(e) => handleDeleteProduct(e, p.id)} disabled={busyId === p.id} className="flex items-center gap-1 text-[10px] font-bold text-danger bg-danger/[var(--status-tint)] px-2 py-0.5 rounded-full hover:bg-danger/20 transition">
                          {busyId === p.id ? <Loader2 size={10} className="animate-spin" /> : <Trash2 size={10} />} Delete
                        </button>

                      </div>
                    </div>
                    <ChevronRight size={18} className="text-faint shrink-0" />
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-8 text-center pb-6">
          <button onClick={() => setModal('terms')} className="text-[12px] font-semibold text-faint hover:text-accent underline decoration-hairline/50 underline-offset-4">Seller Terms & Conditions</button>
        </div>
      </div>

      {/* Modals (Withdraw, History, Terms) remain exactly the same */}
      {modal === 'withdraw' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/55 backdrop-blur-sm">
          <div className="bg-surface rounded-[20px] w-full max-w-sm p-6 shadow-2xl">
            <div className="flex justify-between items-center mb-4"><h3 className="text-[18px] font-extrabold text-fg">Withdraw Funds</h3><button onClick={() => setModal(null)} className="w-8 h-8 rounded-full bg-surface2 flex items-center justify-center"><X size={16} /></button></div>
            <div className="bg-accent/10 p-4 rounded-xl text-center mb-5"><p className="text-[12px] font-semibold text-accent mb-1">Available Balance</p><p className="text-[24px] font-extrabold text-accent">{birr(stats.balance)}</p></div>
            <label className="block text-[13px] font-bold text-fg mb-2">Amount (ETB)</label>
            <input type="number" placeholder="Min 50" value={withdrawAmount} onChange={e => setWithdrawAmount(e.target.value)} className="w-full bg-surface2 border border-hairline/10 rounded-xl px-4 py-3 text-[15px] outline-none focus:border-accent mb-4" />
            <label className="block text-[13px] font-bold text-fg mb-2">Payment Method</label>
            <div className="grid grid-cols-2 gap-2 mb-4">
              {PAYOUT_METHODS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setAccountType(m.value)}
                  className={`h-11 rounded-xl text-[13px] font-bold border transition ${accountType === m.value ? 'bg-accent/12 border-accent text-accent' : 'bg-surface2 border-hairline/10 text-muted'}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <label className="block text-[13px] font-bold text-fg mb-2">Account Number / Phone</label>
            <input type="text" placeholder="e.g. 0912345678" value={accountNumber} onChange={e => setAccountNumber(e.target.value)} className="w-full bg-surface2 border border-hairline/10 rounded-xl px-4 py-3 text-[15px] outline-none focus:border-accent mb-4" />
            <label className="flex items-start gap-2 mb-6 cursor-pointer"><input type="checkbox" checked={agreeTerms} onChange={e => setAgreeTerms(e.target.checked)} className="mt-1" /><p className="text-[11px] text-muted leading-tight">I agree to the <button onClick={(e) => { e.preventDefault(); setModal('terms'); }} className="text-accent font-bold underline">Terms & Conditions</button>.</p></label>
            <button onClick={handleWithdraw} disabled={isSubmitting} className="w-full bg-solid text-onbrand py-3.5 rounded-xl font-bold text-[15px] shadow-sm active:scale-95 transition disabled:opacity-50 flex items-center justify-center gap-2">{isSubmitting ? <Loader2 className="animate-spin" size={18} /> : 'Request Withdrawal'}</button>
          </div>
        </div>
      )}
      {modal === 'history' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/55 backdrop-blur-sm">
          <div className="bg-surface rounded-[20px] w-full max-w-sm p-6 shadow-2xl flex flex-col max-h-[80vh]">
            <div className="flex justify-between items-center mb-4"><h3 className="text-[18px] font-extrabold text-fg">History</h3><button onClick={() => setModal(null)} className="w-8 h-8 rounded-full bg-surface2 flex items-center justify-center"><X size={16} /></button></div>
            <div className="overflow-y-auto flex-1 pr-1 space-y-3">
              {recentSales.length === 0 ? <p className="text-center text-muted text-[13px] py-10">No sales yet.</p> : recentSales.map((sale) => (
                <div key={sale.id} className="flex items-center justify-between bg-surface2 p-3 rounded-xl border border-hairline/[0.07]">
                  <div><p className="text-[13px] font-bold text-fg line-clamp-1">{sale.product_name}</p><p className="text-[10px] font-semibold text-faint mt-0.5">{new Date(sale.created_at).toLocaleDateString()}</p></div>
                  <div className="text-right"><p className="text-[13px] font-extrabold text-accent flex items-center gap-1"><ArrowDownRight size={12}/> +{birr(sale.unit_price * sale.quantity)}</p><p className="text-[10px] text-faint">Qty: {sale.quantity}</p></div>
                </div>
              ))}
            </div>

            <div className="mt-4 border-t border-hairline/[0.07] pt-4">
              <h4 className="text-[12px] font-bold text-fg uppercase tracking-wider mb-2">Payout requests</h4>
              {heldPayouts > 0 && <p className="text-[11px] text-muted mb-2">{birr(heldPayouts)} is held in pending or sent payouts.</p>}
              {payouts.length === 0 ? (
                <p className="text-center text-muted text-[12px] py-4">No payout requests yet.</p>
              ) : (
                <div className="space-y-2 max-h-[160px] overflow-y-auto pr-1">
                  {payouts.map((p) => (
                    <div key={p.id} className="flex items-center justify-between bg-surface2 p-3 rounded-xl border border-hairline/[0.07]">
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-fg">{birr(p.amount)}</p>
                        <p className="text-[10px] font-semibold text-faint mt-0.5 truncate">{p.account_type || 'Payout'} · {p.account_number || '—'} · {new Date(p.created_at).toLocaleDateString()}</p>
                      </div>
                      {payoutBadge(p.status)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {modal === 'terms' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/55 backdrop-blur-sm">
          <div className="bg-surface rounded-[20px] w-full max-w-md p-6 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex justify-between items-center mb-4 border-b border-hairline/[0.07] pb-4"><div className="flex items-center gap-2"><ShieldCheck size={20} className="text-accent" /><h3 className="text-[18px] font-extrabold text-fg">Terms & Conditions</h3></div><button onClick={() => setModal(null)} className="w-8 h-8 rounded-full bg-surface2 flex items-center justify-center"><X size={16} /></button></div>
            <div className="overflow-y-auto flex-1 pr-2 text-[13px] text-muted space-y-4 leading-relaxed">
              <p><strong>1. Platform Fees:</strong> MelaSeek charges a flat 10% commission on every sale. The remaining 90% is credited to your seller balance.</p>
              <p><strong>2. Digital Products:</strong> You are solely responsible for the files you upload. Max file size is 100MB. Uploading malware or illegal material will result in a ban.</p>
              <p><strong>3. Refunds:</strong> Buyers can request refunds within 24 hours if the file is corrupted. If granted, the amount will be deducted from your balance.</p>
              <p><strong>4. Withdrawals:</strong> Min withdrawal is ETB 50. Payouts are processed to your Telebirr/Bank within 24-48 hours.</p>
              <p><strong>5. Limits:</strong> New sellers can upload max 3 products. After your first sale, you can upload up to 10 products.</p>
              <p><strong>6. File Expiration:</strong> To save server costs, archived files may be permanently purged after 1 year.</p>
            </div>
            <div className="pt-4 border-t border-hairline/[0.07] mt-4"><button onClick={() => setModal(null)} className="w-full bg-solid text-onbrand py-3 rounded-xl font-bold text-[15px] active:scale-95 transition">I Understand</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
