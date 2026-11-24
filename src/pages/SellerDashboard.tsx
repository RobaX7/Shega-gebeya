import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Wallet, Package, TrendingUp, Plus, ArrowUpRight, Loader2, Store, ChevronRight, Clock, CheckCircle2, XCircle, Copy, X, BarChart3, ArrowDownRight, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import type { Product } from '@/lib/types';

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
      if (p.thumbnail && !p.thumbnail.startsWith('http')) {
        const { data: r2Data } = await supabase.functions.invoke('r2-download', { body: { fileKey: p.thumbnail } });
        if (r2Data?.downloadUrl) newThumbUrls[p.id] = r2Data.downloadUrl;
      } else if (p.thumbnail) {
        newThumbUrls[p.id] = p.thumbnail;
      }
    }
    setThumbUrls(newThumbUrls);

    let totalSales = 0;
    const productIds = productList.map(p => p.id);
    
    if (productIds.length > 0) {
      const { data: items } = await supabase.from('order_items').select('*, created_at, product_name').in('product_id', productIds).order('created_at', { ascending: false });
      if (items) {
        totalSales = items.reduce((sum, item) => sum + (Number(item.quantity) * Number(item.unit_price)), 0);
        setRecentSales(items.slice(0, 10));

        const last7Days = Array.from({ length: 7 }, (_, i) => {
          const d = new Date(); d.setDate(d.getDate() - (6 - i));
          return { date: d.toISOString().split('T')[0], day: d.toLocaleDateString('en-US', { weekday: 'short' }), amount: 0 };
        });
        items.forEach(item => {
          const itemDate = new Date(item.created_at).toISOString().split('T')[0];
          const dayObj = last7Days.find(d => d.date === itemDate);
          if (dayObj) dayObj.amount += (Number(item.quantity) * Number(item.unit_price));
        });
        setChartData(last7Days);
      }
    }

    const { data: withdrawals } = await supabase.from('withdrawals').select('amount').eq('seller_id', user.id);
    const totalWithdrawn = withdrawals?.reduce((sum, w) => sum + Number(w.amount), 0) || 0;

    const platformFee = totalSales * 0.10;
    const rawBalance = totalSales - platformFee;
    setStats({ balance: Math.max(rawBalance - totalWithdrawn, 0), totalSales: totalSales, products: productList.filter(p => p.is_active).length });
    setLoading(false);
  };

  useEffect(() => { fetchDashboard(); }, [user]);

  const getStatusBadge = (status: string) => {
    if (status === 'approved') return <span className="flex items-center gap-1 text-[10px] font-bold text-green-700 bg-green-100 px-2 py-0.5 rounded-full"><CheckCircle2 size={10}/> Approved</span>;
    if (status === 'rejected') return <span className="flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-100 px-2 py-0.5 rounded-full"><XCircle size={10}/> Rejected</span>;
    return <span className="flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full"><Clock size={10}/> Pending</span>;
  };

  const handleCopyLink = (e: React.MouseEvent, id: string) => {
    e.preventDefault(); e.stopPropagation();
    navigator.clipboard.writeText(`${window.location.origin}/product/${id}`);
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
    const { error } = await supabase.from('withdrawals').insert({ seller_id: user?.id, amount: amt, account_type: accountType, account_number: accountNumber });
    if (error) push(error.message, 'error');
    else {
      push('Withdrawal request submitted successfully!', 'success');
      setModal(null); setWithdrawAmount(''); setAccountNumber(''); setAgreeTerms(false);
      fetchDashboard();
    }
    setIsSubmitting(false);
  };

  if (loading) return <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center"><Loader2 className="animate-spin text-[#178a49]" size={32} /></div>;

  const maxChartVal = Math.max(...chartData.map(d => d.amount), 100);

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-24 font-outfit relative">
      <div className="bg-white px-4 py-4 flex items-center justify-between sticky top-0 z-30 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => nav('/profile')} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 active:scale-95 transition"><ArrowLeft size={20} /></button>
          <div><h1 className="text-[18px] font-bold text-[#1d1d1f]">Seller Dashboard</h1><p className="text-[11px] text-gray-500 font-medium">Welcome back, {profile?.full_name?.split(' ')[0] || 'Seller'}</p></div>
        </div>
        <div className="w-10 h-10 rounded-full bg-[#eef8f3] flex items-center justify-center text-[#178a49]"><Store size={20} /></div>
      </div>

      <div className="px-5 pt-6 max-w-lg mx-auto">
        <div className="bg-gradient-to-br from-[#064e3b] to-[#178a49] rounded-[24px] p-6 shadow-[0_10px_30px_-10px_rgba(23,138,73,0.4)] relative overflow-hidden mb-6">
          <div className="absolute top-0 right-0 p-4 opacity-10"><TrendingUp size={100} /></div>
          <p className="text-[13px] font-semibold text-white/80 mb-1">Available Balance</p>
          <h2 className="text-[36px] font-extrabold text-white tracking-tight mb-6">{birr(stats.balance)}</h2>
          <div className="flex gap-3">
            <button onClick={() => setModal('withdraw')} className="flex-1 bg-white text-[#178a49] py-3 rounded-xl font-bold text-[14px] shadow-sm active:scale-95 transition flex items-center justify-center gap-1.5"><ArrowUpRight size={16} /> Withdraw</button>
            <button onClick={() => setModal('history')} className="flex-1 bg-white/20 backdrop-blur text-white py-3 rounded-xl font-bold text-[14px] active:scale-95 transition flex items-center justify-center gap-1.5 border border-white/20"><Wallet size={16} /> History</button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-6">
          <div className="bg-white rounded-[20px] p-4 shadow-sm border border-gray-100">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center mb-3"><Package size={16} /></div>
            <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">Active Products</p>
            <p className="text-[22px] font-extrabold text-[#1d1d1f]">{stats.products}</p>
          </div>
          <div className="bg-white rounded-[20px] p-4 shadow-sm border border-gray-100">
            <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center mb-3"><TrendingUp size={16} /></div>
            <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">Total Sales</p>
            <p className="text-[22px] font-extrabold text-[#1d1d1f]">{birr(stats.totalSales)}</p>
          </div>
        </div>

        <div className="bg-white rounded-[20px] p-5 shadow-sm border border-gray-100 mb-6">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2"><BarChart3 size={16} className="text-[#178a49]" /><h3 className="text-[14px] font-bold text-[#1d1d1f]">Last 7 Days Sales</h3></div>
            <p className="text-[11px] font-semibold text-gray-400">ETB</p>
          </div>
          <div className="flex items-end justify-between h-[120px] gap-2">
            {chartData.map((d, i) => {
              const heightPercent = (d.amount / maxChartVal) * 100;
              return (
                <div key={i} className="flex flex-col items-center flex-1 gap-2 group h-full justify-end">
                  <div className="relative w-full flex-1 flex items-end justify-center rounded-t-md bg-gray-50 overflow-hidden">
                    <div className="w-full bg-gradient-to-t from-[#178a49] to-[#34d399] rounded-t-md transition-all duration-500 ease-out" style={{ height: `${Math.max(heightPercent, 5)}%` }} />
                    <div className="absolute -top-8 bg-gray-900 text-white text-[10px] py-1 px-2 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10 pointer-events-none">{birr(d.amount)}</div>
                  </div>
                  <span className="text-[10px] font-bold text-gray-400 shrink-0">{d.day}</span>
                </div>
              );
            })}
          </div>
        </div>

        <button onClick={() => nav('/seller/upload')} className="w-full bg-white border-2 border-dashed border-[#178a49]/30 text-[#178a49] py-5 rounded-[20px] font-bold text-[16px] flex items-center justify-center gap-2 hover:bg-[#eef8f3] transition-colors mb-6">
          <div className="w-8 h-8 rounded-full bg-[#178a49] text-white flex items-center justify-center"><Plus size={18} /></div>
          Upload New Product
        </button>

        <div>
          <h3 className="text-[16px] font-bold text-[#1d1d1f] mb-3">My Products</h3>
          {products.length === 0 ? (
            <div className="bg-white rounded-[20px] p-8 text-center border border-gray-100 shadow-sm"><Package size={32} className="mx-auto text-gray-300 mb-3" /><p className="text-[14px] font-semibold text-gray-700">No products yet</p></div>
          ) : (
            <div className="space-y-3">
              {products.map((p) => {
                const isApproved = (p as any).approval_status === 'approved';
                const isArchived = (p as any).approval_status === 'archived' || !p.is_active;
                const imageSrc = thumbUrls[p.id];

                if (isArchived) return null; // Hide archived products from this list (but they still exist in DB for buyers)

                return (
                  <Link key={p.id} to={`/product/${p.id}`} className="flex items-center gap-3 bg-white rounded-[20px] p-3 shadow-sm border border-gray-100 active:scale-[0.98] transition-transform">
                    <div className="w-14 h-14 rounded-xl bg-gray-50 overflow-hidden shrink-0 flex items-center justify-center">
                      {imageSrc ? <img src={imageSrc} alt="" className="w-full h-full object-cover" /> : <Package size={20} className="text-gray-400" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-bold text-[#1d1d1f] truncate">{p.name}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <p className="text-[13px] font-bold text-[#178a49]">{birr(p.price)}</p>
                        {getStatusBadge((p as any).approval_status || 'pending')}
                        
                        {isApproved && (
                          <button onClick={(e) => handleCopyLink(e, p.id)} className="flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full hover:bg-blue-200 transition">
                            <Copy size={10} /> Link
                          </button>
                        )}

                        <button onClick={(e) => handleDeleteProduct(e, p.id)} disabled={busyId === p.id} className="flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-100 px-2 py-0.5 rounded-full hover:bg-red-200 transition">
                          {busyId === p.id ? <Loader2 size={10} className="animate-spin" /> : <Trash2 size={10} />} Delete
                        </button>

                      </div>
                    </div>
                    <ChevronRight size={18} className="text-gray-400 shrink-0" />
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-8 text-center pb-6">
          <button onClick={() => setModal('terms')} className="text-[12px] font-semibold text-gray-400 hover:text-[#178a49] underline decoration-gray-300 underline-offset-4">Seller Terms & Conditions</button>
        </div>
      </div>

      {/* Modals (Withdraw, History, Terms) remain exactly the same */}
      {modal === 'withdraw' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-[24px] w-full max-w-sm p-6 shadow-2xl">
            <div className="flex justify-between items-center mb-4"><h3 className="text-[18px] font-extrabold text-[#1d1d1f]">Withdraw Funds</h3><button onClick={() => setModal(null)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center"><X size={16} /></button></div>
            <div className="bg-[#eef8f3] p-4 rounded-xl text-center mb-5"><p className="text-[12px] font-semibold text-[#178a49] mb-1">Available Balance</p><p className="text-[24px] font-extrabold text-[#064e3b]">{birr(stats.balance)}</p></div>
            <label className="block text-[13px] font-bold text-gray-700 mb-2">Amount (ETB)</label>
            <input type="number" placeholder="Min 50" value={withdrawAmount} onChange={e => setWithdrawAmount(e.target.value)} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-[15px] outline-none focus:border-[#178a49] mb-4" />
            <label className="block text-[13px] font-bold text-gray-700 mb-2">Payment Method</label>
            <select value={accountType} onChange={e => setAccountType(e.target.value)} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-[15px] outline-none focus:border-[#178a49] mb-4 appearance-none"><option value="telebirr">Telebirr</option><option value="cbe">CBE</option><option value="awash">Awash Bank</option><option value="dashen">Dashen Bank</option></select>
            <label className="block text-[13px] font-bold text-gray-700 mb-2">Account Number / Phone</label>
            <input type="text" placeholder="e.g. 0912345678" value={accountNumber} onChange={e => setAccountNumber(e.target.value)} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-[15px] outline-none focus:border-[#178a49] mb-4" />
            <label className="flex items-start gap-2 mb-6 cursor-pointer"><input type="checkbox" checked={agreeTerms} onChange={e => setAgreeTerms(e.target.checked)} className="mt-1" /><p className="text-[11px] text-gray-500 leading-tight">I agree to the <button onClick={(e) => { e.preventDefault(); setModal('terms'); }} className="text-[#178a49] font-bold underline">Terms & Conditions</button>.</p></label>
            <button onClick={handleWithdraw} disabled={isSubmitting} className="w-full bg-[#178a49] text-white py-3.5 rounded-xl font-bold text-[15px] shadow-sm active:scale-95 transition disabled:opacity-50 flex items-center justify-center gap-2">{isSubmitting ? <Loader2 className="animate-spin" size={18} /> : 'Request Withdrawal'}</button>
          </div>
        </div>
      )}
      {modal === 'history' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-[24px] w-full max-w-sm p-6 shadow-2xl flex flex-col max-h-[80vh]">
            <div className="flex justify-between items-center mb-4"><h3 className="text-[18px] font-extrabold text-[#1d1d1f]">Sales History</h3><button onClick={() => setModal(null)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center"><X size={16} /></button></div>
            <div className="overflow-y-auto flex-1 pr-1 space-y-3">
              {recentSales.length === 0 ? <p className="text-center text-gray-500 text-[13px] py-10">No sales yet.</p> : recentSales.map((sale) => (
                <div key={sale.id} className="flex items-center justify-between bg-gray-50 p-3 rounded-xl border border-gray-100">
                  <div><p className="text-[13px] font-bold text-[#1d1d1f] line-clamp-1">{sale.product_name}</p><p className="text-[10px] font-semibold text-gray-400 mt-0.5">{new Date(sale.created_at).toLocaleDateString()}</p></div>
                  <div className="text-right"><p className="text-[13px] font-extrabold text-[#178a49] flex items-center gap-1"><ArrowDownRight size={12}/> +{birr(sale.unit_price * sale.quantity)}</p><p className="text-[10px] text-gray-400">Qty: {sale.quantity}</p></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {modal === 'terms' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-[24px] w-full max-w-md p-6 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex justify-between items-center mb-4 border-b border-gray-100 pb-4"><div className="flex items-center gap-2"><ShieldCheck size={20} className="text-[#178a49]" /><h3 className="text-[18px] font-extrabold text-[#1d1d1f]">Terms & Conditions</h3></div><button onClick={() => setModal(null)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center"><X size={16} /></button></div>
            <div className="overflow-y-auto flex-1 pr-2 text-[13px] text-gray-600 space-y-4 leading-relaxed">
              <p><strong>1. Platform Fees:</strong> Shega Gebeya charges a flat 10% commission on every sale. The remaining 90% is credited to your seller balance.</p>
              <p><strong>2. Digital Products:</strong> You are solely responsible for the files you upload. Max file size is 100MB. Uploading malware or illegal material will result in a ban.</p>
              <p><strong>3. Refunds:</strong> Buyers can request refunds within 24 hours if the file is corrupted. If granted, the amount will be deducted from your balance.</p>
              <p><strong>4. Withdrawals:</strong> Min withdrawal is ETB 50. Payouts are processed to your Telebirr/Bank within 24-48 hours.</p>
              <p><strong>5. Limits:</strong> New sellers can upload max 3 products. After your first sale, you can upload up to 10 products.</p>
              <p><strong>6. File Expiration:</strong> To save server costs, archived files may be permanently purged after 1 year.</p>
            </div>
            <div className="pt-4 border-t border-gray-100 mt-4"><button onClick={() => setModal(null)} className="w-full bg-[#178a49] text-white py-3 rounded-xl font-bold text-[15px] active:scale-95 transition">I Understand</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
