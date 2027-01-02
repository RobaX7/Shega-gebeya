import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Copy, Check, ShieldCheck, Clock,
  CheckCircle2, Loader2, AlertCircle, AlertTriangle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr, orderCode } from '@/lib/utils';
import { hapticTap } from '@/lib/haptics';
import type { Order, OrderItem } from '@/lib/types';
import { prettyReason } from '@/lib/paymentReason';
import Header from '@/components/Header';

const TELEBIRR_ENABLED = true;
const METHOD_KEY = 'shega_pay_method';

type Method = 'telebirr' | 'cbe';

type GatewayOrder = {
  order_ref: string;
  pay_exact_amount: number;
  pay_to: string;
  pay_to_name?: string;
  method: Method;
  expires_at: string;
};

// Fallback for a payment session created before the function returned the name.
const ACCOUNT_NAMES: Record<Method, string> = {
  telebirr: 'TESHOME LEGESE KIROS',
  cbe: 'BINIYAM TADESE WORKU',
};

const METHOD_LABEL: Record<Method, string> = {
  telebirr: 'Telebirr',
  cbe: 'CBE',
};

const METHOD_SUBTITLE: Record<Method, string> = {
  telebirr: 'Pay with your Telebirr account',
  cbe: 'Pay with a bank transfer',
};

type Step = 'pick' | 'pay';

function readSavedMethod(): Method | null {
  try {
    const saved = localStorage.getItem(METHOD_KEY);
    return saved === 'telebirr' || saved === 'cbe' ? saved : null;
  } catch {
    return null;
  }
}

