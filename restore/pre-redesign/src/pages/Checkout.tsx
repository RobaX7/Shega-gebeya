import Header from '@/components/Header';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft,
  ShieldCheck, AtSign, Phone, Send, KeyRound, Link2, Lock, Gamepad2, ShieldAlert,
  Wallet, Smartphone, Check
} from "lucide-react";
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';
import type { Product } from '@/lib/types';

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

  const items: Line[] = useMemo(
    () => (product ? [{ product_id: product.id, quantity, product, target_link: targetLink }] : []),
    [product, quantity, targetLink]
  );

  const subtotal = useMemo(() => (product ? Number(product.price) * quantity : 0), [product, quantity]);

  useEffect(() => {
    if (!loading && !product) nav('/', { replace: true });
  }, [loading, product, nav]);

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
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <Header desktopOnly />
      <header className="sticky lg:static top-0 bg-white/95 backdrop-blur z-20 safe-top">
        <div className="px-4 py-3 flex items-center gap-3 lg:max-w-3xl lg:mx-auto">
          <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-ink-900/5 flex items-center justify-center">
            <ArrowLeft size={16} />
          </button>
          <h1 className="font-bold">Checkout</h1>
        </div>
      </header>

      <div className="px-4 pb-16 lg:max-w-3xl lg:mx-auto">
        <section className="mt-4">
          <h2 className="text-sm font-bold text-ink-700">Order summary</h2>
          <div className="mt-3 space-y-2">
            {items.map((l) => {
              const link = l.target_link;
              return (
                <div key={l.product_id} className="bg-ink-900/5 rounded-2xl p-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-white overflow-hidden shrink-0">
                      {l.product?.thumbnail && <img src={l.product.thumbnail} alt="" className="w-full h-full object-cover" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold line-clamp-1">{l.product?.name}</p>
                      <p className="text-xs text-ink-500">×{l.quantity.toLocaleString()}</p>
                    </div>
                    <p className="font-semibold text-sm shrink-0">{birr(Number(l.product?.price ?? 0) * l.quantity)}</p>
                  </div>
                  {link && (
                    <div className="mt-2 flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-brand-50 border border-brand-100">
                      <Link2 size={11} className="text-brand-700 shrink-0" />
                      <span className="text-[10px] font-mono text-brand-900 truncate">{link}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Standard Fields */}
        {(needs.email || needs.phone || needs.telegram || needs.password) && (
          <section className="mt-6">
            <h2 className="text-sm font-bold text-ink-700">Delivery details</h2>
            <div className="mt-3 space-y-3">
              {needs.email && (
                <Field icon={<AtSign size={14} />} label="Email">
                  <input type="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} className="inp" />
                </Field>
              )}
              {needs.phone && (
                <Field icon={<Phone size={14} />} label="Phone">
                  <input type="tel" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className="inp" />
                </Field>
              )}
              {needs.telegram && (
                <Field icon={<Send size={14} />} label="Telegram username">
                  <input type="text" value={contact.telegram} onChange={(e) => setContact({ ...contact, telegram: e.target.value })} className="inp" />
                </Field>
              )}
              {needs.password && (
                <Field icon={<Lock size={14} />} label="Account Password">
                  <input type="text" value={contact.password} onChange={(e) => setContact({ ...contact, password: e.target.value })} className="inp" />
                </Field>
              )}
            </div>
          </section>
        )}

        {/* Nexus Dynamic Fields */}
        {needs.nexusFields.length > 0 && (
          <section className="mt-6">
            <h2 className="text-sm font-bold text-ink-700 flex items-center gap-1.5">
              <Gamepad2 size={14} className="text-brand-600" /> Game Top-Up Details
            </h2>
            <div className="mt-3 space-y-3">
              {needs.nexusFields.map((f) => (
                <Field key={f.id} icon={<KeyRound size={14} />} label={f.label}>
                  {f.type === 'select' ? (
                    <select value={nexusData[f.id] || ''} onChange={(e) => setNexusData({ ...nexusData, [f.id]: e.target.value })} className="inp">
                      <option value="">Select...</option>
                      {f.options?.map((opt: any) => <option key={opt.id} value={opt.id}>{opt.label}</option>)}
                    </select>
                  ) : (
                    <input type={f.type === 'secret' ? 'password' : 'text'} value={nexusData[f.id] || ''} onChange={(e) => setNexusData({ ...nexusData, [f.id]: e.target.value })} placeholder={f.label} className="inp" />
                  )}
                </Field>
              ))}
            </div>
          </section>
        )}

        {/* Vendoria Dynamic Fields */}
        {needs.vendoriaFields.length > 0 && (
          <section className="mt-6">
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 mb-3">
              <p className="text-[11px] text-red-800 font-semibold flex items-center gap-1">
                <ShieldAlert size={12} /> Sensitive Login Required
              </p>
              <p className="text-[10px] text-red-700 mt-1">
                This game requires us to log into your account. Your password is sent securely to the provider and never stored.
              </p>
            </div>
            <div className="space-y-3">
              {needs.vendoriaFields.map((f) => (
                <Field key={f.id} icon={<Gamepad2 size={14} />} label={f.label + (f.required ? ' *' : '')}>
                  {f.type === 'select' ? (
                    <select value={vendoriaData[f.id] || ''} onChange={(e) => setVendoriaData({ ...vendoriaData, [f.id]: e.target.value })} className="inp">
                      <option value="">Select...</option>
                      {f.options?.map((opt: string) => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                  ) : (
                    <input type={f.id.toLowerCase().includes('password') ? 'password' : 'text'} value={vendoriaData[f.id] || ''} onChange={(e) => setVendoriaData({ ...vendoriaData, [f.id]: e.target.value })} placeholder={f.label} className="inp" />
                  )}
                </Field>
              ))}
            </div>
          </section>
        )}

        <section className="mt-6">
          <h2 className="text-sm font-bold text-ink-700">Payment method</h2>
          <div className="mt-3 space-y-2">
            <button onClick={() => setPayMethod('wallet')} disabled={!canPayWallet} className={`w-full p-3 rounded-2xl border flex items-center gap-3 text-left transition disabled:opacity-50 ${payMethod === 'wallet' ? 'border-brand-500 bg-brand-50' : 'border-ink-900/10 bg-white'}`}>
              <div className="w-10 h-10 rounded-xl bg-brand-500 text-white flex items-center justify-center shrink-0"><Wallet size={18} /></div>
              <div className="flex-1 min-w-0"><p className="text-sm font-bold">Pay with wallet</p><p className="text-[11px] text-ink-500 mt-0.5">Balance: {birr(walletBalance)} {!canPayWallet && ' · not enough'}</p></div>
              {payMethod === 'wallet' && <div className="w-5 h-5 rounded-full bg-brand-500 flex items-center justify-center shrink-0"><Check size={12} className="text-white" strokeWidth={3} /></div>}
            </button>
            <button onClick={() => setPayMethod('telebirr')} className={`w-full p-3 rounded-2xl border flex items-center gap-3 text-left transition ${payMethod === 'telebirr' ? 'border-brand-500 bg-brand-50' : 'border-ink-900/10 bg-white'}`}>
              <div className="w-10 h-10 rounded-xl bg-ink-900 text-white flex items-center justify-center shrink-0"><Smartphone size={18} /></div>
              <div className="flex-1 min-w-0"><p className="text-sm font-bold">Telebirr / CBE</p><p className="text-[11px] text-ink-500 mt-0.5">Telebirr or CBE · auto-verified</p></div>
              {payMethod === 'telebirr' && <div className="w-5 h-5 rounded-full bg-brand-500 flex items-center justify-center shrink-0"><Check size={12} className="text-white" strokeWidth={3} /></div>}
            </button>
          </div>
        </section>

        <section className="mt-6">
          <div className="bg-ink-900/5 rounded-2xl p-4">
            <div className="flex justify-between text-sm"><span className="text-ink-500">Subtotal</span><span className="font-semibold">{birr(subtotal)}</span></div>
            <div className="border-t border-ink-900/10 mt-3 pt-3 flex justify-between"><span className="font-bold">{payMethod === 'wallet' ? 'From wallet' : 'Pay externally'}</span><span className="font-bold">{birr(subtotal)}</span></div>
            {payMethod === 'wallet' && <div className="flex justify-between text-xs mt-2 text-ink-500"><span>New balance after</span><span className="tabular-nums">{birr(walletBalance - subtotal)}</span></div>}
          </div>
        </section>

        <button disabled={busy || !product} onClick={placeOrder} className="mt-6 w-full h-14 rounded-2xl bg-brand-600 text-white font-semibold active:scale-[0.98] transition disabled:opacity-60 shadow-float">
          {busy ? 'Processing…' : payMethod === 'wallet' ? `Pay ${birr(subtotal)} from wallet` : `Continue to payment · ${birr(subtotal)}`}
        </button>

        <div className="mt-4 flex items-start gap-2 p-3 rounded-2xl bg-ink-900/5 text-ink-700 text-[11px]">
          <ShieldCheck size={14} className="shrink-0 mt-0.5" />
          <p>Every payment is verified against the transfer reference before your order is released.</p>
        </div>
      </div>
    </div>
  );
}

function Field({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-ink-700 mb-1">{icon}{label}</span>
      {children}
    </label>
  );
}
