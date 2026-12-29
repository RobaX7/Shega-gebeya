import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Clock, CheckCircle2, Copy, AtSign, Phone, Send, KeyRound, Loader2, Mail, Download, RotateCcw, Package, Hash, Wallet, ShieldCheck } from 'lucide-react';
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
          const { data: pData } = await supabase.from('products').select('id, file_url, disable_sharing, seller_id, approval_status, archived_at').in('id', pIds);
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
      push('Failed to get file.', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const submitRefund = async () => {
    if (!refundReason.trim()) return push('Please enter a reason', 'error');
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

  const isDigitalOrder = items.length > 0 && items.every(it => !!productsData[it.product_id]?.file_url);

  return (
    <div className="min-h-screen bg-[#f8fafc] font-outfit pb-24">
      <Header desktopOnly />
      
      {/* Header */}
      <div className="bg-white px-4 py-4 flex items-center justify-between sticky top-0 z-30 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => nav(-1)} className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center text-gray-600 active:scale-95 transition">
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="text-[18px] font-bold text-[#1d1d1f]">Order Details</h1>
            <p className="text-[11px] text-gray-500 font-medium">#{order?.id.slice(0, 8) || 'Loading...'}</p>
          </div>
        </div>
        {order && <StatusBadge status={order.status} isDigital={isDigitalOrder} />}
      </div>

      <div className="px-4 pt-6 max-w-lg mx-auto space-y-5">
        {!order ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-[#178a49]" size={32} /></div>
        ) : (
          <>
            {/* Status Banner */}
            {order.status === 'paid' && !isDigitalOrder && (
              <div className="bg-blue-50 border border-blue-200 p-4 rounded-[20px] flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                  <Loader2 size={16} className="text-blue-700 animate-spin" />
                </div>
                <div>
                  <p className="text-[14px] font-bold text-blue-900">Processing</p>
                  <p className="text-[12px] text-blue-800 mt-0.5">We're delivering your order. This usually takes a few hours.</p>
                </div>
              </div>
            )}

            {order.status === 'paid' && isDigitalOrder && (
              <div className="bg-[#eef8f3] border border-[#178a49]/20 p-4 rounded-[20px] flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-[#178a49] flex items-center justify-center shrink-0 shadow-sm">
                  <CheckCircle2 size={16} className="text-white" />
                </div>
                <div>
                  <p className="text-[14px] font-bold text-[#0a4a26]">Order Completed</p>
                  <p className="text-[12px] text-[#178a49] mt-0.5">Your digital files are ready to download below.</p>
                </div>
              </div>
            )}

            {order.status === 'completed' && (
              <div className="bg-[#eef8f3] border border-[#178a49]/20 p-4 rounded-[20px] flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-[#178a49] flex items-center justify-center shrink-0 shadow-sm">
                  <CheckCircle2 size={16} className="text-white" />
                </div>
                <div>
                  <p className="text-[14px] font-bold text-[#0a4a26]">Order Completed</p>
                  <p className="text-[12px] text-[#178a49] mt-0.5">{order.contact_email ? `Check ${order.contact_email} for access details.` : 'Your order has been delivered successfully.'}</p>
                </div>
              </div>
            )}

            {/* Items Card */}
            <div className="bg-white rounded-[24px] p-5 shadow-sm border border-gray-100">
              <h3 className="text-[14px] font-extrabold text-[#1d1d1f] mb-4 flex items-center gap-2">
                <Package size={16} className="text-[#178a49]" /> Items Purchased
              </h3>
              
              <div className="space-y-4">
                {items.map((it) => {
                  const product = productsData[it.product_id];
                  const hasFile = !!product?.file_url;
                  const isPaid = order.status === 'paid' || order.status === 'completed';
                  const isArchived = product?.approval_status === 'archived';

                  return (
                    <div key={it.id} className="flex flex-col gap-3 pb-4 border-b border-gray-100 last:border-0 last:pb-0">
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-[14px] font-bold text-[#1d1d1f]">{it.product_name}</p>
                          <p className="text-[12px] text-gray-500 mt-0.5">Qty: {it.quantity}</p>
                        </div>
                        <p className="text-[15px] font-extrabold text-[#178a49]">{birr(Number(it.unit_price) * it.quantity)}</p>
                      </div>

                      {isArchived && (
                        <div className="bg-amber-50 text-amber-800 text-[11px] p-2.5 rounded-lg border border-amber-200">
                          <strong>Warning:</strong> The seller removed this file. Please download it soon.
                        </div>
                      )}
                      
                      {isPaid && hasFile && (
                        <button
                          onClick={() => handleDownload(it.product_id, product.file_url, product.disable_sharing)}
                          disabled={downloading === it.product_id}
                          className="w-full h-11 rounded-xl bg-[#178a49] text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_4px_12px_-4px_rgba(23,138,73,0.4)] active:scale-95 transition"
                        >
                          {downloading === it.product_id ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                          {product?.disable_sharing && product.file_url.toLowerCase().endsWith('.pdf') ? 'Read Securely' : 'Download File'}
                        </button>
                      )}

                      {isPaid && (
                        <button
                          onClick={() => setRefundItem(it)}
                          className="w-full h-10 rounded-xl bg-red-50 text-red-600 text-[13px] font-bold flex items-center justify-center gap-2 hover:bg-red-100 transition"
                        >
                          <RotateCcw size={14} /> Request Refund
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Delivery Info Card */}
            {(order.contact_email || order.contact_phone || order.contact_telegram || order.contact_account_id) && (
              <div className="bg-white rounded-[24px] p-5 shadow-sm border border-gray-100">
                <h3 className="text-[14px] font-extrabold text-[#1d1d1f] mb-4 flex items-center gap-2">
                  <Mail size={16} className="text-[#178a49]" /> Delivery Information
                </h3>
                <div className="space-y-3">
                  {order.contact_email && <InfoRow icon={<AtSign size={14} />} label="Email" value={order.contact_email} onCopy={() => copy(order.contact_email)} />}
                  {order.contact_phone && <InfoRow icon={<Phone size={14} />} label="Phone" value={order.contact_phone} onCopy={() => copy(order.contact_phone)} />}
                  {order.contact_telegram && <InfoRow icon={<Send size={14} />} label="Telegram" value={'@' + order.contact_telegram} onCopy={() => copy('@' + order.contact_telegram)} />}
                  {order.contact_account_id && <InfoRow icon={<KeyRound size={14} />} label="Account" value={order.contact_account_id} onCopy={() => copy(order.contact_account_id)} />}
                </div>
              </div>
            )}

            {/* Payment Info Card */}
            {order.payment_txn_id && (
              <div className="bg-white rounded-[24px] p-5 shadow-sm border border-gray-100">
                <h3 className="text-[14px] font-extrabold text-[#1d1d1f] mb-4 flex items-center gap-2">
                  <Wallet size={16} className="text-[#178a49]" /> Payment Details
                </h3>
                <div className="bg-gray-50 rounded-xl p-3 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Transaction ID</p>
                    <code className="text-[12px] font-mono text-gray-800 mt-1 block break-all">{order.payment_txn_id}</code>
                  </div>
                  <button onClick={() => copy(order.payment_txn_id)} className="w-8 h-8 rounded-lg bg-white shadow-sm flex items-center justify-center text-gray-600 shrink-0 active:scale-95 transition">
                    <Copy size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Total Summary */}
            <div className="bg-[#0a4a26] rounded-[24px] p-5 flex items-center justify-between shadow-lg">
              <div>
                <p className="text-[12px] font-semibold text-white/70 uppercase tracking-wide">Total Paid</p>
                <p className="text-[11px] text-white/50 mt-0.5">Includes all taxes</p>
              </div>
              <p className="text-[24px] font-extrabold text-white">{birr(order.total)}</p>
            </div>
          </>
        )}
      </div>

      {/* Refund Modal */}
      {refundItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-[24px] p-6 w-full max-w-sm shadow-2xl animate-in zoom-in-95 duration-200">
            <h3 className="font-extrabold text-[18px] text-[#1d1d1f] mb-1">Request Refund</h3>
            <p className="text-[12px] text-gray-500 mb-4">Why are you requesting a refund for <strong>{refundItem.product_name}</strong>?</p>
            
            <textarea 
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              rows={3} 
              className="w-full border border-gray-200 p-3 rounded-xl text-sm mb-4 outline-none focus:border-red-500 bg-gray-50" 
              placeholder="File corrupted, not as described, etc..." 
            />
            
            <div className="flex gap-2">
              <button onClick={() => { setRefundItem(null); setRefundReason(''); }} className="flex-1 py-3 rounded-xl bg-gray-100 font-bold text-[14px] text-gray-700">Cancel</button>
              <button onClick={submitRefund} disabled={isRefunding} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold text-[14px] flex items-center justify-center gap-2 shadow-sm">
                {isRefunding ? <Loader2 className="animate-spin" size={16} /> : 'Submit Refund'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status, isDigital }: { status: string, isDigital: boolean }) {
  const map: Record<string, string> = { pending: 'bg-ink-900/10 text-ink-700', payment_pending: 'bg-amber-100 text-amber-800', paid: 'bg-blue-100 text-blue-800', processing: 'bg-blue-100 text-blue-800', completed: 'bg-[#178a49] text-white', cancelled: 'bg-red-100 text-red-700', refunded: 'bg-blue-100 text-blue-700' };
  const labels: Record<string, string> = { paid: 'ACTIVATION PENDING', processing: 'ACTIVATING' };

  let displayStatus = status;
  let displayLabel = labels[status] ?? status.replace('_', ' ');
  
  if (isDigital && status === 'paid') {
    displayStatus = 'completed';
    displayLabel = 'COMPLETED';
  }

  return (
    <span className={`text-[11px] font-extrabold uppercase tracking-wide px-3 py-1.5 rounded-full shadow-sm ${map[displayStatus] ?? 'bg-ink-900/10'}`}>
      {displayLabel}
    </span>
  );
}

function InfoRow({ icon, label, value, onCopy }: { icon: React.ReactNode; label: string; value: string; onCopy: () => void; }) {
  return (
    <div className="flex items-center justify-between bg-gray-50 p-3 rounded-xl">
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-gray-400 shrink-0">{icon}</span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">{label}</p>
          <p className="text-[13px] font-semibold text-gray-900 truncate mt-0.5">{value}</p>
        </div>
      </div>
      <button onClick={onCopy} className="w-8 h-8 rounded-lg bg-white shadow-sm flex items-center justify-center text-gray-600 shrink-0 active:scale-95 transition">
        <Copy size={14} />
      </button>
    </div>
  );
}