export default function PayOrder() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();

  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [step, setStep] = useState<Step>('pick');
  const [selectedMethod, setSelectedMethod] = useState<Method | null>(readSavedMethod);
  const [gatewayOrder, setGatewayOrder] = useState<GatewayOrder | null>(null);
  const [reference, setReference] = useState('');
  const [creating, setCreating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [pendingVerification, setPendingVerification] = useState(false);
  const [configured, setConfigured] = useState<Record<Method, { number: string; holder: string } | null>>({
    telebirr: null,
    cbe: null,
  });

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

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('payment_methods')
        .select('*')
        .eq('is_active', true)
        .order('updated_at', { ascending: false });
      if (!Array.isArray(data)) return;
      const next: Record<Method, { number: string; holder: string } | null> = { telebirr: null, cbe: null };
      for (const r of data as any[]) {
        const name = String(r?.name ?? '').toLowerCase();
        const num = String(r?.account_number ?? '').replace(/\D/g, '');
        // Classify by name/account shape only. The `kind` column has a wrong
        // default ('telebirr') and was causing CBE rows to be misread as
        // Telebirr, so admin edits never reached the CBE checkout slot.
        let isCbe = false;
        if (name.includes('cbe') || name.includes('commercial')) isCbe = true;
        else if (num.startsWith('1000') && num.length >= 10) isCbe = true;
        const key: Method = isCbe ? 'cbe' : 'telebirr';
        if (!next[key] && r?.account_number) {
          next[key] = { number: String(r.account_number), holder: String(r.account_holder ?? '') };
        }
      }
      setConfigured(next);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      hapticTap();
      setCopied(key);
      push('Copied', 'success');
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      push('Copy failed', 'error');
    }
  };

  const startPayment = async (method: Method) => {
    if (!order) return;
    setCreating(true);
    setLastError(null);
    setPendingVerification(false);
    const { data, error } = await supabase.functions.invoke('gateway-create', {
      body: { order_id: order.id, method }
    });
    setCreating(false);
    if (error || !data || (data as any).error) {
      const msg = (data as any)?.error || error?.message || 'Could not start payment';
      setLastError(msg);
      return push(msg, 'error');
    }
    try { localStorage.setItem(METHOD_KEY, method); } catch { /* ignore */ }
    setGatewayOrder(data as GatewayOrder);
    setStep('pay');
    setReference('');
  };

  // An automatic check that fails must reach the admin panel, even when the
  // buyer closes the page right after. A failure is never a reason to block the
  // buyer from trying again, so errors here stay silent.
  const logFailure = async (reason: string, gateway: GatewayOrder) => {
    if (!order || !user) return;
    try {
      await supabase.from('payment_failures').upsert({
        order_id: order.id,
        user_id: user.id,
        method: gateway.method,
        reference: reference.trim(),
        reason,
        amount: Number(gateway.pay_exact_amount),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'order_id,reference' });
    } catch { /* the buyer's page must not break on a log write */ }
  };

  const closeOpenFailures = async (orderId: string) => {
    try {
      await supabase
        .from('payment_failures')
        .update({ status: 'closed', resolved_at: new Date().toISOString() })
        .eq('order_id', orderId)
        .eq('status', 'open');
    } catch { /* ignore */ }
  };

  const verifyPayment = async () => {
    if (!order || !gatewayOrder) return;
    if (reference.trim().length < 6) {
      return push('Enter the reference from your SMS', 'error');
    }
    setLastError(null);
    setPendingVerification(false);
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
      const reason = prettyReason(res?.reason) || 'Verification failed';
      setLastError(reason);
      setPendingVerification(/not find this transaction|reference_not_found|not found yet|pending/i.test(reason));
      void logFailure(reason, gatewayOrder);
      return;
    }
    push('Payment verified', 'success');
    void closeOpenFailures(order.id);
    await reload();
  };

  const changeMethod = () => {
    setGatewayOrder(null);
    setReference('');
    setStep('pick');
    setLastError(null);
    setPendingVerification(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas px-5">
        <div className="pt-safe flex items-center gap-3 py-3">
          <div className="skeleton h-9 w-9 rounded-full" />
          <div className="skeleton h-6 w-32 rounded-full" />
        </div>
        <div className="mx-auto max-w-lg">
          <div className="skeleton mt-4 h-36 rounded-[20px]" />
          <div className="skeleton mt-4 h-20 rounded-[20px]" />
          <div className="skeleton mt-5 h-5 w-36 rounded-full" />
          <div className="skeleton mt-3 h-20 rounded-[20px]" />
          <div className="skeleton mt-2 h-20 rounded-[20px]" />
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-canvas px-5">
        <div className="pt-safe flex items-center gap-3 py-3">
          <button onClick={() => nav(-1)} aria-label="Back" className="grid h-9 w-9 place-items-center rounded-full bg-surface2 text-fg">
            <ArrowLeft size={16} />
          </button>
          <h1 className="text-[22px] font-semibold tracking-tight text-fg">Pay order</h1>
        </div>
        <div className="card mx-auto mt-10 max-w-sm p-6 text-center">
          <AlertCircle size={26} className="mx-auto text-danger" />
          <p className="mt-3 text-[16px] font-semibold text-fg">Order not found</p>
          <p className="mt-1 text-[13px] text-muted">This order may no longer be available.</p>
          <button onClick={() => nav('/orders')} className="press mt-5 h-11 w-full rounded-full bg-solid text-[14px] font-semibold text-onbrand">
            View orders
          </button>
        </div>
      </div>
    );
  }

  const paid = order.status === 'paid' || order.status === 'completed';

  if (paid) {
    return (
      <div className="min-h-screen bg-canvas px-5 pt-16">
        <div className="mx-auto max-w-sm text-center">
          <div className="mx-auto grid h-20 w-20 place-items-center rounded-[24px] bg-ok/[var(--status-tint)] text-ok">
            <CheckCircle2 size={40} />
          </div>
          <h1 className="mt-5 text-xl font-semibold text-fg">Payment confirmed</h1>
          <p className="mt-1 text-sm text-muted">Your products are ready in My Products.</p>
          <button
            onClick={() => nav(`/orders/${order.id}`)}
            className="press mt-6 h-12 w-full rounded-full bg-solid font-semibold text-onbrand"
          >
            View order
          </button>
          <button
            onClick={() => nav('/my-products')}
            className="press mt-2 h-12 w-full rounded-full bg-surface2 font-semibold text-fg"
          >
            My products
          </button>
        </div>
      </div>
    );
  }

  const payable = gatewayOrder ? gatewayOrder.pay_exact_amount : order.total;
  const canContinue = !!selectedMethod && selectedMethod !== null && !creating;
  const totalItems = items.reduce((n, item) => n + (item.quantity || 1), 0);

  return (
    <div className="min-h-screen bg-canvas pb-[calc(128px+env(safe-area-inset-bottom))] desk:pb-16">
      <Header desktopOnly />
      <div className="safe-top sticky top-0 z-20 bg-canvas/90 backdrop-blur-xl desk:hidden">
        <div className="mx-auto flex max-w-lg items-center gap-3 px-5 py-3">
          <button
            onClick={() => nav(-1)}
            aria-label="Back"
            className="press grid h-9 w-9 place-items-center rounded-full bg-surface2 text-fg"
          >
            <ArrowLeft size={17} />
          </button>
          <h1 className="text-[22px] font-semibold tracking-tight text-fg">Pay order</h1>
        </div>
      </div>

      <div className="mx-auto w-full max-w-lg px-5 desk:max-w-[680px] desk:px-0 desk:pt-8">
        <div className="hidden desk:mb-5 desk:block">
          <h1 className="d-title">Pay order</h1>
          <p className="mt-1.5 text-[15px] text-muted">Send the amount, then confirm the reference.</p>
        </div>
        <section className="card mt-3 p-5">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            <p className="text-[12px] font-medium text-muted">Amount to pay</p>
          </div>
          <p className="tnum mt-2 text-[34px] font-bold leading-none tracking-tight text-fg">
            {birr(payable)}
          </p>
          <p className="mt-2 text-[12px] text-muted">
            Order {orderCode(order.id)} · {totalItems} item{totalItems === 1 ? '' : 's'}
          </p>
        </section>

        {step === 'pay' && gatewayOrder && (
          <section className="mt-3 flex items-start gap-2 rounded-[16px] bg-warn/[var(--status-tint)] p-3 text-warn ring-1 ring-warn/[var(--status-ring)]">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <p className="text-[12px] leading-relaxed">
              Send the money from your {METHOD_LABEL[gatewayOrder.method]} account only. A transfer
              from another bank or wallet cannot be checked automatically. It goes to our team and we
              check it by hand, so it takes longer.
            </p>
          </section>
        )}

        {step === 'pick' && (
          <>
            <section className="mt-5">
              <h2 className="px-1 text-[14px] font-semibold text-fg">Payment method</h2>
              <div className="mt-2.5 space-y-2">
                {TELEBIRR_ENABLED && (
                  <MethodRow
                    method="telebirr"
                    selected={selectedMethod === 'telebirr'}
                    disabled={creating}
                    onSelect={() => { setSelectedMethod('telebirr'); setLastError(null); }}
                  />
                )}
                <MethodRow
                  method="cbe"
                  selected={selectedMethod === 'cbe'}
                  disabled={creating}
                  onSelect={() => { setSelectedMethod('cbe'); setLastError(null); }}
                />
              </div>

              {creating && (
                <p className="mt-3 flex items-center justify-center gap-2 text-[12px] text-muted">
                  <Loader2 size={14} className="animate-spin" /> Preparing payment…
                </p>
              )}
              {lastError && !creating && (
                <div className="mt-3 flex items-start gap-2 rounded-[16px] bg-danger/[var(--status-tint)] p-3 text-danger ring-1 ring-danger/[var(--status-ring)]">
                  <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  <p className="text-[12px] leading-relaxed">{lastError}</p>
                </div>
              )}
            </section>

            <p className="mt-4 flex items-start gap-2 px-1 text-[11.5px] leading-relaxed text-muted">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-accent" />
              Verified automatically against Telebirr/CBE records. Once confirmed, your digital products appear in My Products immediately.
            </p>
          </>
        )}

        {step === 'pay' && gatewayOrder && (
          <>
            <div className="mt-5 flex items-center justify-between px-1">
              <h2 className="text-[14px] font-semibold text-fg">
                Pay with {METHOD_LABEL[gatewayOrder.method]}
              </h2>
              <button onClick={changeMethod} className="press text-[12px] font-semibold text-accent">
                Change
              </button>
            </div>

            {/* Step 1 — the only thing the user has to send. */}
            <section className="card mt-2.5 overflow-hidden">
              <div className="flex items-center gap-2.5 border-b border-hairline/[0.08] px-4 py-3">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/10 text-[10.5px] font-bold text-accent">1</span>
                <p className="text-[12.5px] font-semibold text-fg">Send the money</p>
              </div>

              <div className="p-4">
                <dl className="divide-y divide-hairline/[0.08]">
                  <div className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0">
                    <dt className="shrink-0 text-[12px] text-muted">Amount</dt>
                    <dd className="tnum text-[16px] font-semibold text-fg">
                      {birr(gatewayOrder.pay_exact_amount)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-2.5">
                    <dt className="shrink-0 text-[12px] text-muted">Account</dt>
                    <dd className="break-all text-right font-mono text-[16px] font-semibold tracking-tight text-fg">
                      {configured[gatewayOrder.method]?.number || gatewayOrder.pay_to}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 py-2.5 last:pb-0">
                    <dt className="shrink-0 text-[12px] text-muted">Account holder</dt>
                    <dd className="text-right text-[12.5px] font-medium text-fg">
                      {configured[gatewayOrder.method]?.holder || gatewayOrder.pay_to_name || ACCOUNT_NAMES[gatewayOrder.method]}
                    </dd>
                  </div>
                </dl>

                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => copy(configured[gatewayOrder.method]?.number || gatewayOrder.pay_to, 'pay_to')}
                    className="press flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-surface2 text-[12.5px] font-semibold text-fg"
                  >
                    {copied === 'pay_to' ? <Check size={14} className="text-accent" /> : <Copy size={14} />}
                    {copied === 'pay_to' ? 'Copied' : 'Copy number'}
                  </button>
                  <button
                    type="button"
                    onClick={() => copy(String(gatewayOrder.pay_exact_amount), 'amount')}
                    className="press flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-surface2 text-[12.5px] font-semibold text-fg"
                  >
                    {copied === 'amount' ? <Check size={14} className="text-accent" /> : <Copy size={14} />}
                    {copied === 'amount' ? 'Copied' : 'Copy amount'}
                  </button>
                </div>
              </div>
            </section>

            {/* Step 2 — prove it, inside the same card as the field. */}
            <section className="card mt-3 p-4">
              <div className="flex items-center gap-2.5">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/10 text-[10.5px] font-bold text-accent">2</span>
                <p className="text-[12.5px] font-semibold text-fg">
                  {gatewayOrder.method === 'telebirr'
                    ? 'Enter the reference from your SMS'
                    : 'Paste the link from your CBE receipt'}
                </p>
              </div>

              <input
                aria-label={gatewayOrder.method === 'telebirr' ? 'Transaction reference' : 'CBE receipt link'}
                value={reference}
                onChange={(e) => { setReference(e.target.value); setLastError(null); setPendingVerification(false); }}
                placeholder={gatewayOrder.method === 'telebirr' ? 'e.g. DIO13ITXCV' : 'https://mbreciept.cbe.com.et/v2-…'}
                className="inp mt-3 font-mono"
                autoCapitalize={gatewayOrder.method === 'telebirr' ? 'characters' : 'none'}
              />
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                {gatewayOrder.method === 'telebirr'
                  ? 'The reference is in the confirmation SMS you get after sending.'
                  : 'The link is in the confirmation e-mail or SMS you get after sending.'}
              </p>

              {pendingVerification && (
                <div className="mt-3 flex items-start gap-2 rounded-[16px] bg-warn/[var(--status-tint)] p-3 text-warn ring-1 ring-warn/[var(--status-ring)]">
                  <Clock size={14} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[12.5px] font-semibold">Payment pending verification</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed">We could not confirm it yet. If you have just paid, wait a moment and verify again.</p>
                  </div>
                </div>
              )}
              {lastError && !pendingVerification && (
                <div className="mt-3 flex items-start gap-2 rounded-[16px] bg-danger/[var(--status-tint)] p-3 text-danger ring-1 ring-danger/[var(--status-ring)]">
                  <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  <p className="text-[12px] leading-relaxed">{lastError}</p>
                </div>
              )}
            </section>

            <p className="mt-4 flex items-start gap-2 px-1 text-[11.5px] leading-relaxed text-muted">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-accent" />
              Verified automatically against {METHOD_LABEL[gatewayOrder.method]} records. Once confirmed, your digital products appear in My Products immediately.
            </p>
          </>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 desk:static desk:mx-auto desk:mt-6 desk:max-w-[680px] desk:px-0">
        <div className="pointer-events-none h-6 bg-gradient-to-t from-canvas to-transparent desk:hidden" />
        <div className="glass-strong px-5 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2 desk:bg-transparent desk:p-0 desk:shadow-none desk:backdrop-blur-none">
          <button
            type="button"
            disabled={step === 'pick' ? !canContinue : (verifying || reference.trim().length < 6)}
            onClick={() => step === 'pick' ? (selectedMethod && startPayment(selectedMethod)) : verifyPayment()}
            className="press flex h-[54px] w-full items-center justify-center gap-2 rounded-full bg-solid text-[15.5px] font-semibold text-onbrand disabled:opacity-50"
          >
            {creating || verifying ? <Loader2 size={17} className="animate-spin" /> : null}
            {step === 'pick'
              ? (creating ? 'Preparing…' : 'Continue')
              : (verifying ? 'Verifying…' : 'Verify payment')}
          </button>
        </div>
      </div>
    </div>
  );
}

function MethodRow({
  method, selected, disabled, onSelect,
}: {
  method: Method;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      className={`press flex w-full items-center gap-3 rounded-[20px] border p-3 text-left transition-colors disabled:opacity-60 ${
        selected
          ? 'border-accent bg-accent/[0.06]'
          : 'border-hairline/[0.1] bg-surface'
      }`}
    >
      <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[14px] border border-hairline/[0.1] bg-onink">
        <MethodLogo method={method} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold text-fg">{METHOD_LABEL[method]}</span>
        <span className="mt-0.5 block truncate text-[11.5px] text-muted">{METHOD_SUBTITLE[method]}</span>
      </span>
      <span
        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
          selected
            ? 'border-accent bg-solid text-onbrand'
            : 'border-hairline/30 bg-transparent text-transparent'
        }`}
      >
        <Check size={12} strokeWidth={3} />
      </span>
    </button>
  );
}

function MethodLogo({ method }: { method: Method }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="grid h-full w-full place-items-center px-1 text-center text-[9.5px] font-bold leading-tight text-fg">
        {METHOD_LABEL[method]}
      </span>
    );
  }
  return (
    <img
      src={`/payment/${method}.png`}
      alt={`${METHOD_LABEL[method]} logo`}
      className="h-full w-full object-contain p-1.5"
      onError={() => setFailed(true)}
    />
  );
}

