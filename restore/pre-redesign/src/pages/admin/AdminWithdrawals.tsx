import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { Loader2, CheckCircle2, XCircle, ChevronDown, ChevronUp, Wallet, User, Package, ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function AdminWithdrawals() {
  const nav = useNavigate();
  const { push } = useToast();
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<any[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadRequests = async () => {
    setLoading(true);
    // Fetch pending withdrawals with seller profile
    const { data, error } = await supabase
      .from('withdrawals')
      .select(`
        *,
        profiles:seller_id (full_name, phone, telegram)
      `)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (error) {
      push(error.message, 'error');
    } else {
      // Fetch seller stats and products for each request
      const enrichedRequests = await Promise.all((data || []).map(async (req) => {
        // Get seller's total sales
        const { data: products } = await supabase.from('products').select('id, name, price').eq('seller_id', req.seller_id);
        const pIds = products?.map(p => p.id) || [];
        
        let totalSales = 0;
        let soldProducts: any[] = [];
        
        if (pIds.length > 0) {
          const { data: items } = await supabase.from('order_items').select('product_name, quantity, unit_price').in('product_id', pIds);
          if (items) {
            totalSales = items.reduce((sum, item) => sum + (Number(item.quantity) * Number(item.unit_price)), 0);
            soldProducts = items;
          }
        }

        return { ...req, totalSales, soldProducts, productCount: products?.length || 0 };
      }));
      setRequests(enrichedRequests);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadRequests();
  }, []);

  const handleAction = async (id: string, status: 'approved' | 'rejected') => {
    setProcessingId(id);
    const { error } = await supabase.from('withdrawals').update({ status }).eq('id', id);
    
    if (error) {
      push(error.message, 'error');
    } else {
      push(`Withdrawal ${status} successfully!`, 'success');
      setRequests(prev => prev.filter(r => r.id !== id));
    }
    setProcessingId(null);
  };

  return (
    <div className="p-4 lg:p-8 max-w-4xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => nav('/admin')} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center hover:bg-gray-200">
          <ArrowLeft size={20} />
        </button>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Withdrawal Requests</h1>
          <p className="text-sm text-gray-500">Review seller stats before paying out.</p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#178a49]" size={32} /></div>
      ) : requests.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center border border-gray-100 shadow-sm">
          <Wallet size={48} className="mx-auto text-gray-300 mb-4" />
          <h3 className="text-lg font-bold text-gray-700">No pending withdrawals</h3>
          <p className="text-sm text-gray-500 mt-1">All seller payouts have been processed.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map(req => (
            <div key={req.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
              {/* Header Row */}
              <div className="p-5 flex flex-wrap items-center justify-between gap-4 bg-gray-50/50">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-[#eef8f3] text-[#178a49] flex items-center justify-center font-bold text-xl">
                    {req.profiles?.full_name?.charAt(0) || 'S'}
                  </div>
                  <div>
                    <p className="font-bold text-gray-900">{req.profiles?.full_name || 'Unknown Seller'}</p>
                    <p className="text-xs text-gray-500">{new Date(req.created_at).toLocaleString()}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">Requested</p>
                  <p className="text-xl font-extrabold text-[#178a49]">{birr(req.amount)}</p>
                </div>
              </div>

              {/* Payout Details */}
              <div className="p-5 grid grid-cols-2 gap-4 border-t border-gray-100">
                <div>
                  <p className="text-xs font-semibold text-gray-500 mb-1">Method</p>
                  <p className="font-medium text-sm capitalize bg-gray-100 inline-block px-2 py-1 rounded-md">{req.account_type}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-gray-500 mb-1">Account / Phone</p>
                  <p className="font-mono font-medium text-sm text-gray-900 bg-gray-100 inline-block px-2 py-1 rounded-md">{req.account_number}</p>
                </div>
              </div>

              {/* Expandable Stats Toggle */}
              <button 
                onClick={() => setExpandedId(expandedId === req.id ? null : req.id)}
                className="w-full py-3 bg-gray-50 text-[13px] font-bold text-blue-600 flex items-center justify-center gap-1 hover:bg-gray-100 transition border-t border-gray-100"
              >
                {expandedId === req.id ? <><ChevronUp size={16}/> Hide Seller Stats</> : <><ChevronDown size={16}/> View Seller Stats & Products</>}
              </button>

              {/* Expanded Stats */}
              {expandedId === req.id && (
                <div className="p-5 bg-blue-50/30 border-t border-gray-100 animate-in slide-in-from-top-2 duration-200">
                  <div className="grid grid-cols-2 gap-4 mb-4">
                    <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm">
                      <p className="text-[11px] font-bold text-gray-500 uppercase">Total Sales Volume</p>
                      <p className="text-lg font-bold text-gray-900">{birr(req.totalSales)}</p>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-sm">
                      <p className="text-[11px] font-bold text-gray-500 uppercase">Active Products</p>
                      <p className="text-lg font-bold text-gray-900">{req.productCount}</p>
                    </div>
                  </div>

                  <p className="text-xs font-bold text-gray-500 uppercase mb-2">Products Sold</p>
                  {req.soldProducts.length === 0 ? (
                    <p className="text-sm text-gray-500 italic">No products sold yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-[150px] overflow-y-auto pr-2">
                      {req.soldProducts.map((p: any, idx: number) => (
                        <div key={idx} className="flex justify-between items-center bg-white p-2 rounded-lg text-sm border border-gray-100">
                          <span className="font-medium text-gray-700 truncate pr-2">{p.product_name} (x{p.quantity})</span>
                          <span className="font-bold text-[#178a49]">{birr(p.unit_price * p.quantity)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Action Buttons */}
              <div className="p-4 border-t border-gray-100 flex gap-3">
                <button 
                  onClick={() => handleAction(req.id, 'rejected')}
                  disabled={processingId === req.id}
                  className="flex-1 py-2.5 rounded-xl font-bold text-sm bg-red-50 text-red-600 hover:bg-red-100 transition flex items-center justify-center gap-2"
                >
                  <XCircle size={16} /> Reject
                </button>
                <button 
                  onClick={() => handleAction(req.id, 'approved')}
                  disabled={processingId === req.id}
                  className="flex-1 py-2.5 rounded-xl font-bold text-sm bg-[#178a49] text-white hover:bg-[#0f7038] transition flex items-center justify-center gap-2 shadow-sm"
                >
                  {processingId === req.id ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />} Approve Payout
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
