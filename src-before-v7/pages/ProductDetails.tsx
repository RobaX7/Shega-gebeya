import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Heart, Minus, Plus, Check, Copy, Link2, Zap } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import { birr, discountPct } from '@/lib/utils';
import { useCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';

export default function ProductDetails() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { add } = useCart();
  const { push } = useToast();
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(1);
  const [fav, setFav] = useState(false);
  const [copied, setCopied] = useState(false);
  const [targetLink, setTargetLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [buyBusy, setBuyBusy] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [id]);

  useEffect(() => {
    (async () => {
      if (!id) return;
      setLoading(true);
      const { data } = await supabase
        .from('products')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      setProduct(data);
      if (data && user) {
        const { data: f } = await supabase
          .from('favorites')
          .select('id')
          .eq('user_id', user.id)
          .eq('product_id', data.id)
          .maybeSingle();
        setFav(!!f);
      }
      if (data?.smm_service_id && data.smm_min) {
        setQty(Math.max(1, data.smm_min));
      }
      setLoading(false);
    })();
  }, [id, user]);

  const isSmm = !!product?.smm_service_id;

  const toggleFav = async () => {
    if (!user || !product) return;
    if (fav) {
      await supabase.from('favorites').delete().eq('user_id', user.id).eq('product_id', product.id);
      setFav(false);
    } else {
      await supabase.from('favorites').insert({ user_id: user.id, product_id: product.id });
      setFav(true);
    }
  };

  const validateLink = (): string | null => {
    if (!isSmm) return null;
    const t = targetLink.trim();
    if (!t) return 'Target link is required';
    if (t.length < 4) return 'Enter a valid link';
    if (!/^https?:\/\//i.test(t) && !/^@/.test(t) && !/^[a-zA-Z0-9._-]+$/.test(t)) {
      return 'Enter a valid URL or username';
    }
    return null;
  };

  const minQty = isSmm && product?.smm_min ? product.smm_min : 1;
  const maxQty = isSmm && product?.smm_max ? product.smm_max : product?.stock ?? 9999;

  // Non-SMM: regular add to cart
  const doAdd = async () => {
    if (!product) return;
    await add(product.id, qty, null, false);
  };

  // Buy now: works for both SMM and regular
  const buyNow = async () => {
    if (!product || buyBusy) return;

    if (isSmm) {
      const err = validateLink();
      if (err) { setLinkError(err); return; }
      setLinkError(null);
      setBuyBusy(true);
      try {
        // Clear cart of any previous SMM item so we always start fresh
        await supabase.from('cart_items').delete().eq('user_id', user!.id);

        // Add this SMM item to cart silently, then jump to checkout
        const { error } = await supabase
          .from('cart_items')
          .insert({
            user_id: user!.id,
            product_id: product.id,
            quantity: qty,
            target_link: targetLink.trim()
          } as any);
        if (error) {
          push(error.message, 'error');
          setBuyBusy(false);
          return;
        }
        nav('/checkout');
      } catch (e) {
        push('Something went wrong', 'error');
        setBuyBusy(false);
      }
      return;
    }

    // Regular product — same as before
    await add(product.id, qty, null, true);
    nav('/checkout');
  };

  const copySku = async () => {
    if (!product?.sku) return;
    await navigator.clipboard.writeText(product.sku);
    setCopied(true);
    push('SKU copied', 'success');
    setTimeout(() => setCopied(false), 1500);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-white p-4">
        <div className="flex gap-4">
          <div className="w-[26%] aspect-square rounded-2xl bg-ink-100 skeleton" />
          <div className="flex-1 space-y-2 pt-2">
            <div className="h-5 w-3/4 rounded bg-ink-100 skeleton" />
            <div className="h-4 w-1/2 rounded bg-ink-100 skeleton" />
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="p-8 text-center">
        <p className="font-semibold">Product not found</p>
        <button
          onClick={() => nav('/')}
          className="mt-4 px-4 py-2 rounded-xl bg-ink-900 text-white text-sm"
        >
          Back home
        </button>
      </div>
    );
  }

  const off = discountPct(
    Number(product.price),
    product.compare_at_price ? Number(product.compare_at_price) : null
  );

  const total = Number(product.price) * qty;

  return (
    <div className="min-h-screen bg-white pb-28">
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur safe-top">
        <div className="px-4 py-3 flex items-center justify-between">
          <button
            onClick={() => nav(-1)}
            className="w-10 h-10 rounded-full bg-ink-900/[0.06] flex items-center justify-center active:bg-ink-900/[0.1] transition"
          >
            <ArrowLeft size={17} />
          </button>
          <button
            onClick={toggleFav}
            className="w-10 h-10 rounded-full bg-ink-900/[0.06] flex items-center justify-center active:bg-ink-900/[0.1] transition"
          >
            <Heart
              size={17}
              className={fav ? 'fill-red-500 text-red-500' : 'text-ink-700'}
            />
          </button>
        </div>
      </div>

      <div className="px-4 pt-1">
        <div className="flex gap-4 items-start">
          <div className="relative w-[26%] shrink-0">
            <div className="aspect-square rounded-2xl overflow-hidden bg-ink-900/[0.04] flex items-center justify-center">
              {product.thumbnail ? (
                <img
                  src={product.thumbnail}
                  alt={product.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-ink-300 text-[10px]">No image</div>
              )}
            </div>
            {off > 0 && (
              <span className="absolute -top-1.5 -left-1.5 bg-brand-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                −{off}%
              </span>
            )}
          </div>

          <div className="flex-1 min-w-0 pt-0.5">
            {product.brand && (
              <p className="text-[10px] font-semibold text-ink-500 uppercase tracking-wide">
                {product.brand}
              </p>
            )}
            <h1 className="text-[17px] font-bold tracking-tight leading-snug mt-0.5 line-clamp-2">
              {product.name}
            </h1>

            <div className="mt-2 flex items-baseline gap-1.5 flex-wrap">
              <span className="text-[22px] font-bold text-brand-600 tabular-nums leading-none">
                {birr(product.price)}
              </span>
              {product.compare_at_price &&
                Number(product.compare_at_price) > Number(product.price) && (
                  <span className="text-[12px] text-ink-400 line-through tabular-nums">
                    {birr(product.compare_at_price)}
                  </span>
                )}
            </div>

            <div className="mt-2 flex items-center gap-1.5 flex-wrap">
              <span
                className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${
                  product.stock > 0
                    ? 'bg-brand-50 text-brand-700'
                    : 'bg-red-50 text-red-700'
                }`}
              >
                {product.stock > 0 ? `In stock · ${product.stock}` : 'Out of stock'}
              </span>
              {product.validity_days && (
                <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-ink-900/[0.05] text-ink-700">
                  {product.validity_days}d access
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-4 mt-5 border-t border-ink-900/[0.06]" />

      <div className="px-4 pt-5">
        <section>
          <h2 className="text-[13px] font-bold text-ink-900">Description</h2>
          <p className="mt-2 text-[13px] text-ink-600 whitespace-pre-wrap leading-relaxed">
            {product.description || 'No description provided.'}
          </p>
        </section>

        {isSmm && (
          <section className="mt-5">
            <label className="block">
              <span className="flex items-center gap-1.5 text-[13px] font-bold text-ink-900 mb-2">
                <Link2 size={14} className="text-brand-600" />
                Target link
              </span>
              <input
                type="text"
                value={targetLink}
                onChange={(e) => { setTargetLink(e.target.value); setLinkError(null); }}
                placeholder="https://t.me/yourchannel"
                className="w-full h-12 px-4 rounded-2xl bg-ink-900/[0.04] border border-ink-900/10 outline-none text-[13px] focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 transition"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-[10px] text-ink-500 mt-1.5">
                Paste the URL or username where the service will be delivered.
              </p>
              {linkError && (
                <p className="text-[11px] text-red-600 font-medium mt-1.5">{linkError}</p>
              )}
            </label>
          </section>
        )}

        <section className="mt-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[13px] font-bold text-ink-900">
                {isSmm ? 'Amount' : 'Quantity'}
              </span>
              {isSmm && product.smm_min && product.smm_max && (
                <p className="text-[10px] text-ink-500 mt-0.5">
                  Min {product.smm_min.toLocaleString()} · Max {product.smm_max.toLocaleString()}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1 bg-ink-900/[0.05] rounded-2xl p-1">
              <button
                onClick={() => setQty((q) => Math.max(minQty, q - (isSmm ? 100 : 1)))}
                className="w-9 h-9 rounded-xl bg-white flex items-center justify-center active:scale-95 transition shadow-sm"
              >
                <Minus size={14} />
              </button>
              <input
                type="number"
                value={qty}
                min={minQty}
                max={maxQty}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (!isNaN(v)) setQty(Math.min(maxQty, Math.max(minQty, v)));
                }}
                className="w-20 text-center font-bold tabular-nums bg-transparent outline-none text-[15px]"
              />
              <button
                onClick={() => setQty((q) => Math.min(maxQty, q + (isSmm ? 100 : 1)))}
                className="w-9 h-9 rounded-xl bg-white flex items-center justify-center active:scale-95 transition shadow-sm"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        </section>

        <section className="mt-5 rounded-2xl bg-brand-50 border border-brand-100 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-brand-700 uppercase tracking-wide">
                Order total
              </p>
              <p className="text-[10px] text-brand-600 mt-0.5">
                {birr(product.price)} × {qty.toLocaleString()}
              </p>
            </div>
            <p className="text-[20px] font-bold text-brand-700 tabular-nums">
              {birr(total)}
            </p>
          </div>
        </section>

        <section className="mt-5 rounded-2xl bg-ink-900/[0.03] p-4 space-y-3">
          {product.sku && (
            <SpecRow
              label="SKU"
              value={product.sku}
              onCopy={copySku}
              copied={copied}
            />
          )}
          <SpecRow label="Type" value={isSmm ? product.smm_type || 'SMM service' : 'Digital download'} />
          {product.brand && <SpecRow label="Brand" value={product.brand} />}
          {product.validity_days && (
            <SpecRow label="Validity" value={`${product.validity_days} days`} />
          )}
        </section>

        {/* Actions — SMM: only Buy now (full width). Regular: both buttons */}
        {isSmm ? (
          <section className="mt-4">
            <button
              disabled={product.stock <= 0 || buyBusy}
              onClick={buyNow}
              className="w-full h-14 rounded-2xl bg-brand-600 text-white font-bold active:bg-brand-700 transition disabled:opacity-40 flex items-center justify-center gap-2 shadow-float"
            >
              {buyBusy ? (
                <>Processing…</>
              ) : (
                <>
                  <Zap size={16} fill="white" />
                  Buy now
                  <span className="text-white font-bold tabular-nums">
                    · {birr(total)}
                  </span>
                </>
              )}
            </button>
            <p className="text-[10px] text-ink-400 text-center mt-2">
              SMM services are one-time purchases — no cart needed.
            </p>
          </section>
        ) : (
          <section className="mt-4 flex gap-2">
            <button
              disabled={product.stock <= 0}
              onClick={doAdd}
              className="flex-1 h-12 rounded-2xl bg-ink-900/[0.06] text-ink-900 font-semibold active:bg-ink-900/[0.1] transition disabled:opacity-40"
            >
              Add to cart
            </button>
            <button
              disabled={product.stock <= 0}
              onClick={buyNow}
              className="flex-1 h-12 rounded-2xl bg-brand-600 text-white font-semibold active:bg-brand-700 transition disabled:opacity-40 flex items-center justify-center gap-1.5 px-3 overflow-hidden"
            >
              <span className="whitespace-nowrap">Buy now</span>
              <span className="text-white text-[12px] font-semibold tabular-nums whitespace-nowrap">
                · {birr(total)}
              </span>
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

function SpecRow({
  label,
  value,
  onCopy,
  copied
}: {
  label: string;
  value: string;
  onCopy?: () => void;
  copied?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-semibold text-ink-500 uppercase tracking-wide">
        {label}
      </span>
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-medium text-ink-900 truncate">{value}</span>
        {onCopy && (
          <button onClick={onCopy} className="p-1.5 rounded-lg bg-white shrink-0">
            {copied ? (
              <Check size={11} className="text-brand-600" />
            ) : (
              <Copy size={11} className="text-ink-500" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
