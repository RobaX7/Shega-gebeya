import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search, Package, Copy, Loader2, AlertTriangle, RotateCcw
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { birr, orderCode, normalizeOrderCode, dealCode, normalizeDealCode } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';

type Result =
  | { kind: 'deal'; deal: any }
  | { kind: 'order'; order: any; items: any[]; profile: any; products: any[] }
  | { kind: 'product'; product: any; orders: any[] }
  | { kind: 'user'; profile: any; orders: any[]; purchases: any[] }
  | null;

export default function AdminLookup() {
  const { push } = useToast();
  const [params] = useSearchParams();
  // A tapped order code in the chat arrives as /admin/lookup?q=SG-…
  const initialQ = (params.get('q') || '').trim();
  const [q, setQ] = useState(initialQ);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [refundNote, setRefundNote] = useState('');

  /** One order: the line items, the customer and the products behind them. */
  const showOrder = async (order: any) => {
    const [{ data: items }, { data: profile }] = await Promise.all([
      supabase.from('order_items').select('*').eq('order_id', order.id),
      supabase.from('profiles').select('*').eq('id', order.user_id).maybeSingle()
    ]);
    const ids = [...new Set((items ?? []).map((it: any) => it.product_id).filter(Boolean))];
    const { data: products } = ids.length
      ? await supabase.from('products').select('id,name,price,stock,is_active').in('id', ids)
      : { data: [] as any[] };
    setResult({ kind: 'order', order, items: items ?? [], profile, products: products ?? [] });
  };

  const search = async (target?: string) => {
    // Strip leading '#' and whitespace
    const raw = (target ?? q).trim().replace(/^#/, '');
    if (!raw) return;

    setBusy(true);
    setResult(null);

    try {
      // ---- 1. Email ----
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
        const { data: profile } = await supabase
          .from('profiles').select('*').eq('email', raw).maybeSingle();
        if (profile) {
          const [{ data: orders }, { data: items }] = await Promise.all([
            supabase.from('orders').select('*').eq('user_id', profile.id)
              .order('created_at', { ascending: false }),
            supabase.from('digital_product_items').select('*')
              .eq('assigned_user_id', profile.id)
          ]);
          setResult({ kind: 'user', profile, orders: orders ?? [], purchases: items ?? [] });
          setBusy(false);
          return;
        }
      }

      // ---- 2. Order code ("SG-7K4M-9Q2X") ----
      const code = normalizeOrderCode(raw);
      if (/^SG[0-9A-Z]{8}$/.test(code)) {
        const { data: recent } = await supabase
          .from('orders')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(500);

        const matched = (recent ?? []).find((o: any) => normalizeOrderCode(orderCode(o.id)) === code);
        if (matched) {
          await showOrder(matched);
          setBusy(false);
          return;
        }
      }

      // ---- 3. UUID exact match (36 chars) ----
      if (raw.length === 36) {
        const [orderRes, productRes] = await Promise.all([
          supabase.from('orders').select('*').eq('id', raw).maybeSingle(),
          supabase.from('products').select('*').eq('id', raw).maybeSingle()
        ]);

        if (orderRes.data) {
          await showOrder(orderRes.data);
          setBusy(false);
          return;
        }

        if (productRes.data) {
          const product = productRes.data;
          const { data: orderItems } = await supabase
            .from('order_items')
            .select('*, order:orders(*)')
            .eq('product_id', product.id)
            .order('id', { ascending: false })
            .limit(50);
          setResult({ kind: 'product', product, orders: orderItems ?? [] });
          setBusy(false);
          return;
        }
      }

      // ---- 4. Short ID → fetch recent and prefix-match client side ----
      if (raw.length >= 4 && /^[0-9a-f]+$/i.test(raw)) {
        // deals first: the card shows #A1B2C3D4, and support pastes just that
        const { data: recentDeals } = await supabase
          .from('deals')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(500);

        const matchedDeal = (recentDeals ?? []).find((d: any) =>
          normalizeDealCode(d.id).startsWith(raw.toLowerCase()));
        if (matchedDeal) {
          setResult({ kind: 'deal', deal: matchedDeal });
          setBusy(false);
          return;
        }

        // recent orders
        const { data: recentOrders } = await supabase
          .from('orders')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(500);

        const matchedOrder = (recentOrders ?? []).find((o: any) => o.id.startsWith(raw));
        if (matchedOrder) {
          await showOrder(matchedOrder);
          setBusy(false);
          return;
        }

        // recent products
        const { data: recentProducts } = await supabase
          .from('products')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(500);

        const matchedProduct = (recentProducts ?? []).find((p: any) => p.id.startsWith(raw));
        if (matchedProduct) {
          const { data: orderItems } = await supabase
            .from('order_items')
            .select('*, order:orders(*)')
            .eq('product_id', matchedProduct.id)
            .order('id', { ascending: false })
            .limit(50);
          setResult({ kind: 'product', product: matchedProduct, orders: orderItems ?? [] });
          setBusy(false);
          return;
        }
      }

      push('Nothing found for that query', 'error');
    } catch (e) {
      push(String(e), 'error');
    }

    setBusy(false);
  };

  // Opening the page with ?q=… (a tapped order code) searches straight away.
  const autoRan = useRef(false);
  useEffect(() => {
    if (!initialQ || autoRan.current) return;
    autoRan.current = true;
    void search(initialQ);
    // Runs once for the code in the URL; typing must not re-trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refund = async (orderId: string) => {
    if (!confirm('Refund this order? Amount will be credited to the user wallet.')) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_refund_order', {
      p_order: orderId,
      p_note: refundNote.trim() || null
    });
    setBusy(false);
    if (error) return push(error.message, 'error');
    push('Order refunded', 'success');
    setRefundNote('');
    search();
  };

  const copy = (t: string) => {
    navigator.clipboard.writeText(t);
    push('Copied', 'success');
  };

  return (
    <div>
      <h2 className="font-bold">Lookup</h2>
      <p className="text-[11px] text-ink-500 mt-1">
        Paste a deal ID (<code className="font-mono">#A1B2C3D4</code>), an order code (<code className="font-mono">SG-XXXX-XXXX</code>), a product ID, or a user email.
      </p>

      <div className="mt-3 flex gap-2">
        <div className="flex-1 flex items-center gap-2 h-11 px-3 rounded-xl bg-white border border-ink-900/10">
          <Search size={15} className="text-ink-500 shrink-0" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && search()}
            placeholder="#A1B2C3D4 / SG-XXXX-XXXX / productId / email"
            className="flex-1 bg-transparent outline-none text-sm font-mono"
          />
        </div>
        <button
          disabled={busy}
          onClick={() => search()}
          className="h-11 px-4 rounded-xl bg-brand-600 text-white text-sm font-semibold disabled:opacity-60"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : 'Search'}
        </button>
      </div>

      {!result && !busy && (
        <div className="mt-16 text-center">
          <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto">
            <Search size={24} className="text-ink-500" />
          </div>
          <p className="mt-4 font-semibold text-sm">Search by any ID</p>
          <p className="text-[11px] text-ink-500 mt-1 max-w-xs mx-auto">
            Customer sends order ID → paste it here → see full details, refund if needed.
          </p>
        </div>
      )}

      {result?.kind === 'deal' && <DealView deal={result.deal} copy={copy} />}
      {result?.kind === 'order' && (
        <OrderView
          order={result.order}
          items={result.items}
          products={result.products}
          profile={result.profile}
          onRefund={refund}
          refundNote={refundNote}
          setRefundNote={setRefundNote}
          busy={busy}
          copy={copy}
        />
      )}
      {result?.kind === 'product' && (
        <ProductView product={result.product} orders={result.orders} copy={copy} />
      )}
      {result?.kind === 'user' && (
        <UserView profile={result.profile} orders={result.orders} purchases={result.purchases} copy={copy} />
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-4 bg-white rounded-2xl p-4 shadow-card">
      <p className="text-[10px] font-bold uppercase tracking-wide text-ink-500">{title}</p>
      <div className="mt-2 space-y-1.5">{children}</div>
    </div>
  );
}

