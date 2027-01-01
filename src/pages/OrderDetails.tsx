import { TopBar } from '@/components/ui/Screen';
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { CheckCircle2, Copy, AtSign, Phone, Send, KeyRound, Loader2, Mail, Download, RotateCcw, Package, Wallet, ShieldCheck, Receipt, LifeBuoy, CalendarDays } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { birr, orderCode } from '@/lib/utils';
import { fileKeyFrom } from '@/lib/media';
import { downloadProductFile } from '@/lib/download';
import { openSupportChat } from '@/lib/support';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';

type DeliveryBlock = { label: string; value: string };

/**
 * Everything that counts as "what they bought": the payload a seller attached
 * to this purchase (mail logins, licence keys, links) plus any provider
 * delivery data. The Library view exposes the same rows, so this is the same
 * source of truth, just reachable from the order.
 */
function deliveryBlocks(row: any): DeliveryBlock[] {
  if (!row) return [];
  const out: DeliveryBlock[] = [];
  const seen = new Set<string>();
  const add = (label: string, value: unknown) => {
    if (value === null || value === undefined || value === '') return;
    const text = typeof value === 'string' ? value.trim() : JSON.stringify(value, null, 2);
    if (!text || text === 'null' || text === '{}' || seen.has(text)) return;
    seen.add(text);
    out.push({ label, value: text });
  };

  add(row.content_type === 'credentials' ? 'Account details' : 'Delivered content', row.payload);
  add('Content', row.content);
  add('Delivery details', row.nexus_delivery_data);
  add('Delivery details', row.toolverio_items);
  return out;
}

