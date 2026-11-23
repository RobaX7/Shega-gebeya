import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Package, DollarSign, TrendingUp, AlertCircle, ChevronRight, Store } from 'lucide-react';
import Header from '@/components/Header';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import { birr } from '@/lib/utils';
import { requireLogin } from '@/lib/requireLogin';

interface SellerStats {
  totalEarnings: number;
  availableBalance: number;
  pendingBalance: number;
  totalSales: number;
  productCount: number;
}

interface PayoutRequest {
  id: string;
  amount: number;
  status: 'pending' | 'completed' | 'rejected';
  method: string;
  created_at: string;
}

export default function SellerDashboard() {
  const { user, isSeller } = useAuth();
  const navigate = useNavigate();
  const [stats, setStats] = useState<SellerStats>({
    totalEarnings: 0,
    availableBalance: 0,
    pendingBalance: 0,
    totalSales: 0,
    productCount: 0
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      requireLogin();
      return;
    }
    if (!isSeller) {
      navigate('/seller/apply');
      return;
    }
    loadSellerData();
  }, [user, isSeller]);

  async function loadSellerData() {
    setLoading(true);
    try {
      // Get seller's products
      const { data: productsData } = await supabase
        .from('products')
        .select('*')
        .eq('seller_id', user!.id)
        .order('created_at', { ascending: false });

      setProducts(productsData || []);

      // Get seller profile for balances
      const { data: profile } = await supabase
        .from('profiles')
        .select('seller_earnings_total, seller_balance, seller_pending_balance')
        .eq('id', user!.id)
        .single();

      // Get sales count
      const { count: salesCount } = await supabase
        .from('order_items')
        .select('*', { count: 'exact', head: true })
        .eq('seller_id', user!.id);

      // Get recent payouts
      const { data: payoutsData } = await supabase
        .from('seller_payouts')
        .select('*')
        .eq('seller_id', user!.id)
        .order('created_at', { ascending: false })
        .limit(5);

      setStats({
        totalEarnings: profile?.seller_earnings_total || 0,
        availableBalance: profile?.seller_balance || 0,
        pendingBalance: profile?.seller_pending_balance || 0,
        totalSales: salesCount || 0,
        productCount: productsData?.length || 0
      });

      setPayouts(payoutsData || []);
    } catch (err) {
      console.error('Error loading seller data:', err);
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <Header title="Seller Dashboard" backTo="/profile" />

      <div className="max-w-lg mx-auto px-4 py-4 space-y-4">
        {/* Stats Cards */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white rounded-xl p-4 shadow-sm">
            <div className="flex items-center gap-2 text-ink-500 mb-1">
              <DollarSign size={16} />
              <span className="text-xs font-medium">Available</span>
            </div>
            <p className="text-xl font-bold text-ink-900">{birr(stats.availableBalance)}</p>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm">
            <div className="flex items-center gap-2 text-ink-500 mb-1">
              <TrendingUp size={16} />
              <span className="text-xs font-medium">Total Earnings</span>
            </div>
            <p className="text-xl font-bold text-ink-900">{birr(stats.totalEarnings)}</p>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="bg-white rounded-xl p-4 shadow-sm">
          <h3 className="font-semibold text-ink-900 mb-3">Quick Actions</h3>
          <div className="grid grid-cols-2 gap-3">
            <Link
              to="/seller/products/new"
              className="flex items-center gap-2 p-3 rounded-lg bg-brand-50 text-brand-700 font-medium text-sm hover:bg-brand-100 transition-colors"
            >
              <Plus size={18} />
              Add Product
            </Link>
            <Link
              to="/seller/payout"
              className="flex items-center gap-2 p-3 rounded-lg bg-green-50 text-green-700 font-medium text-sm hover:bg-green-100 transition-colors"
            >
              <DollarSign size={18} />
              Withdraw
            </Link>
          </div>
        </div>

        {/* Products Section */}
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
          <div className="p-4 flex items-center justify-between border-b border-gray-100">
            <h3 className="font-semibold text-ink-900 flex items-center gap-2">
              <Package size={18} />
              My Products ({stats.productCount})
            </h3>
            <Link to="/seller/products" className="text-sm text-brand-600 font-medium flex items-center gap-1">
              View all <ChevronRight size={16} />
            </Link>
          </div>

          {products.length === 0 ? (
            <div className="p-8 text-center">
              <Store size={40} className="mx-auto text-ink-300 mb-3" />
              <p className="text-ink-500 text-sm">No products yet</p>
              <Link
                to="/seller/products/new"
                className="inline-block mt-3 text-brand-600 font-medium text-sm"
              >
                Add your first product
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {products.slice(0, 3).map((product) => (
                <div key={product.id} className="p-4 flex items-center gap-3">
                  <img
                    src={product.image_url || '/placeholder-product.png'}
                    alt={product.name}
                    className="w-12 h-12 rounded-lg object-cover bg-gray-100"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-ink-900 text-sm truncate">{product.name}</p>
                    <p className="text-xs text-ink-500">{birr(product.price)}</p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                    product.is_active
                      ? 'bg-green-100 text-green-700'
                      : 'bg-amber-100 text-amber-700'
                  }`}>
                    {product.is_active ? 'Active' : 'Pending'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Payouts */}
        {payouts.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <div className="p-4 border-b border-gray-100">
              <h3 className="font-semibold text-ink-900">Recent Payouts</h3>
            </div>
            <div className="divide-y divide-gray-50">
              {payouts.map((payout) => (
                <div key={payout.id} className="p-4 flex items-center justify-between">
                  <div>
                    <p className="font-medium text-ink-900 text-sm">{birr(payout.amount)}</p>
                    <p className="text-xs text-ink-500">{payout.method}</p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                    payout.status === 'completed'
                      ? 'bg-green-100 text-green-700'
                      : payout.status === 'pending'
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-red-100 text-red-700'
                  }`}>
                    {payout.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pending Balance Info */}
        {stats.pendingBalance > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
            <AlertCircle size={18} className="text-amber-600 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium text-amber-900">
                {birr(stats.pendingBalance)} pending
              </p>
              <p className="text-xs text-amber-700 mt-0.5">
                From recent sales. Available for withdrawal after order confirmation.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}