function KV({ label, value, onCopy }: { label: string; value: string; onCopy?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-ink-500 w-24 shrink-0">{label}</span>
      <span className="flex-1 text-xs font-medium break-all">{value}</span>
      {onCopy && (
        <button onClick={onCopy} className="p-1.5 rounded-lg bg-ink-900/5 shrink-0">
          <Copy size={11} />
        </button>
      )}
    </div>
  );
}

function OrderView({
  order, items, profile, products, onRefund, refundNote, setRefundNote, busy, copy
}: any) {
  const refundable = ['paid', 'processing', 'completed'].includes(order.status);

  return (
    <>
      <Section title="Order">
        <KV label="Order ID" value={orderCode(order.id)} onCopy={() => copy(orderCode(order.id))} />
        <KV label="Status" value={order.status.replace('_', ' ')} />
        <KV label="Total" value={birr(order.total)} />
        <KV label="Created" value={new Date(order.created_at).toLocaleString()} />
        {order.paid_at && <KV label="Paid" value={new Date(order.paid_at).toLocaleString()} />}
        {order.payment_txn_id && <KV label="Txn ID" value={order.payment_txn_id} onCopy={() => copy(order.payment_txn_id)} />}
        {order.payment_note && <KV label="Note" value={order.payment_note} />}
      </Section>

      {(order.contact_email || order.contact_phone || order.contact_telegram || order.contact_account_id) && (
        <Section title="Delivery info">
          {order.contact_email && <KV label="Email" value={order.contact_email} onCopy={() => copy(order.contact_email)} />}
          {order.contact_phone && <KV label="Phone" value={order.contact_phone} onCopy={() => copy(order.contact_phone)} />}
          {order.contact_telegram && <KV label="Telegram" value={'@' + order.contact_telegram} onCopy={() => copy('@' + order.contact_telegram)} />}
          {order.contact_account_id && <KV label="Account" value={order.contact_account_id} onCopy={() => copy(order.contact_account_id)} />}
        </Section>
      )}

      {profile && (
        <Section title="Customer">
          <KV label="Name" value={profile.full_name || '—'} />
          <KV label="Email" value={profile.email} onCopy={() => copy(profile.email)} />
          <KV label="User ID" value={profile.id} onCopy={() => copy(profile.id)} />
          <KV label="Balance" value={birr(profile.balance)} />
        </Section>
      )}

      <Section title={`Items (${items.length})`}>
        {items.map((it: any) => {
          const product = (products ?? []).find((p: any) => p.id === it.product_id);
          return (
            <div key={it.id} className="bg-ink-900/5 rounded-xl p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate">{it.product_name}</p>
                <p className="text-[11px] text-ink-500">{birr(Number(it.unit_price))} × {it.quantity}</p>
                {product && (
                  <p className="text-[10.5px] text-ink-500 mt-0.5">
                    Product {birr(Number(product.price))} · stock {product.stock} · {product.is_active ? 'active' : 'disabled'}
                  </p>
                )}
              </div>
              <p className="font-bold text-sm shrink-0">{birr(Number(it.unit_price) * it.quantity)}</p>
            </div>
          );
        })}
      </Section>

      {refundable && (
        <div className="mt-4 bg-white rounded-2xl p-4 shadow-card border border-red-200">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="text-red-600" />
            <p className="text-sm font-bold text-red-700">Refund order</p>
          </div>
          <p className="text-[11px] text-ink-500 mt-1">
            Credits {birr(order.total)} to the customer wallet and releases assigned license keys.
          </p>
          <textarea
            value={refundNote}
            onChange={(e) => setRefundNote(e.target.value)}
            rows={2}
            placeholder="Reason (optional)"
            className="inp mt-2"
          />
          <button
            disabled={busy}
            onClick={() => onRefund(order.id)}
            className="mt-2 w-full h-11 rounded-xl bg-red-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            <RotateCcw size={14} /> Refund {birr(order.total)}
          </button>
        </div>
      )}

      {order.status === 'refunded' && (
        <div className="mt-4 bg-blue-50 rounded-2xl p-4 border border-blue-200">
          <p className="text-sm font-bold text-blue-900">Refunded</p>
          <p className="text-[11px] text-blue-800 mt-0.5">
            Amount was credited to the customer wallet.
          </p>
        </div>
      )}
    </>
  );
}

