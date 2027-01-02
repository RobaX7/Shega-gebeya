import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Clock, CheckCircle2, Copy, AtSign, Phone, Send, KeyRound, Loader2, Mail
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';

export default function OrderDetails() {
  const { id } = useParams();
  const nav = useNavigate();
  const { push } = useToast();
  const [order, setOrder] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      if (!id) return;
      const [{ data: o }, { data: it }] = await Promise.all([
        supabase.from('orders').select('*').eq('id', id).maybeSingle(),
        supabase.from('order_items').select('*').eq('order_id', id)
      ]);
      setOrder(o);
      setItems(it ?? []);
    })();
  }, [id]);

  const copy = (t: string) => {
    navigator.clipboard.writeText(t);
    push('Copied', 'success');
  };

  return (
    <div className="min-h-screen bg-white">
      <Header desktopOnly />
      <header className="sticky lg:static top-0 bg-white/95 backdrop-blur safe-top z-20 px-4 py-3 flex items-center gap-3 lg:max-w-3xl lg:mx-auto">
        <button
          onClick={() => nav(-1)}
          className="w-9 h-9 rounded-full bg-ink-900/5 flex items-center justify-center"
        >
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

            {/* Status card per state */}
            {order.status === 'pending' && (
              <button
                onClick={() => nav(`/pay/${order.id}`)}
                className="mt-4 w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold"
              >
                Complete payment
              </button>
            )}

            {order.status === 'payment_pending' && order.payment_txn_id && (
              <div className="mt-4 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-2">
                <Clock size={16} className="text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-amber-900">
                    Payment under review
                  </p>
                  <p className="text-xs text-amber-800 mt-0.5">
                    We're verifying your transaction. You'll be notified once confirmed.
                  </p>
                </div>
              </div>
            )}

            {order.status === 'paid' && (
              <div className="mt-4 p-4 rounded-2xl bg-blue-50 border border-blue-200 flex items-start gap-2">
                <Loader2 size={16} className="text-blue-700 shrink-0 mt-0.5 animate-spin" />
                <div>
                  <p className="text-sm font-semibold text-blue-900">
                    Payment confirmed
                  </p>
                  <p className="text-xs text-blue-800 mt-0.5">
                    We're activating your product now. Check the contact email or phone you
                    provided — activation usually completes within a few hours.
                  </p>
                </div>
              </div>
            )}

            {order.status === 'processing' && (
              <div className="mt-4 p-4 rounded-2xl bg-blue-50 border border-blue-200 flex items-start gap-2">
                <Loader2 size={16} className="text-blue-700 shrink-0 mt-0.5 animate-spin" />
                <div>
                  <p className="text-sm font-semibold text-blue-900">
                    Activation in progress
                  </p>
                  <p className="text-xs text-blue-800 mt-0.5">
                    Our team is setting up your subscription. It'll be ready shortly.
                  </p>
                </div>
              </div>
            )}

            {order.status === 'completed' && (
              <div className="mt-4 p-4 rounded-2xl bg-brand-50 border border-brand-200 flex items-start gap-2">
                <CheckCircle2 size={16} className="text-brand-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-brand-900">
                    Your product is active
                  </p>
                  <p className="text-xs text-brand-800 mt-0.5">
                    {order.contact_email
                      ? `Check ${order.contact_email} for access details.`
                      : 'Check the contact info you provided for access details.'}
                  </p>
                </div>
              </div>
            )}

            {order.status === 'cancelled' && (
              <div className="mt-4 p-4 rounded-2xl bg-red-50 border border-red-200">
                <p className="text-sm font-semibold text-red-900">Order cancelled</p>
                <p className="text-xs text-red-800 mt-0.5">
                  If you were charged, the refund will be credited to your wallet.
                </p>
              </div>
            )}

            {order.status === 'refunded' && (
              <div className="mt-4 p-4 rounded-2xl bg-blue-50 border border-blue-200">
                <p className="text-sm font-semibold text-blue-900">Refunded</p>
                <p className="text-xs text-blue-800 mt-0.5">
                  {birr(order.total)} has been credited to your wallet balance.
                </p>
              </div>
            )}

            {/* Delivery info */}
            {(order.contact_email ||
              order.contact_phone ||
              order.contact_telegram ||
              order.contact_account_id) && (
              <div className="mt-4 bg-white rounded-2xl p-4 shadow-card">
                <div className="flex items-center gap-2">
                  <Mail size={14} className="text-ink-500" />
                  <p className="text-sm font-bold">Delivery info</p>
                </div>
                <div className="mt-2 space-y-1.5">
                  {order.contact_email && (
                    <Row icon={<AtSign size={12} />} label="Email" value={order.contact_email} onCopy={() => copy(order.contact_email)} />
                  )}
                  {order.contact_phone && (
                    <Row icon={<Phone size={12} />} label="Phone" value={order.contact_phone} onCopy={() => copy(order.contact_phone)} />
                  )}
                  {order.contact_telegram && (
                    <Row icon={<Send size={12} />} label="Telegram" value={'@' + order.contact_telegram} onCopy={() => copy('@' + order.contact_telegram)} />
                  )}
                  {order.contact_account_id && (
                    <Row icon={<KeyRound size={12} />} label="Account" value={order.contact_account_id} onCopy={() => copy(order.contact_account_id)} />
                  )}
                </div>
              </div>
            )}

            {/* Payment info */}
            {order.payment_txn_id && (
              <div className="mt-4 bg-white rounded-2xl p-4 shadow-card">
                <p className="text-sm font-bold">Payment</p>
                <p className="text-[11px] text-ink-500 mt-1">Transaction ID</p>
                <div className="flex items-center gap-2 mt-1">
                  <code className="flex-1 text-xs font-mono break-all">
                    {order.payment_txn_id}
                  </code>
                  <button
                    onClick={() => copy(order.payment_txn_id)}
                    className="p-2 rounded-lg bg-ink-900/5"
                  >
                    <Copy size={12} />
                  </button>
                </div>
              </div>
            )}

            {/* Items */}
            <div className="mt-4 space-y-2">
              {items.map((it) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between bg-white rounded-2xl p-3 shadow-card"
                >
                  <div>
                    <p className="text-sm font-semibold">{it.product_name}</p>
                    <p className="text-[11px] text-ink-500">×{it.quantity}</p>
                  </div>
                  <p className="font-semibold text-sm">
                    {birr(Number(it.unit_price) * it.quantity)}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-4 bg-brand-50 text-brand-900 rounded-2xl p-4 flex justify-between">
              <span className="font-bold">Total</span>
              <span className="font-bold">{birr(order.total)}</span>
            </div>

            {order.status === 'completed' && (
              <button
                onClick={() => nav('/my-products')}
                className="mt-4 w-full h-12 rounded-2xl bg-ink-900 text-white font-semibold"
              >
                View my products
              </button>
            )}

            {(order.status === 'paid' || order.status === 'processing') && (
              <div className="mt-4 text-center text-[11px] text-ink-500">
                Need help? Tap Support from My Products.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    pending: 'bg-ink-900/10 text-ink-700',
    payment_pending: 'bg-amber-100 text-amber-800',
    paid: 'bg-blue-100 text-blue-800',
    processing: 'bg-blue-100 text-blue-800',
    completed: 'bg-brand-600 text-white',
    cancelled: 'bg-red-100 text-red-700',
    refunded: 'bg-blue-100 text-blue-700'
  };
  const labels: Record<string, string> = {
    paid: 'ACTIVATION PENDING',
    processing: 'ACTIVATING'
  };
  return (
    <span
      className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${
        map[status] ?? 'bg-ink-900/10'
      }`}
    >
      {labels[status] ?? status.replace('_', ' ')}
    </span>
  );
}

function Row({
  icon,
  label,
  value,
  onCopy
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onCopy: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-ink-500">{icon}</span>
      <span className="text-[11px] text-ink-500 w-16">{label}</span>
      <span className="flex-1 text-xs font-medium truncate">{value}</span>
      <button onClick={onCopy} className="p-1.5 rounded-lg bg-ink-900/5 shrink-0">
        <Copy size={11} />
      </button>
    </div>
  );
}
