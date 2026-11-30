import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Copy, Check, ShieldCheck, Clock,
  CheckCircle2, Send, Phone, AtSign, KeyRound,
  Smartphone, Building2, Loader2, AlertCircle
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';
import type { Order, OrderItem } from '@/lib/types';

const TELEBIRR_ENABLED = true;

type GatewayOrder = {
  order_ref: string;
  pay_exact_amount: number;
  pay_to: string;
  pay_to_name?: string;
  method: 'telebirr' | 'cbe';
  expires_at: string;
};

// Fallback for a payment session created before the function returned the name.
const ACCOUNT_NAMES: Record<'telebirr' | 'cbe', string> = {
  telebirr: 'TESHOME LEGESE KIROS',
  cbe: 'BINIYAM TADESE WORKU',
};

type Step = 'pick' | 'pay';

export default function PayOrder() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();

  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [step, setStep] = useState<Step>('pick');
  const [gatewayOrder, setGatewayOrder] = useState<GatewayOrder | null>(null);
  const [reference, setReference] = useState('');
  const [creating, setCreating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const reload = async () => {
    if (!id || !user) return;
    const [{ data: o }, { data: it }] = await Promise.all([
      supabase.from('orders').select('*').eq('id', id).maybeSingle(),
      supabase.from('order_items').select('*').eq('order_id', id)
    ]);
    setOrder(o);
    setItems(it ?? []);
    setLoading(false);
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user]);

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      push('Copied', 'success');
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      push('Copy failed', 'error');
    }
  };

  const startPayment = async (method: 'telebirr' | 'cbe') => {
    if (!order) return;
    setCreating(true);
    const { data, error } = await supabase.functions.invoke('gateway-create', {
      body: { order_id: order.id, method }
    });
    setCreating(false);
    if (error || !data || (data as any).error) {
      const msg = (data as any)?.error || error?.message || 'Could not start payment';
      return push(msg, 'error');
    }
    setGatewayOrder(data as GatewayOrder);
    setStep('pay');
    setReference('');
  };

  const verifyPayment = async () => {
    if (!order || !gatewayOrder) return;
    if (reference.trim().length < 6) {
      return push('Enter the reference from your SMS', 'error');
    }
    setLastError(null);
    setVerifying(true);
    const { data, error } = await supabase.functions.invoke('gateway-verify', {
      body: { order_id: order.id, reference: reference.trim() }
    });
    setVerifying(false);
    if (error) {
      setLastError(error.message);
      return;
    }
    const res = data as any;
    if (!res?.ok) {
      setLastError(prettyReason(res?.reason) || 'Verification failed');
      return;
    }
    push('Payment verified', 'success');
    await reload();
  };

  const changeMethod = () => {
    setGatewayOrder(null);
    setReference('');
    setStep('pick');
    setLastError(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="p-8 text-center">
        <p className="font-semibold">Order not found</p>
      </div>
    );
  }

  const paid = order.status === 'paid' || order.status === 'completed';

  if (paid) {
    return (
      <div className="min-h-screen bg-surface px-4 pt-16">
        <div className="max-w-sm mx-auto text-center">
          <div className="w-20 h-20 rounded-3xl bg-accent/12 text-accent flex items-center justify-center mx-auto">
            <CheckCircle2 size={40} />
          </div>
          <h1 className="mt-5 text-xl font-bold">Payment confirmed</h1>
          <p className="mt-1 text-sm text-muted">
            Your products are ready in My Products.
          </p>
          <button
            onClick={() => nav(`/orders/${order.id}`)}
            className="mt-6 w-full h-12 rounded-2xl bg-solid text-onbrand font-semibold"
          >
            View order
          </button>
          <button
            onClick={() => nav('/my-products')}
            className="mt-2 w-full h-12 rounded-2xl bg-surface2 text-fg font-semibold"
          >
            My products
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface">
      <Header desktopOnly />
      <header className="sticky lg:static top-0 bg-surface/95 backdrop-blur z-20 safe-top">
        <div className="px-4 py-3 flex items-center gap-3 lg:max-w-3xl lg:mx-auto">
          <button
            onClick={() => nav(-1)}
            className="w-9 h-9 rounded-full bg-surface2 flex items-center justify-center"
          >
            <ArrowLeft size={16} />
          </button>
          <h1 className="font-bold">Pay order</h1>
        </div>
      </header>

      <div className="px-4 pb-32 lg:max-w-3xl lg:mx-auto">
        <div className="mt-4 bg-solid text-onbrand rounded-3xl p-5">
          <p className="text-xs opacity-80">Amount to send</p>
          <p className="text-3xl font-bold mt-1">
            {birr(gatewayOrder ? gatewayOrder.pay_exact_amount : order.total)}
          </p>
          <p className="text-[11px] opacity-70 mt-2">
            Order #{order.id.slice(0, 8)} · {items.length} item
            {items.length > 1 ? 's' : ''}
          </p>
        </div>

        {(order.contact_email ||
          order.contact_phone ||
          order.contact_telegram ||
          order.contact_account_id) && (
          <section className="mt-6">
            <h2 className="text-sm font-bold text-fg">Delivery info</h2>
            <div className="mt-2 space-y-1.5 text-xs bg-surface2 rounded-2xl p-3">
              {order.contact_email && (
                <Row icon={<AtSign size={12} />} label="Email" value={order.contact_email} />
              )}
              {order.contact_phone && (
                <Row icon={<Phone size={12} />} label="Phone" value={order.contact_phone} />
              )}
              {order.contact_telegram && (
                <Row icon={<Send size={12} />} label="Telegram" value={'@' + order.contact_telegram} />
              )}
              {order.contact_account_id && (
                <Row icon={<KeyRound size={12} />} label="Account" value={order.contact_account_id} />
              )}
            </div>
          </section>
        )}

        {step === 'pick' && (
          <section className="mt-6">
            <h2 className="text-sm font-bold text-fg">Choose payment method</h2>
            <div className="mt-3 grid grid-cols-1 gap-3">
              {TELEBIRR_ENABLED && (
                <button
                  disabled={creating}
                  onClick={() => startPayment('telebirr')}
                  className="rounded-2xl border border-hairline/10 p-4 flex flex-col items-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
                >
                  <div className="w-12 h-12 rounded-2xl bg-accent/12 text-accent flex items-center justify-center">
                    <Smartphone size={22} />
                  </div>
                  <span className="text-sm font-semibold">Telebirr</span>
                </button>
              )}
              <button
                disabled={creating}
                onClick={() => startPayment('cbe')}
                className="rounded-2xl border border-hairline/10 p-4 flex flex-col items-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
              >
                <div className="w-12 h-12 rounded-2xl bg-accent/12 text-accent flex items-center justify-center">
                  <Building2 size={22} />
                </div>
                <span className="text-sm font-semibold">CBE</span>
              </button>
            </div>
            {creating && (
              <div className="mt-4 flex items-center justify-center gap-2 text-xs text-muted">
                <Loader2 size={14} className="animate-spin" />
                Preparing payment…
              </div>
            )}
            {lastError && !creating && (
              <div className="mt-3 flex items-start gap-2 p-3 rounded-2xl bg-danger/[var(--status-tint)] ring-1 ring-danger/[var(--status-ring)] text-danger text-xs">
                <AlertCircle size={14} className="shrink-0 mt-0.5" />
                <p>{lastError}</p>
              </div>
            )}
          </section>
        )}

        {step === 'pay' && gatewayOrder && (
          <>
            <section className="mt-6">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-fg">
                  Send {birr(gatewayOrder.pay_exact_amount)} via{' '}
                  {gatewayOrder.method === 'telebirr' ? 'Telebirr' : 'CBE'}
                </h2>
                <button
                  onClick={changeMethod}
                  className="text-[11px] font-semibold text-accent underline"
                >
                  Change
                </button>
              </div>

              <div className="mt-3 bg-surface2 rounded-2xl p-4 space-y-3">
                <CopyRow
                  label={gatewayOrder.method === 'telebirr' ? 'Number' : 'Account'}
                  value={gatewayOrder.pay_to}
                  onCopy={() => copy(gatewayOrder.pay_to, 'pay_to')}
                  copied={copied === 'pay_to'}
                  mono
                />
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] text-muted">Account name</p>
                    <p className="text-sm font-bold text-fg">
                      {gatewayOrder.pay_to_name || ACCOUNT_NAMES[gatewayOrder.method]}
                    </p>
                  </div>
                </div>
                <div className="border-t border-hairline/10" />
                <CopyRow
                  label="Amount (exact)"
                  value={birr(gatewayOrder.pay_exact_amount)}
                  onCopy={() => copy(String(gatewayOrder.pay_exact_amount), 'amount')}
                  copied={copied === 'amount'}
                />
              </div>

              <div className="mt-3 flex items-start gap-2 p-3 rounded-2xl bg-warn/[var(--status-tint)] ring-1 ring-warn/[var(--status-ring)] text-warn text-[11px]">
                <Clock size={14} className="shrink-0 mt-0.5" />
                <p>
                  Send the exact amount. When you get the SMS confirmation,
                  paste the {gatewayOrder.method === 'telebirr' ? 'reference' : 'link'}{' '}
                  below and tap Verify.
                </p>
              </div>
            </section>

            <section className="mt-6">
              <h2 className="text-sm font-bold text-fg">
                {gatewayOrder.method === 'telebirr'
                  ? 'Paste your transaction reference'
                  : 'Paste your CBE receipt link'}
              </h2>
              <div className="mt-3 space-y-3">
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder={
                    gatewayOrder.method === 'telebirr'
                      ? 'e.g. DIO13ITXCV'
                      : 'https://mbreciept.cbe.com.et/v2-…'
                  }
                  className="inp font-mono"
                  autoCapitalize={gatewayOrder.method === 'telebirr' ? 'characters' : 'none'}
                />
                <button
                  disabled={verifying || reference.trim().length < 6}
                  onClick={verifyPayment}
                  className="w-full h-12 rounded-2xl bg-solid text-onbrand font-semibold disabled:opacity-60 active:scale-[0.98] transition flex items-center justify-center gap-2"
                >
                  {verifying ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Verifying…
                    </>
                  ) : (
                    'Verify payment'
                  )}
                </button>
                {lastError && !verifying && (
                  <div className="flex items-start gap-2 p-3 rounded-2xl bg-danger/[var(--status-tint)] ring-1 ring-danger/[var(--status-ring)] text-danger text-xs">
                    <AlertCircle size={14} className="shrink-0 mt-0.5" />
                    <p>{lastError}</p>
                  </div>
                )}
              </div>
            </section>
          </>
        )}

        <div className="mt-6 flex items-start gap-2 p-3 rounded-2xl bg-surface2 text-fg text-[11px]">
          <ShieldCheck size={14} className="shrink-0 mt-0.5" />
          <p>
            Verified automatically against Telebirr/CBE records. Once confirmed,
            your digital products appear in My Products immediately.
          </p>
        </div>
      </div>
    </div>
  );
}