function DealView({ deal, copy }: any) {
  const shortId = dealCode(deal.id);
  return (
    <>
      <Section title="Deal">
        <KV label="Deal ID" value={shortId} onCopy={() => copy(shortId)} />
        <KV label="Full ID" value={deal.id} onCopy={() => copy(deal.id)} />
        <KV label="Title" value={deal.title || '—'} />
        <KV label="Status" value={String(deal.status || '—').replace(/_/g, ' ')} />
        <KV label="Amount" value={birr(Number(deal.amount ?? 0))} />
        <KV label="Created" value={deal.created_at ? new Date(deal.created_at).toLocaleString() : '—'} />
      </Section>

      <Section title="Buyer and seller">
        <KV label="Buyer ID" value={deal.buyer_id || '—'} onCopy={() => copy(deal.buyer_id)} />
        <KV label="Seller ID" value={deal.seller_id || '—'} onCopy={() => copy(deal.seller_id)} />
      </Section>

      {deal.note && (
        <Section title="Note">
          <KV label="Note" value={String(deal.note)} />
        </Section>
      )}
    </>
  );
}

function ProductView({ product, orders, copy }: any) {
  const totalSold = orders.reduce((s: number, o: any) => s + o.quantity, 0);
  const revenue = orders
    .filter((o: any) => ['paid', 'processing', 'completed'].includes(o.order?.status))
    .reduce((s: number, o: any) => s + Number(o.unit_price) * o.quantity, 0);

  return (
    <>
      <Section title="Product">
        <KV label="Product ID" value={product.id} onCopy={() => copy(product.id)} />
        <KV label="Name" value={product.name} />
        <KV label="Price" value={birr(product.price)} />
        <KV label="Stock" value={String(product.stock)} />
        <KV label="SKU" value={product.sku || '—'} />
        <KV label="Status" value={product.is_active ? 'active' : 'disabled'} />
      </Section>

      <Section title="Sales summary">
        <KV label="Total sold" value={String(totalSold)} />
        <KV label="Revenue" value={birr(revenue)} />
        <KV label="Orders" value={String(orders.length)} />
      </Section>

      <Section title={`Buyers (${orders.length})`}>
        {orders.map((o: any) => (
          <div key={o.id} className="bg-ink-900/5 rounded-xl p-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-mono text-ink-500">{orderCode(o.order?.id)}</p>
              <p className="text-[11px] text-ink-600">
                {o.order?.status?.replace('_', ' ')} · {new Date(o.order?.created_at).toLocaleDateString()}
              </p>
            </div>
            <p className="font-bold text-sm shrink-0">{birr(Number(o.unit_price) * o.quantity)}</p>
          </div>
        ))}
      </Section>
    </>
  );
}

