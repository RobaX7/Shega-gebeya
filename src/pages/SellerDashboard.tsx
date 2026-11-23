import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Wallet, Package, TrendingUp, Plus, ArrowUpRight, Loader2, Store, ChevronRight, Clock, CheckCircle2, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { birr } from '@/lib/utils';
import type { Product } from '@/lib/types';

export default function SellerDashboard() {
  const nav = useNavigate();
  const { user, profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [stats, setStats] = useState({
    balance: 0,
    totalSales: 0,
    products: 0
  });

  useEffect(() => {
    (async () => {
      if (!user) return;
      
      // Fetch the seller's products
      const { data: prods } = await supabase
        .from('products')
        .select('*')
        .eq('seller_id', user.id)
        .order('created_at', { ascending: false });

      const productList = prods ?? [];
      setProducts(productList);

      // In a real app, you'd fetch total sales and balance from a `seller_earnings` table
      setStats({
        balance: 0,
        totalSales: 0,
        products: productList.length
      });
      setLoading(false);
    })();
  }, [user]);

  const getStatusBadge = (status: string) => {
    if (status === 'approved') return <span className="flex items-center gap-1 text-[10px] font-bold text-green-700 bg-green-100 px-2 py-0.5 rounded-full"><CheckCircle2 size={10}/> Approved</span>;
    if (status === 'rejected') return <span className="flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-100 px-2 py-0.5 rounded-full"><XCircle size={10}/> Rejected</span>;
    return <span className="flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full"><Clock size={10}/> Pending</span>;
  };

  if (loading) {
    return <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center"><Loader2 className="animate-spin text-[#178a49]" size={32} /></div>;
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-24 font-outfit">
      {/* Header */}
      <div className="bg-white px-4 py-4 flex items-center justify-between sticky top-0 z-30 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => nav('/profile')} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 active:scale-95 transition">
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="text-[18px] font-bold text-[#1d1d1f]">Seller Dashboard</h1>
            <p className="text-[11px] text-gray-500 font-medium">Welcome back, {profile?.full_name?.split(' ')[0] || 'Seller'}</p>
          </div>
        </div>
        <div className="w-10 h-10 rounded-full bg-[#eef8f3] flex items-center justify-center text-[#178a49]">
          <Store size={20} />
        </div>
      </div>

      <div className="px-5 pt-6 max-w-lg mx-auto">
        
        {/* Main Balance Card */}
        <div className="bg-gradient-to-br from-[#064e3b] to-[#178a49] rounded-[24px] p-6 shadow-[0_10px_30px_-10px_rgba(23,138,73,0.4)] relative overflow-hidden mb-6">
          <div className="absolute top-0 right-0 p-4 opacity-10">
            <TrendingUp size={100} />
          </div>
          <p className="text-[13px] font-semibold text-white/80 mb-1">Available Balance</p>
          <h2 className="text-[36px] font-extrabold text-white tracking-tight mb-6">{birr(stats.balance)}</h2>
          
          <div className="flex gap-3">
            <button className="flex-1 bg-white text-[#178a49] py-3 rounded-xl font-bold text-[14px] shadow-sm active:scale-95 transition flex items-center justify-center gap-1.5">
              <ArrowUpRight size={16} /> Withdraw
            </button>
            <button className="flex-1 bg-white/20 backdrop-blur text-white py-3 rounded-xl font-bold text-[14px] active:scale-95 transition flex items-center justify-center gap-1.5 border border-white/20">
              <Wallet size={16} /> History
            </button>
          </div>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 gap-3 mb-6">
          <div className="bg-white rounded-[20px] p-4 shadow-sm border border-gray-100">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center mb-3">
              <Package size={16} />
            </div>
            <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">My Products</p>
            <p className="text-[22px] font-extrabold text-[#1d1d1f]">{stats.products}</p>
          </div>
          
          <div className="bg-white rounded-[20px] p-4 shadow-sm border border-gray-100">
            <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center mb-3">
              <TrendingUp size={16} />
            </div>
            <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">Total Sales</p>
            <p className="text-[22px] font-extrabold text-[#1d1d1f]">{stats.totalSales}</p>
          </div>
        </div>

        {/* Upload Button */}
        <button onClick={() => nav('/seller/upload')} className="w-full bg-white border-2 border-dashed border-[#178a49]/30 text-[#178a49] py-5 rounded-[20px] font-bold text-[16px] flex items-center justify-center gap-2 hover:bg-[#eef8f3] transition-colors mb-6">
          <div className="w-8 h-8 rounded-full bg-[#178a49] text-white flex items-center justify-center">
            <Plus size={18} />
          </div>
          Upload New Product
        </button>

        {/* Actual Products List */}
        <div>
          <h3 className="text-[16px] font-bold text-[#1d1d1f] mb-3">My Products</h3>
          
          {products.length === 0 ? (
            <div className="bg-white rounded-[20px] p-8 text-center border border-gray-100 shadow-sm">
              <Package size={32} className="mx-auto text-gray-300 mb-3" />
              <p className="text-[14px] font-semibold text-gray-700">No products yet</p>
              <p className="text-[12px] text-gray-500 mt-1">Upload your first course, book, or file to start earning.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {products.map((p) => (
                <Link 
                  key={p.id} 
                  to={`/product/${p.id}`}
                  className="flex items-center gap-3 bg-white rounded-[20px] p-3 shadow-sm border border-gray-100 active:scale-[0.98] transition-transform"
                >
                  <div className="w-14 h-14 rounded-xl bg-gray-50 overflow-hidden shrink-0 flex items-center justify-center">
                    {p.thumbnail ? (
                      <img src={p.thumbnail} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Package size={20} className="text-gray-400" />
                    )}
                  </div>
                  
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-bold text-[#1d1d1f] truncate">{p.name}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <p className="text-[13px] font-bold text-[#178a49]">{birr(p.price)}</p>
                      {getStatusBadge((p as any).approval_status || 'pending')}
                    </div>
                  </div>
                  
                  <ChevronRight size={18} className="text-gray-400 shrink-0" />
                </Link>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
