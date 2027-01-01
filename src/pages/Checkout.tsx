import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ShieldCheck, AtSign, Phone, Send, KeyRound, Link2, Lock, Gamepad2, ShieldAlert,
  Wallet, Smartphone, Check
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr, cn } from '@/lib/utils';
import type { Product } from '@/lib/types';
import { TopBar } from '@/components/ui/Screen';
import Header from '@/components/Header';
import { Price } from '@/components/ui/Price';
import Skeleton from '@/components/ui/Skeleton';

type PayMethod = 'wallet' | 'telebirr';

type Line = {
  product_id: string;
  quantity: number;
  product: Product;
  target_link: string | null;
};

export default function Checkout() {
  const [params] = useSearchParams();
  const productId = params.get('product') ?? '';
  const qtyParam = Number(params.get('qty') ?? 1);
  const targetLink = params.get('target');

  const { user, profile, refreshProfile } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [payMethod, setPayMethod] = useState<PayMethod>('telebirr');

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);

  const [contact, setContact] = useState({ email: profile?.email ?? '', phone: profile?.phone ?? '', telegram: '', password: '' });
  const [nexusData, setNexusData] = useState<Record<string, string>>({});
  const [vendoriaData, setVendoriaData] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!productId) { setLoading(false); return; }
      const { data } = await supabase.from('products').select('*').eq('id', productId).maybeSingle();
      if (alive) {
        setProduct((data as Product | null) ?? null);
        setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [productId]);

  const quantity = Number.isFinite(qtyParam) && qtyParam > 0 ? Math.floor(qtyParam) : 1;

  // A product that is waiting for review (or is rejected, banned or off) must
  // never be paid for, even if the buyer opens the checkout URL by hand.
  const notForSale = !!product && (() => {
    const status = (product as any).approval_status as string | null | undefined;
    return (!!status && status !== 'approved') || product.is_active === false || product.is_banned === true;
  })();

  const items: Line[] = useMemo(
    () => (product ? [{ product_id: product.id, quantity, product, target_link: targetLink }] : []),
    [product, quantity, targetLink]
  );

  const subtotal = useMemo(() => (product ? Number(product.price) * quantity : 0), [product, quantity]);

  useEffect(() => {
    if (!loading && !product) nav('/', { replace: true });
    if (!loading && notForSale) {
      push('This product is not for sale yet.', 'error');
      nav('/', { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, product, notForSale, nav]);

  useEffect(() => {
    const bal = Number(profile?.balance ?? 0);
    if (bal >= subtotal && subtotal > 0) setPayMethod('wallet');
  }, [profile?.balance, subtotal]);

  const needs = useMemo(() => {
    const p = items.map((i) => i.product);
    const allTvrFields = items.flatMap(i => i.product?.toolverio_required_fields ?? []) as string[];

    const nexusFields: any[] = [];
    const vendoriaFields: any[] = [];

    items.forEach(i => {
      if (i.product?.nexus_required_fields) {
        (i.product.nexus_required_fields as any[]).forEach(f => {
          if (!nexusFields.find(ex => ex.id === f.id)) nexusFields.push(f);
        });
      }
      if (i.product?.vendoria_required_fields) {
        (i.product.vendoria_required_fields as any[]).forEach(f => {
          if (!vendoriaFields.find(ex => ex.id === f.id)) vendoriaFields.push(f);
        });
      }
    });

    return {
      email: p.some((x) => x?.requires_email) || allTvrFields.some(f => f.toLowerCase().includes('email')) || vendoriaFields.some(f => f.id.toLowerCase().includes('email')),
      phone: p.some((x) => x?.requires_phone) || allTvrFields.some(f => f.toLowerCase().includes('phone')),
      telegram: p.some((x) => x?.requires_telegram) || allTvrFields.some(f => f.toLowerCase().includes('telegram')),
      password: allTvrFields.some(f => f.toLowerCase().includes('password')),
      nexusFields,
      vendoriaFields
    };
  }, [items]);

  const validate = () => {
    if (needs.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) return 'Enter a valid email';
    if (needs.phone && contact.phone.trim().length < 7) return 'Enter a valid phone number';
    if (needs.telegram && contact.telegram.trim().length < 2) return 'Enter your Telegram username';
    if (needs.password && contact.password.trim().length < 4) return 'Enter your password';

    for (const f of needs.nexusFields) {
      if (f.required && !nexusData[f.id]?.trim()) return `${f.label} is required`;
    }
    for (const f of needs.vendoriaFields) {
      if (f.required && !vendoriaData[f.id]?.trim()) return `${f.label} is required`;
    }

    if (payMethod === 'wallet' && Number(profile?.balance ?? 0) < subtotal) return 'Insufficient wallet balance';
    return null;
  };

  const fireDelivery = (func: string, orderId: string) => {
    supabase.auth.getSession().then(({ data: session }) => {
      fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${func}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.session?.access_token}` },
        body: JSON.stringify({ order_id: orderId })
      }).catch(() => {});
    });
  };

  const placeOrder = async () => {
    if (!user || !product) return;
    if (notForSale) return push('This product is not for sale yet.', 'error');
    const v = validate();
    if (v) return push(v, 'error');

    setBusy(true);

    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .insert({
        user_id: user.id,
        subtotal,
        total: subtotal,
        status: 'pending',
        contact_email: needs.email ? contact.email.trim() : null,
        contact_phone: needs.phone ? contact.phone.trim() : null,
        contact_telegram: needs.telegram ? contact.telegram.trim().replace(/^@/, '') : null,
        contact_password: needs.password ? contact.password.trim() : null
      })
      .select('*')
      .single();

    if (orderErr || !order) {
      push(orderErr?.message || 'Could not create order', 'error');
      setBusy(false);
      return;
    }

    const rows = items.map((l) => ({
      order_id: order.id,
      product_id: l.product_id,
      product_name: l.product?.name ?? 'Product',
      unit_price: Number(l.product?.price ?? 0),
      quantity: l.quantity,
      target_link: l.target_link,
      nexus_delivery_data: l.product?.nexus_id ? nexusData : null,
      vendoria_secure_data: l.product?.vendoria_product_id ? vendoriaData : null
    }));

    const { error: itemsErr } = await supabase.from('order_items').insert(rows);
    if (itemsErr) {
      push(itemsErr.message, 'error');
      setBusy(false);
      return;
    }

    if (payMethod === 'wallet') {
      const { error: payErr } = await supabase.rpc('pay_order_with_wallet', { p_order: order.id });
      if (payErr) {
        push(payErr.message, 'error');
        setBusy(false);
        return;
      }
      await refreshProfile();
      push('Paid from wallet. Delivering your order…', 'success');

      fireDelivery('smm-deliver-order', order.id);
      fireDelivery('toolverio-place-order', order.id);
      fireDelivery('nexus-place-order', order.id);
      fireDelivery('vendoria-place-order', order.id);

      nav(`/orders/${order.id}`, { replace: true });
      return;
    }

    push('Order placed — complete payment', 'success');
    nav(`/pay/${order.id}`, { replace: true });
  };

  const walletBalance = Number(profile?.balance ?? 0);
  const canPayWallet = walletBalance >= subtotal;

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas">
        <TopBar title="Checkout" onBack={() => nav(-1)} />
        <div className="space-y-3 px-5 pt-4">
          <Skeleton className="h-20 w-full rounded-[20px]" />
          <Skeleton className="h-40 w-full rounded-[20px]" />
          <Skeleton className="h-24 w-full rounded-[20px]" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas pb-[calc(108px+env(safe-area-inset-bottom))] desk:pb-16">
      <Header desktopOnly />
      <div className="desk:hidden"><TopBar title="Checkout" onBack={() => nav(-1)} /></div>

      <div className="px-5 lg:mx-auto lg:max-w-2xl desk:max-w-[760px] desk:px-0 desk:pt-8">
        <div className="hidden desk:mb-6 desk:block">
          <h1 className="d-title">Checkout</h1>
          <p className="mt-1.5 text-[15px] text-muted">Confirm your order, delivery details and payment.</p>
        </div>
        {/* Steps */}
        <div className="flex items-center gap-2 pt-1">
          {['Details', 'Payment', 'Delivery'].map((step, i) => (
            <div key={step} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  'flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold',
                  i === 0 ? 'bg-inkcard text-onink' : 'bg-surface2 text-faint'
                )}
              >
                <span className="tnum">{i + 1}</span> {step}
              </span>
              {i < 2 && <span className="h-px flex-1 bg-hairline/10" />}
            </div>
          ))}
        </div>

        {/* Order summary */}
        <section className="card mt-3.5 p-3.5">
          <p className="text-[11px] font-semibold text-muted">Order summary</p>
          <div className="mt-3 space-y-2.5">
            {items.map((l) => (
              <div key={l.product_id}>
                <div className="flex items-center gap-3">
                  <div className="img-bed grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-tile">
                    {l.product?.thumbnail && (
                      <img src={l.product.thumbnail} alt="" className="h-full w-full object-cover object-center" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[13.5px] font-medium leading-snug text-fg">{l.product?.name}</p>
                    <p className="mt-0.5 text-[11.5px] text-muted">×{l.quantity.toLocaleString()}</p>
                  </div>
                  <Price amount={Number(l.product?.price ?? 0) * l.quantity} size="sm" className="shrink-0" />
                </div>
                {l.target_link && (
                  <div className="mt-2 flex items-center gap-1.5 rounded-tile bg-surface2 px-2.5 py-1.5">
                    <Link2 size={11} className="shrink-0 text-accent" />
                    <span className="truncate font-mono text-[10.5px] text-muted">{l.target_link}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Delivery details */}
        {(needs.email || needs.phone || needs.telegram || needs.password || needs.nexusFields.length > 0 || needs.vendoriaFields.length > 0) && (
          <section className="card mt-3 p-3.5">
            <p className="text-[11px] font-semibold text-muted">Delivery details</p>
            <div className="mt-3 space-y-3">
              {needs.email && (
                <Field icon={<AtSign size={14} />} label="Email">
                  <input type="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} className="inp" placeholder="you@example.com" />
                </Field>
              )}
              {needs.phone && (
                <Field icon={<Phone size={14} />} label="Phone">
                  <input type="tel" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className="inp" placeholder="09xx xxx xxx" />
                </Field>
              )}
              {needs.telegram && (
                <Field icon={<Send size={14} />} label="Telegram username">
                  <input type="text" value={contact.telegram} onChange={(e) => setContact({ ...contact, telegram: e.target.value })} className="inp" placeholder="@username" />
                </Field>
              )}
              {needs.password && (
                <Field icon={<Lock size={14} />} label="Account password">
                  <input type="text" value={contact.password} onChange={(e) => setContact({ ...contact, password: e.target.value })} className="inp" />
                </Field>
              )}

              {needs.nexusFields.map((f) => (
                <Field key={f.id} icon={<KeyRound size={14} />} label={f.label}>
                  {f.type === 'select' ? (
                    <select value={nexusData[f.id] || ''} onChange={(e) => setNexusData({ ...nexusData, [f.id]: e.target.value })} className="inp">
                      <option value="">Select…</option>
                      {f.options?.map((opt: any) => <option key={opt.id} value={opt.id}>{opt.label}</option>)}
                    </select>
                  ) : (
                    <input type={f.type === 'secret' ? 'password' : 'text'} value={nexusData[f.id] || ''} onChange={(e) => setNexusData({ ...nexusData, [f.id]: e.target.value })} placeholder={f.label} className="inp" />
                  )}
                </Field>
              ))}

              {needs.vendoriaFields.map((f) => (
                <Field key={f.id} icon={<Gamepad2 size={14} />} label={f.label + (f.required ? ' *' : '')}>
                  {f.type === 'select' ? (
                    <select value={vendoriaData[f.id] || ''} onChange={(e) => setVendoriaData({ ...vendoriaData, [f.id]: e.target.value })} className="inp">
                      <option value="">Select…</option>
                      {f.options?.map((opt: string) => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                  ) : (
                    <input type={f.id.toLowerCase().includes('password') ? 'password' : 'text'} value={vendoriaData[f.id] || ''} onChange={(e) => setVendoriaData({ ...vendoriaData, [f.id]: e.target.value })} placeholder={f.label} className="inp" />
                  )}
                </Field>
              ))}
            </div>

            {needs.vendoriaFields.length > 0 && (
              <div className="mt-3 flex items-start gap-2 rounded-tile bg-danger/10 p-3">
                <ShieldAlert size={14} className="mt-0.5 shrink-0 text-danger" />
                <p className="text-[11.5px] leading-relaxed text-danger">
                  This game needs a login. Your password goes straight to the provider and is never stored.
                </p>
              </div>
            )}
          </section>
        )}

        {/* Payment */}
        <section className="mt-3">
          <p className="px-1 text-[11px] font-semibold text-muted">Payment method</p>
          <div className="mt-2 space-y-2">
            <button
              onClick={() => setPayMethod('wallet')}
              disabled={!canPayWallet}
              className={cn(
                'press flex w-full items-center gap-3 rounded-[20px] bg-surface p-3.5 text-left',
                payMethod === 'wallet' && 'ring-2 ring-accent',
                !canPayWallet && 'opacity-50'
              )}
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                <Wallet size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-fg">Pay with wallet</span>
                <span className="block text-[11.5px] text-muted">
                  Balance {birr(walletBalance)}{!canPayWallet && ' · not enough'}
                </span>
              </span>
              <span className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full', payMethod === 'wallet' ? 'bg-solid text-onbrand' : 'bg-surface3 text-transparent')}>
                <Check size={12} strokeWidth={3} />
              </span>
            </button>

            <button
              onClick={() => setPayMethod('telebirr')}
              className={cn(
                'press flex w-full items-center gap-3 rounded-[20px] bg-surface p-3.5 text-left',
                payMethod === 'telebirr' && 'ring-2 ring-accent'
              )}
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 text-fg">
                <Smartphone size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-fg">Telebirr / CBE</span>
                <span className="block text-[11.5px] text-muted">Transfer, then we verify the receipt</span>
              </span>
              <span className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full', payMethod === 'telebirr' ? 'bg-solid text-onbrand' : 'bg-surface3 text-transparent')}>
                <Check size={12} strokeWidth={3} />
              </span>
            </button>
          </div>
        </section>

        {/* Totals */}
        <section className="card mt-3 p-4">
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="text-muted">Subtotal</span>
            <span className="tnum font-medium text-fg">{birr(subtotal)}</span>
          </div>
          <div className="mt-2 flex items-baseline justify-between border-t border-hairline/10 pt-2.5">
            <span className="text-[14px] font-semibold text-fg">
              {payMethod === 'wallet' ? 'From wallet' : 'Pay externally'}
            </span>
            <span className="tnum text-[17px] font-semibold text-fg">{birr(subtotal)}</span>
          </div>
          {payMethod === 'wallet' && (
            <div className="mt-1.5 flex items-baseline justify-between text-[11.5px] text-muted">
              <span>Balance after</span>
              <span className="tnum">{birr(walletBalance - subtotal)}</span>
            </div>
          )}
        </section>

        <div className="mt-3 flex items-start gap-2 rounded-tile bg-surface2 p-3 text-[11.5px] leading-relaxed text-muted">
          <ShieldCheck size={14} className="mt-0.5 shrink-0 text-accent" />
          <p>Every payment is checked against the transfer reference before your order is released.</p>
        </div>
      </div>

      {/* Floating pay bar (inline on desktop) */}
      <div className="fixed inset-x-0 bottom-0 z-40 desk:static desk:mt-6">
        <div className="pointer-events-none h-6 bg-gradient-to-t from-canvas to-transparent desk:hidden" />
        <div className="glass-strong px-5 pb-safe pt-2.5 shadow-[0_-1px_0_rgb(var(--line)/0.06)] desk:mx-auto desk:max-w-[760px] desk:bg-transparent desk:p-0 desk:shadow-none desk:backdrop-blur-none">
          <button
            disabled={busy || !product}
            onClick={placeOrder}
            className="press flex h-14 w-full items-center justify-center gap-2 rounded-full bg-solid text-[15.5px] font-semibold text-onbrand shadow-float disabled:opacity-60"
          >
            {busy ? 'Processing…' : payMethod === 'wallet' ? `Pay ${birr(subtotal)} from wallet` : `Continue · ${birr(subtotal)}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-muted">{icon}{label}</span>
      {children}
    </label>
  );
}