function UserView({ profile, orders, purchases, copy }: any) {
  const spent = orders
    .filter((o: any) => ['paid', 'processing', 'completed'].includes(o.status))
    .reduce((s: number, o: any) => s + Number(o.total), 0);

  return (
    <>
      <Section title="User">
        <KV label="User ID" value={profile.id} onCopy={() => copy(profile.id)} />
        <KV label="Name" value={profile.full_name || '—'} />
        <KV label="Email" value={profile.email} onCopy={() => copy(profile.email)} />
        <KV label="Phone" value={profile.phone || '—'} />
        <KV label="Role" value={profile.role} />
        <KV label="Balance" value={birr(profile.balance)} />
      </Section>

      <Section title="Summary">
        <KV label="Orders" value={String(orders.length)} />
        <KV label="Total spent" value={birr(spent)} />
        <KV label="Purchased items" value={String(purchases.length)} />
      </Section>

      <Section title={`Recent orders (${orders.length})`}>
        {orders.slice(0, 10).map((o: any) => (
          <div key={o.id} className="bg-ink-900/5 rounded-xl p-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-mono">{orderCode(o.id)}</p>
              <p className="text-[11px] text-ink-600">
                {o.status.replace('_', ' ')} · {new Date(o.created_at).toLocaleDateString()}
              </p>
            </div>
            <p className="font-bold text-sm shrink-0">{birr(o.total)}</p>
          </div>
        ))}
      </Section>
    </>
  );
}