function prettyReason(reason?: string): string | null {
  if (!reason) return null;
  const r = reason.toLowerCase();

  // Exact matches first
  const exact: Record<string, string> = {
    'order_not_found': 'We could not find this order.',
    'not_your_order': 'This order does not belong to your account.',
    'order_expired': 'This payment window has closed. Please start a new order.',
    'no_amount_in_receipt': 'We could not read the amount on this receipt.',
    'no_receiver_in_receipt': 'We could not read the receiver on this receipt.',
    'no_transaction_id': 'We could not read the reference number on this receipt.',
    'duplicate_transaction': 'This reference was already used on a previous order.',
    'invalid_reference_format': 'That reference format looks wrong. Please check and try again.',
    'reference not found': 'We could not find this transaction. Please check the reference and try again.',
    'receipt host unreachable': 'Telebirr is not reachable right now. Please try again in a moment.',
    'receipt host timeout': 'Telebirr is slow to respond. Please try again in a moment.',
    'receipt host mismatch': 'Receipt check failed. Please try again.',
    'missing_params': 'Something is missing. Please try again.',
    'bad_signature': 'Secure check failed. Please try again.',
    'bad_json': 'Something went wrong. Please try again.',
    'bad_amount': 'Invalid amount. Please try again.',
    'bad_method': 'Invalid payment method. Please try again.',
    'missing_external_ref': 'Order reference missing. Please try again.',
    'unparseable_paid_at': 'We could not read the payment date on this receipt.',
    'CBE receipt not found': 'We could not find this CBE receipt. Please check the link and try again.',
    'invalid CBE receipt reference': 'That CBE link looks wrong. Please paste the full link from your SMS.',
    'CBE auth required — headers may have changed': 'CBE verification is temporarily unavailable. Please try again later.',
    'CBE read timeout': 'CBE is slow to respond. Please try again in a moment.',
    'CBE server error 500': 'CBE is temporarily unavailable. Please try again later.',
    'no gateway order — call gateway-create first': 'Payment session lost. Please tap Change and start over.',
    'Failed to send a request to the Edge Function': 'Connection failed. Please check your internet and try again.',
    'Edge Function returned a non-2xx status code': 'Connection failed. Please check your internet and try again.',
  };
  if (exact[reason]) return exact[reason];
  if (exact[r]) return exact[r];

  // Pattern matches
  if (r.startsWith('invalid_reference'))
    return 'That transaction number is not valid. Please check it and try again.';
  if (r.startsWith('amount_mismatch'))
    return 'The amount you sent does not match this order. Please send the exact amount shown above.';
  if (r.startsWith('receiver_mismatch') || r.startsWith('receiver_tail_mismatch') ||
      r.startsWith('receiver_name_mismatch') || r.startsWith('receiver_phone_suffix_mismatch'))
    return 'This payment was sent to a different account. Please send it to the number shown above.';
  if (r.startsWith('paid_before_order'))
    return 'This payment was made before the order was created. Please try a new order.';
  if (r.startsWith('paid_after_expiry'))
    return 'This payment came after the order expired. Please start a new order.';
  if (r.startsWith('order_status='))
    return 'This order can no longer be paid. Please start a new one.';
  if (r.startsWith('receipt_status='))
    return 'This transaction was not completed successfully.';
  if (r.startsWith('receipt host returned') || r.startsWith('telebirr server error'))
    return 'Telebirr is taking too long to answer. Please tap Verify again in a moment.';
  if (r.startsWith('rate-limited') || r.startsWith('rate_limited'))
    return 'Too many attempts. Please wait a minute and try again.';
  if (r.startsWith('invalid_expected_amount'))
    return 'Invalid amount. Please try again.';
  if (r.startsWith('receipt_status_not_settled'))
    return 'This transaction was not completed successfully.';
  if (r.startsWith('receipt_host_timeout') || r.startsWith('receipt_host_unreachable') ||
      r.startsWith('receipt_host_error'))
    return 'Telebirr is taking too long to answer. Please tap Verify again in a moment.';
  if (r.startsWith('reference_not_found'))
    return 'We could not find this transaction yet. If you have just paid, wait a few seconds and tap Verify again.';
  if (r.startsWith('upstream_rate_limited'))
    return 'Telebirr is checking too many receipts right now. Please wait a minute and tap Verify again.';
  if (r.startsWith('duplicate_transaction') || r.startsWith('already_linked_to'))
    return 'This reference was already used on a previous order.';
  if (r.startsWith('internal'))
    return 'Something went wrong on our side. Please try again.';

  // Fallback — show the raw reason so nothing is silently hidden
  return reason;
}

function Row({
  icon,
  label,
  value
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted">{icon}</span>
      <span className="text-muted w-16">{label}</span>
      <span className="font-medium text-fg truncate">{value}</span>
    </div>
  );
}

function CopyRow({
  label,
  value,
  onCopy,
  copied,
  mono
}: {
  label: string;
  value: string;
  onCopy: () => void;
  copied: boolean;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[11px] text-muted">{label}</p>
        <p className={`text-sm font-bold text-fg truncate ${mono ? 'font-mono' : ''}`}>
          {value}
        </p>
      </div>
      <button
        onClick={onCopy}
        className="shrink-0 w-9 h-9 rounded-xl bg-surface flex items-center justify-center active:scale-95 transition"
      >
        {copied ? <Check size={14} className="text-accent" /> : <Copy size={14} />}
      </button>
    </div>
  );
}