const stamp = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export default function OrderDetails() {
  const { id } = useParams();
  const nav = useNavigate();
  const { push } = useToast();
  const { user } = useAuth();

  const [order, setOrder] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [productsData, setProductsData] = useState<Record<string, any>>({});
  const [deliveries, setDeliveries] = useState<Record<string, DeliveryBlock[]>>({});
  const [methodName, setMethodName] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const [deliveryItem, setDeliveryItem] = useState<{ name: string; blocks: DeliveryBlock[] } | null>(null);
  const [helpItem, setHelpItem] = useState<any>(null);
  const [supportBusy, setSupportBusy] = useState(false);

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

      if (o?.payment_method_id) {
        const { data: pm } = await supabase.from('payment_methods').select('name').eq('id', o.payment_method_id).maybeSingle();
        setMethodName(pm?.name ?? null);
      }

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

      // The delivered payloads for this order. Same view the Library reads.
      const { data: mine } = await supabase.from('my_products').select('*').eq('order_id', id);
      if (mine) {
        const grouped: Record<string, DeliveryBlock[]> = {};
        for (const row of mine) {
          const blocks = deliveryBlocks(row);
          if (blocks.length === 0) continue;
          grouped[row.product_id] = [...(grouped[row.product_id] ?? []), ...blocks];
        }
        setDeliveries(grouped);
      }
    })();
  }, [id]);

  const handleDownload = async (productId: string, fileUrl: string, disableSharing: boolean, productName: string) => {
    const isPdf = (fileKeyFrom(fileUrl) ?? '').toLowerCase().endsWith('.pdf');
    if (disableSharing && isPdf) {
      nav(`/read/${productId}`);
      return;
    }
    setDownloading(productId);
    try {
      await downloadProductFile(fileUrl, productName);
    } catch {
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

  const startHelp = (item: any) => setHelpItem(item);

  const support = async () => {
    setSupportBusy(true);
    try {
      await openSupportChat(nav, { orderId: order?.id });
      setHelpItem(null);
    } catch (err) {
      push((err as Error).message || 'Could not open the support chat', 'error');
    } finally {
      setSupportBusy(false);
    }
  };

  const isDigitalOrder = items.length > 0 && items.every(it => !!productsData[it.product_id]?.file_url);
  const paymentLabel = methodName ?? (order?.payment_txn_id || order?.payment_reference ? 'Transfer' : 'MelaSeek Wallet');

  return (
    <div className="min-h-screen bg-canvas pb-[calc(100px+env(safe-area-inset-bottom))] desk:pb-20">
      <div className="desk:hidden">
        <TopBar
          title="Order details"
          onBack={() => nav(-1)}
          right={order ? <StatusBadge status={order.status} isDigital={isDigitalOrder} /> : null}
        />
      </div>

      <div className="mx-auto hidden max-w-[900px] items-end justify-between gap-4 px-6 pb-4 pt-8 desk:flex">
        <div className="min-w-0">
          <h1 className="d-title">Order details</h1>
          <p className="mt-1.5 text-[15px] text-muted">
            {order ? `${orderCode(order.id)} · placed ${stamp(order.created_at)}` : 'Loading order…'}
          </p>
        </div>
        {order ? <StatusBadge status={order.status} isDigital={isDigitalOrder} /> : null}
      </div>

      <div className="px-5 pt-4 max-w-lg mx-auto space-y-3 desk:max-w-[900px] desk:px-6 desk:pt-0">
        {!order ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-accent" size={32} /></div>
        ) : (
          <>
            {/* Status banner — only where the pill alone cannot explain what happens next. */}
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

            {/* Items Card */}
            <div className="bg-surface rounded-[20px] p-5 shadow-sm border border-hairline/[0.07]">
              <h3 className="text-[14px] font-extrabold text-fg mb-4 flex items-center gap-2">
                <Package size={16} className="text-accent" /> Items Purchased
              </h3>

              <div className="space-y-4">
                {items.map((it) => {
                  const product = productsData[it.product_id];
                  const hasFile = !!product?.file_url;
                  const isPaid = order.status === 'paid' || order.status === 'completed';
                  const isArchived = product?.approval_status === 'archived';
                  const blocks = deliveries[it.product_id] ?? [];
                  const hasDelivery = blocks.length > 0;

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

                      {isPaid && hasDelivery && (
                        <button
                          onClick={() => setDeliveryItem({ name: it.product_name, blocks })}
                          className="press w-full h-11 rounded-xl bg-solid text-onbrand text-[13px] font-bold flex items-center justify-center gap-2"
                        >
                          <ShieldCheck size={16} /> View delivery
                        </button>
                      )}

                      {isPaid && hasFile && (
                        <button
                          onClick={() => handleDownload(it.product_id, product.file_url, product.disable_sharing, it.product_name)}
                          disabled={downloading === it.product_id}
                          className="press w-full h-11 rounded-xl bg-solid text-onbrand text-[13px] font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                          {downloading === it.product_id ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                          {product?.disable_sharing && product.file_url.toLowerCase().endsWith('.pdf') ? 'Read Securely' : 'Download File'}
                        </button>
                      )}

                      {isPaid && !hasFile && !hasDelivery && (
                        <p className="text-[11.5px] leading-snug text-muted">
                          Delivery details are not available yet. Tap “Need help?” if this takes too long.
                        </p>
                      )}

                      {isPaid && (
                        <button
                          onClick={() => startHelp(it)}
                          className="press self-start text-[12px] font-semibold text-muted underline decoration-hairline/30 underline-offset-2"
                        >
                          Need help?
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Order Info Card */}
            <div className="bg-surface rounded-[20px] p-5 shadow-sm border border-hairline/[0.07]">
              <h3 className="text-[14px] font-extrabold text-fg mb-3.5 flex items-center gap-2">
                <Receipt size={16} className="text-accent" /> Order Information
              </h3>
              <div className="divide-y divide-hairline/[0.07]">
                <MetaRow
                  icon={<KeyRound size={14} />}
                  label="Order ID"
                  value={orderCode(order.id)}
                  onCopy={() => copy(orderCode(order.id))}
                />
                <MetaRow icon={<CalendarDays size={14} />} label="Placed" value={stamp(order.created_at)} />
                {order.paid_at && (
                  <MetaRow icon={<Wallet size={14} />} label="Paid" value={stamp(order.paid_at)} />
                )}
                <MetaRow icon={<Wallet size={14} />} label="Payment" value={paymentLabel} />
              </div>
            </div>

            {/* Delivery Info Card */}
            {(order.contact_email || order.contact_phone || order.contact_telegram || order.contact_account_id) && (
              <div className="bg-surface rounded-[20px] p-5 shadow-sm border border-hairline/[0.07]">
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
              <div className="bg-surface rounded-[20px] p-5 shadow-sm border border-hairline/[0.07]">
                <h3 className="text-[14px] font-extrabold text-fg mb-4 flex items-center gap-2">
                  <Wallet size={16} className="text-accent" /> Payment Details
                </h3>
                <div className="bg-surface2 rounded-xl p-3 flex items-center justify-between">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold text-muted tracking-wide">Transaction ID</p>
                    <code className="text-[12px] font-mono text-fg mt-1 block break-all">{order.payment_txn_id}</code>
                  </div>
                  <button onClick={() => copy(order.payment_txn_id)} className="w-8 h-8 rounded-lg bg-surface shadow-sm flex items-center justify-center text-muted shrink-0 active:scale-95 transition">
                    <Copy size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Total Summary */}
            <div className="bg-inkcard rounded-[20px] p-5 flex items-center justify-between shadow-lg">
              <div>
                <p className="text-[12px] font-semibold text-onink/70 tracking-wide">Total Paid</p>
                <p className="text-[11px] text-onink/50 mt-0.5">Includes all taxes</p>
              </div>
              <p className="text-[24px] font-semibold tracking-tight text-onink">{birr(order.total)}</p>
            </div>
          </>
        )}
      </div>

      {/* Delivery Sheet */}
      {deliveryItem && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
          <div className="absolute inset-0 bg-scrim/55 backdrop-blur-sm" onClick={() => setDeliveryItem(null)} />
          <div className="relative w-full max-w-sm rounded-[24px] bg-surface p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-faint">Your delivery</p>
                <h3 className="mt-0.5 truncate text-[15px] font-semibold text-fg">{deliveryItem.name}</h3>
              </div>
              <button onClick={() => setDeliveryItem(null)} className="press shrink-0 text-[12px] font-semibold text-accent">Done</button>
            </div>

            <div className="mt-3 max-h-72 space-y-2 overflow-auto">
              {deliveryItem.blocks.map((b, i) => (
                <div key={`${b.label}-${i}`} className="rounded-[14px] bg-surface2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-muted">{b.label}</p>
                    <button onClick={() => copy(b.value)} className="press inline-flex items-center gap-1 text-[11.5px] font-semibold text-accent">
                      <Copy size={12} /> Copy
                    </button>
                  </div>
                  <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-fg">
                    {b.value}
                  </pre>
                </div>
              ))}
            </div>

            <p className="mt-3 text-[11px] leading-snug text-muted">
              Keep these details private. Anyone who has them can use what you bought.
            </p>
            <button
              onClick={() => copy(deliveryItem.blocks.map((b) => b.value).join('\n'))}
              className="press mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-solid text-[13px] font-semibold text-onbrand"
            >
              <Copy size={14} /> Copy all
            </button>
          </div>
        </div>
      )}

      {/* Need help? sheet */}
      {helpItem && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
          <div className="absolute inset-0 bg-scrim/55 backdrop-blur-sm" onClick={() => setHelpItem(null)} />
          <div className="relative w-full max-w-sm rounded-[24px] bg-surface p-4 shadow-2xl">
            <div className="px-1.5 pb-2">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-fg">
                <LifeBuoy size={16} className="text-accent" /> Need help?
              </h3>
              <p className="mt-1 text-[12px] text-muted">{helpItem.product_name}</p>
            </div>

            <button
              onClick={support}
              disabled={supportBusy}
              className="press flex w-full items-center justify-between rounded-[14px] bg-surface2 px-3.5 py-3 text-left text-[13.5px] font-semibold text-fg disabled:opacity-60"
            >
              {supportBusy ? 'Opening the chat…' : 'Contact support'}
              {supportBusy
                ? <Loader2 size={14} className="animate-spin text-faint" />
                : <Send size={14} className="text-faint" />}
            </button>

            <button
              onClick={() => { const item = helpItem; setHelpItem(null); setRefundItem(item); }}
              className="press mt-2 flex w-full items-center justify-between rounded-[14px] px-3.5 py-3 text-left text-[13.5px] font-semibold text-danger"
            >
              Request a refund
              <RotateCcw size={14} />
            </button>

            <button
              onClick={() => setHelpItem(null)}
              className="press mt-3 h-11 w-full rounded-full bg-surface2 text-[13px] font-semibold text-fg"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Refund Modal */}
      {refundItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/55 backdrop-blur-sm">
          <div className="bg-surface rounded-[20px] p-6 w-full max-w-sm shadow-2xl animate-in zoom-in-95 duration-200">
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
    <span className={`text-[11px] font-extrabold px-3 py-1.5 rounded-full shadow-sm ${map[displayStatus] ?? 'bg-surface2 text-muted'}`}>
      {displayLabel}
    </span>
  );
}

function MetaRow({ icon, label, value, onCopy }: { icon: React.ReactNode; label: string; value: string; onCopy?: () => void; }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
      <span className="flex shrink-0 items-center gap-2 text-[12px] font-medium text-muted">
        <span className="text-faint">{icon}</span>
        {label}
      </span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-[12.5px] font-semibold text-fg">{value}</span>
        {onCopy && (
          <button onClick={onCopy} aria-label={`Copy ${label}`} className="press grid h-7 w-7 shrink-0 place-items-center rounded-lg text-faint">
            <Copy size={13} />
          </button>
        )}
      </span>
    </div>
  );
}

function InfoRow({ icon, label, value, onCopy }: { icon: React.ReactNode; label: string; value: string; onCopy: () => void; }) {
  return (
    <div className="flex items-center justify-between bg-surface2 p-3 rounded-xl">
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-faint shrink-0">{icon}</span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold text-muted tracking-wide">{label}</p>
          <p className="text-[13px] font-semibold text-fg truncate mt-0.5">{value}</p>
        </div>
      </div>
      <button onClick={onCopy} className="w-8 h-8 rounded-lg bg-surface shadow-sm flex items-center justify-center text-muted shrink-0 active:scale-95 transition">
        <Copy size={14} />
      </button>
    </div>
  );
}
