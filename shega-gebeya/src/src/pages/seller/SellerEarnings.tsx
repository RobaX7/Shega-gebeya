import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Wallet, ArrowUpRight, Clock, CheckCircle, XCircle, DollarSign, TrendingUp, CreditCard } from 'lucide-react';
import Header from '@/components/Header';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { requireLogin } from '@/lib/requireLogin';

interface Earning {
  id: string;
  product_name: string;
  amount: number;
  platform_fee: number;
  net_amount: number;
  created_at: string;
  status: 'pending' | 'available' | 'withdrawn';
}

interface PayoutRequest {
  id: string;
  amount: number;
  method: 'telebirr' | 'cbe' | 'dashen';
  account_info: string;
  status: 'pending' | 'completed' | 'rejected';
  created_at: string;
  processed_at?: string;
  rejection_reason?: string;
}

export default function SellerEarnings() {
  const { user, isSeller } = useAuth();
  const navigate = useNavigate();
  const [earnings, setEarnings] = useState<Earning[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [stats, setStats] = useState({ total: 0, available: 0, pending: 0, withdrawn: 0 });
  const [loading, setLoading] = useState(true);
  const [showPayoutForm, setShowPayoutForm] = useState(false);
  const [payoutForm, setPayoutForm] = useState({ amount: '', method: 'telebirr' as const, account_info: '' });
  const [submitting, setSubmitting] = useState(false);

  if (!user) {
    requireLogin();
    return null;
  }
  if (!isSeller) {
    navigate('/seller/apply');
    return null;
  }

  useEffect(() => {
    loadEarnings();
  }, [user]);

  async function loadEarnings() {
    setLoading(true);
    try {
      // Get seller earnings from order_items where this seller's products were sold
      const { data: items } = await supabase
        .from('order_items')
        .select(`
          id,
          price_at_time,
          quantity,
          created_at,
          products!inner(name, seller_id)
        `)
        .eq('products.seller_id', user!.id)
        .order('created_at', { ascending: false });

      const formatted: Earning[] = (items || []).map((item: any) => {
        const gross = (item.price_at_time || 0) * (item.quantity || 1);
        const fee = gross * 0.15; // 15% platform fee
        return {
          id: item.id,
          product_name: item.products?.name || 'Unknown',
          amount: gross,
          platform_fee: fee,
          net_amount: gross - fee,
          created_at: item.created_at,
          status: 'available' // TODO: implement holding period
        };
      });

      setEarnings(formatted);

      // Calculate stats
      const total = formatted.reduce((s, e) => s + e.net_amount, 0);
      const available = formatted.filter(e => e.status === 'available').reduce((s, e) => s + e.net_amount, 0);
      const pending = formatted.filter(e => e.status === 'pending').reduce((s, e) => s + e.net_amount, 0);
      const withdrawn = formatted.filter(e => e.status === 'withdrawn').reduce((s, e) => s + e.net_amount, 0);

      setStats({ total, available, pending, withdrawn });

      // Load payout requests
      const { data: payoutData } = await supabase
        .from('seller_payouts')
        .select('*')
        .eq('seller_id', user!.id)
        .order('created_at', { ascending: false });

      setPayouts(payoutData || []);
    } catch (err) {
      console.error('Failed to load earnings:', err);
    } finally {
      setLoading(false);
    }
  }

  async function submitPayout(e: React.FormEvent) {
    e.preventDefault();
    const amount = parseFloat(payoutForm.amount);
    if (!amount || amount < 10) {
      alert('Minimum payout is 10 Birr');
      return;
    }
    if (amount > stats.available) {
      alert('Amount exceeds available balance');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.from('seller_payouts').insert({
        seller_id: user!.id,
        amount,
        method: payoutForm.method,
        account_info: payoutForm.account_info,
        status: 'pending'
      });

      if (error) throw error;

      alert('Payout request submitted!');
      setShowPayoutForm(false);
      setPayoutForm({ amount: '', method: 'telebirr', account_info: '' });
      loadEarnings();
    } catch (err: any) {
      alert('Error: ' + (err.message || 'Failed to submit'));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <Header title="Earnings" backTo="/seller" />

      <div className="max-w-lg mx-auto px-4 py-4 space-y-4">
        {/* Stats Cards */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white rounded-xl p-4 shadow-sm">
            <p className="text-xs text-ink-500 mb-1">Total Earnings</p>
            <p className="text-xl font-bold text-ink-900">{stats.total.toFixed(2)} <span className="text-sm font-normal">Birr</span></p>
          </div>
          <div className="bg-brand-50 rounded-xl p-4 border border-brand-200">
            <p className="text-xs text-brand-700 mb-1">Available</p>
            <p className="text-xl font-bold text-brand-700">{stats.available.toFixed(2)} <span className="text-sm font-normal">Birr</span></p>
          </div>
          <div className="bg-amber-50 rounded-xl p-4 border border-amber-200">
            <p className="text-xs text-amber-700 mb-1">Pending</p>
            <p className="text-xl font-bold text-amber-700">{stats.pending.toFixed(2)} <span className="text-sm font-normal">Birr</span></p>
          </div>
          <div className="bg-gray-100 rounded-xl p-4">
            <p className="text-xs text-ink-500 mb-1">Withdrawn</p>
            <p className="text-xl font-bold text-ink-700">{stats.withdrawn.toFixed(2)} <span className="text-sm font-normal">Birr</span></p>
          </div>
        </div>

        {/* Withdraw Button */}
        <button
          onClick={() => setShowPayoutForm(true)}
          disabled={stats.available < 10}
          className="w-full py-3 bg-brand-600 text-white rounded-xl font-semibold hover:bg-brand-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
        >
          <Wallet size={18} />
          Request Payout
        </button>

        {stats.available < 10 && (
          <p className="text-xs text-ink-500 text-center">Minimum payout: 10 Birr</p>
        )}

        {/* Payout Form */}
        {showPayoutForm && (
          <form onSubmit={submitPayout} className="bg-white rounded-xl p-4 shadow-sm space-y-3">
            <h3 className="font-semibold text-ink-900">Request Payout</h3>
            
            <div>
              <label className="block text-sm font-medium text-ink-700 mb-1">Amount (Birr)</label>
              <input
                type="number"
                required
                min="10"
                max={stats.available}
                value={payoutForm.amount}
                onChange={(e) => setPayoutForm({ ...payoutForm, amount: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-ink-700 mb-1">Method</label>
              <select
                value={payoutForm.method}
                onChange={(e) => setPayoutForm({ ...payoutForm, method: e.target.value as any })}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none bg-white"
              >
                <option value="telebirr">Telebirr</option>
                <option value="cbe">CBE Bank</option>
                <option value="dashen">Dashen Bank</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-ink-700 mb-1">Account / Phone Number</label>
              <input
                type="text"
                required
                value={payoutForm.account_info}
                onChange={(e) => setPayoutForm({ ...payoutForm, account_info: e.target.value })}
                placeholder={payoutForm.method === 'telebirr' ? '09xxxxxxxx' : '1000xxxxxxx'}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowPayoutForm(false)}
                className="flex-1 py-2.5 border border-gray-300 rounded-xl font-medium hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-2.5 bg-brand-600 text-white rounded-xl font-medium hover:bg-brand-700 disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit'}
              </button>
            </div>
          </form>
        )}

        {/* Payout History */}
        <div>
          <h3 className="font-semibold text-ink-900 mb-3">Payout History</h3>
          {payouts.length === 0 ? (
            <div className="bg-white rounded-xl p-6 text-center text-ink-500">
              <CreditCard size={32} className="mx-auto mb-2 text-ink-300" />
              <p>No payout requests yet</p>
            </div>
          ) : (
            <div className="space-y-2">
              {payouts.map((p) => (
                <div key={p.id} className="bg-white rounded-xl p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium text-ink-900">{p.amount.toFixed(2)} Birr</p>
                      <p className="text-xs text-ink-500 capitalize">{p.method} • {p.account_info}</p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                      p.status === 'completed' ? 'bg-green-100 text-green-700' :
                      p.status === 'rejected' ? 'bg-red-100 text-red-700' :
                      'bg-amber-100 text-amber-700'
                    }`}>
                      {p.status === 'pending' && <Clock size={12} className="inline mr-1" />}
                      {p.status === 'completed' && <CheckCircle size={12} className="inline mr-1" />}
                      {p.status === 'rejected' && <XCircle size={12} className="inline mr-1" />}
                      {p.status}
                    </span>
                  </div>
                  {p.rejection_reason && (
                    <p className="text-xs text-red-600 mt-2">Reason: {p.rejection_reason}</p>
                  )}
                  <p className="text-xs text-ink-400 mt-1">{new Date(p.created_at).toLocaleDateString()}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Earnings List */}
        <div>
          <h3 className="font-semibold text-ink-900 mb-3">Recent Sales</h3>
          {earnings.length === 0 ? (
            <div className="bg-white rounded-xl p-6 text-center text-ink-500">
              <TrendingUp size={32} className="mx-auto mb-2 text-ink-300" />
              <p>No sales yet</p>
            </div>
          ) : (
            <div className="space-y-2">
              {earnings.slice(0, 20).map((e) => (
                <div key={e.id} className="bg-white rounded-xl p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <p className="font-medium text-ink-900">{e.product_name}</p>
                    <p className="font-semibold text-brand-600">+{e.net_amount.toFixed(2)}</p>
                  </div>
                  <div className="flex items-center justify-between mt-1 text-xs text-ink-500">
                    <span>Gross: {e.amount.toFixed(2)} • Fee: {e.platform_fee.toFixed(2)} (15%)</span>
                    <span>{new Date(e.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}