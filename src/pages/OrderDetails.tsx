import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Clock, CheckCircle2, Copy, AtSign, Phone, Send, KeyRound, Loader2, Mail, Download, RotateCcw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';

export default function OrderDetails() {
  const { id } = useParams();
  const nav = useNavigate();
  const { push } = useToast();
  const { user } = useAuth();
  
  const [order, setOrder] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [productsData, setProductsData] = useState<Record<string, any>>({});
  const [downloading, setDownloading] = useState<string | null>(null);

  // Refund State
  const [refundItem, setRefundItem] = useState<any>(null);
  const [refundReason, setRefundReason] = useState('');
  const [isRefunding, setIsRefunding] = useState(false);

  useEffect(() => {
    (async () => {
      if (!id) return;
      const [{ data: o }, { data: it }] = await Promise.all([
        supabase.from('orders').select('*').eq('id', id).maybeSingle(),
        supabase.from('order_items').select('*').eq('order_id', id)
      ]);
      setOrder(o);
      setItems(it ?? []);

      if (it && it.length > 0) {
        const pIds = it.map(i => i.product_id).filter(Boolean);
        if (pIds.length > 0) {
          // Added seller_id to the select statement
          const { data: pData } = await supabase.from('products').select('id, file_url, disable_sharing, seller_id').in('id', pIds);
          if (pData) {
            const pMap: Record<string, any> = {};
            pData.forEach(p => pMap[p.id] = p);
            setProductsData(pMap);
          }
        }
      }
    })();
  }, [id]);

  const handleDownload = async (productId: string, fileKey: string, disableSharing: boolean) => {
    const isPdf = fileKey.toLowerCase().endsWith('.pdf');
    if (disableSharing && isPdf) {
      nav(`/read/${productId}`);
      return;
    }
    setDownloading(productId);
    try {
      const { data, error } = await supabase.functions.invoke('r2-download', { body: { fileKey } });
      if (error) throw error;
      if (data?.downloadUrl) window.location.href = data.downloadUrl;
    } catch (err) {
      push('Failed to get file. Please contact support.', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const submitRefund = async () => {
    if (!refundReason.trim()) return push('Please enter a reason', 'error');
    
    // Get the seller ID from the product data
    const sellerId = productsData[refundItem.product_id]?.seller_id;
    if (!sellerId) return push('Seller info not found', 'error');

    setIsRefunding(true);
    
    const { error } = await supabase.from('refund_requests').insert({
      order_item_id: refundItem.id,
      user_id: user?.id,
      seller_id: sellerId,
      reason: refundReason
    });

    if (error) push(error.message, 'error');
    else {
      push('Refund request submitted to Admin', 'success');
      setRefundItem(null);
      setRefundReason('');
    }
    setIsRefunding(false);
  };

  const copy = (t: string) => {
    navigator.clipboard.writeText(t);
    push('Copied', 'success');
  };

  return (
    <div className="min-h-screen bg-white">
      <Header desktopOnly />
      <header className="sticky lg:static top-0 bg-white/95 backdrop-blur safe-top z-20 px-4 py-3 flex items-center gap-3 lg:max-w-3xl lg:mx-auto">
        <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-ink-900/5 flex items-center justify-center">
          <ArrowLeft size={16} />
        </button>
        <h1 className="font-bold">Order details</h1>
      </header>

      <div className="px-4 pb-24 lg:max-w-3xl lg:mx-auto">
        {!order ? (
          <p className="mt-6 text-sm text-ink-500">Loading…</p>
        ) : (
          <>
            <div className="mt-4 bg-ink-900/5 rounded-2xl p-4">
              <p className="text-xs text-ink-500">Order</p>
              <p className="font-bold">#{order.id.slice(0, 8)}</p>
              <div className="mt-2">
                <StatusBadge status={order.status} />
              </div>
            </div>

            {order.status === 'paid' && (
              <div className="mt-4 p-4 rounded-2xl bg-blue-50 border border-blue-200 flex items-start gap-2">
                <Loader2 size={16} className="text-blue-700 shrink-0 mt-0.5 animate-spin" />
                <div>
                  <p className="text-sm font-semibold text-blue-900">Payment confirmed</p>
                  <p className="text-xs text-blue-800 mt-0.5">Your digital products are ready below.</p>
                </div>
              </div>
            )}

            {order.status === 'completed' && (
              <div className="mt-4 p-4 rounded-2xl bg-brand-50 border border-brand-200 flex items-start gap-2">
                <CheckCircle2 size={16} className="text-brand-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-brand-900">Your product is active</p>
                  <p className="text-xs text-brand-800 mt-0.5">{order.contact_email ? `Check ${order.contact_email} for access details.` : 'Check the contact info you provided for access details.'}</p>
                </div>
              </div>
            )}

            <div className="mt-4 space-y-2">
              {items.map((it) => {
                const product = productsData[it.product_id];
                const hasFile = !!product?.file_url;
                const isPaid = order.status === 'paid' || order.status === 'completed';

                return (
                  <div key={it.id} className="flex flex-col bg-white rounded-2xl p-3 shadow-card gap-3 border border-gray-100">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-semibold">{it.product_name}</p>
                        <p className="text-[11px] text-ink-500">×{it.quantity}</p>
                      </div>
                      <p className="font-semibold text-sm">{birr(Number(it.unit_price) * it.quantity)}</p>
                    </div>
                    
                    {isPaid && hasFile && (
                      <button
                        onClick={() => handleDownload(it.product_id, product.file_url, product.disable_sharing)}
                        disabled={downloading === it.product_id}
                        className="w-full h-10 rounded-xl bg-brand-600 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-sm"
                      >
                        {downloading === it.product_id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                        {product?.disable_sharing && product.file_url.toLowerCase().endsWith('.pdf') ? 'Read Securely' : 'Download File'}
                      </button>
                    )}

                    {isPaid && (
                      <button
                        onClick={() => setRefundItem(it)}
                        className="w-full h-10 rounded-xl bg-red-50 text-red-600 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-red-100 transition"
                      >
                        <RotateCcw size={14} /> Request Refund
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {refundItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-5 w-full max-w-sm shadow-xl animate-in zoom-in-95 duration-200">
            <h3 className="font-bold text-lg mb-1 text-gray-900">Request Refund</h3>
            <p className="text-xs text-gray-500 mb-4">Why are you requesting a refund for <strong>{refundItem.product_name}</strong>?</p>
            
            <textarea 
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              rows={3} 
              className="w-full border border-gray-200 p-3 rounded-xl text-sm mb-4 outline-none focus:border-red-500 bg-gray-50" 
              placeholder="File corrupted, not as described, etc..." 
            />
            
            <div className="flex gap-2">
              <button onClick={() => { setRefundItem(null); setRefundReason(''); }} className="flex-1 py-3 rounded-xl bg-gray-100 font-bold text-sm text-gray-700">Cancel</button>
              <button onClick={submitRefund} disabled={isRefunding} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold text-sm flex items-center justify-center gap-2">
                {isRefunding ? <Loader2 className="animate-spin" size={16} /> : 'Submit Refund'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = { pending: 'bg-ink-900/10 text-ink-700', payment_pending: 'bg-amber-100 text-amber-800', paid: 'bg-blue-100 text-blue-800', processing: 'bg-blue-100 text-blue-800', completed: 'bg-brand-600 text-white', cancelled: 'bg-red-100 text-red-700', refunded: 'bg-blue-100 text-blue-700' };
  const labels: Record<string, string> = { paid: 'ACTIVATION PENDING', processing: 'ACTIVATING' };
  return <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${map[status] ?? 'bg-ink-900/10'}`}>{labels[status] ?? status.replace('_', ' ')}</span>;
}
