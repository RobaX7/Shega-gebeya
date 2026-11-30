import Header from '@/components/Header';
import { TopBar } from '@/components/ui/Screen';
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
    <div className="min-h-screen bg-canvas pb-[calc(100px+env(safe-area-inset-bottom))]">
      <Header desktopOnly />

      <TopBar
        title="Order details"
        onBack={() => nav(-1)}
        right={order ? <StatusBadge status={order.status} isDigital={isDigitalOrder} /> : null}
      />

      <div className="px-4 pt-4 max-w-lg mx-auto space-y-3">
        {order && (
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-faint">
            Order #{order.id.slice(0, 8).toUpperCase()}
          </p>
        )}
        {!order ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-accent" size={32} /></div>
        ) : (
          <>
            {/* Status Banner */}
            {order.status === 'paid' && !isDigitalOrder && (
              <div className="bg-info/[var(--status-tint)] ring-1 ring-info/[var(--status-ring)] p-4 rounded-tile flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-info/15 flex items-center justify-center shrink-0">
                  <Loader2 size={16} className="text-info animate-spin" />
                </div>
                <div>
                  <p className="text-[14px] font-bold text-info">Processing</p>
                  <p className="text-[12px] text-info mt-0.5">We're delivering your order. This usually takes a few hours.</p>
                </div>
              </div>
            )}

            {order.status === 'paid' && isDigitalOrder && (
              <div className="bg-ok/[var(--status-tint)] ring-1 ring-ok/[var(--status-ring)] p-4 rounded-tile flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-ok-solid flex items-center justify-center shrink-0">
                  <CheckCircle2 size={16} className="text-onbrand" />
                </div>
                <div>
                  <p className="text-[14px] font-bold text-fg">Order Completed</p>
                  <p className="text-[12px] text-ok mt-0.5">Your digital files are ready to download below.</p>
                </div>
              </div>
            )}

            {order.status === 'completed' && (
              <div className="bg-ok/[var(--status-tint)] ring-1 ring-ok/[var(--status-ring)] p-4 rounded-tile flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-ok-solid flex items-center justify-center shrink-0">
                  <CheckCircle2 size={16} className="text-onbrand" />
                </div>
                <div>
                  <p className="text-[14px] font-bold text-fg">Order Completed</p>
                  <p className="text-[12px] text-ok mt-0.5">{order.contact_email ? `Check ${order.contact_email} for access details.` : 'Your order has been delivered successfully.'}</p>
                </div>
              </div>
            )}

            {/* Items Card */}
            <div className="bg-surface rounded-bento p-5 shadow-sm border border-hairline/[0.07]">
              <h3 className="text-[14px] font-extrabold text-fg mb-4 flex items-center gap-2">
                <Package size={16} className="text-accent" /> Items Purchased
              </h3>
              
              <div className="space-y-4">
                {items.map((it) => {
                  const product = productsData[it.product_id];
                  const hasFile = !!product?.file_url;
                  const isPaid = order.status === 'paid' || order.status === 'completed';
                  const isArchived = product?.approval_status === 'archived';

                  return (
                    <div key={it.id} className="flex flex-col gap-3 pb-4 border-b border-hairline/[0.07] last:border-0 last:pb-0">
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-[14px] font-bold text-fg">{it.product_name}</p>
                          <p className="text-[12px] text-muted mt-0.5">Qty: {it.quantity}</p>
                        </div>
                        <p className="text-[15px] font-extrabold text-accent">{birr(Number(it.unit_price) * it.quantity)}</p>
                      </div>

                      {isArchived && (
                        <div className="bg-warn/[var(--status-tint)] text-warn text-[11px] p-2.5 rounded-lg ring-1 ring-warn/[var(--status-ring)]">
                          <strong>Warning:</strong> The seller removed this file. Please download it soon.
                        </div>
                      )}
                      
                      {isPaid && hasFile && (
                        <button
                          onClick={() => handleDownload(it.product_id, product.file_url, product.disable_sharing)}
                          disabled={downloading === it.product_id}
                          className="w-full h-11 rounded-xl bg-solid text-onbrand text-[13px] font-bold flex items-center justify-center gap-2 shadow-soft active:scale-95 transition"
                        >
                          {downloading === it.product_id ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                          {product?.disable_sharing && product.file_url.toLowerCase().endsWith('.pdf') ? 'Read Securely' : 'Download File'}
                        </button>
                      )}

                      {isPaid && (
                        <button
                          onClick={() => setRefundItem(it)}
                          className="w-full h-10 rounded-xl bg-danger/10 text-danger text-[13px] font-bold flex items-center justify-center gap-2 hover:bg-danger/20 transition"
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
              <div className="bg-surface rounded-bento p-5 shadow-sm border border-hairline/[0.07]">
                <h3 className="text-[14px] font-extrabold text-fg mb-4 flex items-center gap-2">
                  <Mail size={16} className="text-accent" /> Delivery Information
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
              <div className="bg-surface rounded-bento p-5 shadow-sm border border-hairline/[0.07]">
                <h3 className="text-[14px] font-extrabold text-fg mb-4 flex items-center gap-2">
                  <Wallet size={16} className="text-accent" /> Payment Details
                </h3>
                <div className="bg-surface2 rounded-xl p-3 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-muted uppercase tracking-wide">Transaction ID</p>
                    <code className="text-[12px] font-mono text-fg mt-1 block break-all">{order.payment_txn_id}</code>
                  </div>
                  <button onClick={() => copy(order.payment_txn_id)} className="w-8 h-8 rounded-lg bg-surface shadow-sm flex items-center justify-center text-muted shrink-0 active:scale-95 transition">
                    <Copy size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Total Summary */}
            <div className="bg-inkcard rounded-bento p-5 flex items-center justify-between shadow-lg">
              <div>
                <p className="text-[12px] font-semibold text-onink/70 uppercase tracking-wide">Total Paid</p>
                <p className="text-[11px] text-onink/50 mt-0.5">Includes all taxes</p>
              </div>
              <p className="text-[24px] font-light tracking-tight text-onink">{birr(order.total)}</p>
            </div>
          </>
        )}
      </div>

      {/* Refund Modal */}
      {refundItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/55 backdrop-blur-sm">
          <div className="bg-surface rounded-bento p-6 w-full max-w-sm shadow-2xl animate-in zoom-in-95 duration-200">
            <h3 className="font-extrabold text-[18px] text-fg mb-1">Request Refund</h3>
            <p className="text-[12px] text-muted mb-4">Why are you requesting a refund for <strong>{refundItem.product_name}</strong>?</p>
            
            <textarea 
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              rows={3} 
              className="w-full border border-hairline/10 p-3 rounded-xl text-sm mb-4 outline-none focus:border-danger/60 bg-surface2" 
              placeholder="File corrupted, not as described, etc..." 
            />
            
            <div className="flex gap-2">
              <button onClick={() => { setRefundItem(null); setRefundReason(''); }} className="flex-1 py-3 rounded-xl bg-surface2 font-bold text-[14px] text-fg">Cancel</button>
              <button onClick={submitRefund} disabled={isRefunding} className="flex-1 py-3 rounded-xl bg-danger-solid text-onbrand font-bold text-[14px] flex items-center justify-center gap-2 shadow-sm">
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
  const map: Record<string, string> = { pending: 'bg-surface2 text-muted', payment_pending: 'bg-warn/15 text-warn', paid: 'bg-info/15 text-info', processing: 'bg-info/15 text-info', completed: 'bg-ok/15 text-ok', cancelled: 'bg-danger/15 text-danger', refunded: 'bg-info/15 text-info' };
  const labels: Record<string, string> = { paid: 'ACTIVATION PENDING', processing: 'ACTIVATING' };

  let displayStatus = status;
  let displayLabel = labels[status] ?? status.replace('_', ' ');
  
  if (isDigital && status === 'paid') {
    displayStatus = 'completed';
    displayLabel = 'COMPLETED';
  }

  return (
    <span className={`text-[11px] font-extrabold uppercase tracking-wide px-3 py-1.5 rounded-full shadow-sm ${map[displayStatus] ?? 'bg-surface2 text-muted'}`}>
      {displayLabel}
    </span>
  );
}

function InfoRow({ icon, label, value, onCopy }: { icon: React.ReactNode; label: string; value: string; onCopy: () => void; }) {
  return (
    <div className="flex items-center justify-between bg-surface2 p-3 rounded-xl">
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-faint shrink-0">{icon}</span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold text-muted uppercase tracking-wide">{label}</p>
          <p className="text-[13px] font-semibold text-fg truncate mt-0.5">{value}</p>
        </div>
      </div>
      <button onClick={onCopy} className="w-8 h-8 rounded-lg bg-surface shadow-sm flex items-center justify-center text-muted shrink-0 active:scale-95 transition">
        <Copy size={14} />
      </button>
    </div>
  );
}
