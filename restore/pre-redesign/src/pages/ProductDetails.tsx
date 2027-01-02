import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Heart, Minus, Plus, Check, Copy, Link2, Zap, FileText, Database, Layers, ChevronDown, ChevronRight, Info, Wallet, PackageCheck, Star, Loader2, MessageCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import { birr, discountPct } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import { useToast } from '@/context/ToastContext';

export default function ProductDetails() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();
  
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(1);
  const [fav, setFav] = useState(false);
  const [copied, setCopied] = useState(false);
  const [targetLink, setTargetLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [buyBusy, setBuyBusy] = useState(false);
  const [msgBusy, setMsgBusy] = useState(false);

  // Thumbnail State
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  // Reviews State
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewLoading, setReviewLoading] = useState(true);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [id]);

  useEffect(() => {
    (async () => {
      if (!id) return;
      setLoading(true);
      
      const { data } = await supabase.from('products').select('*').eq('id', id).maybeSingle();
      setProduct(data);
      
      if (data && user) {
        const { data: f } = await supabase.from('favorites').select('id').eq('user_id', user.id).eq('product_id', data.id).maybeSingle();
        setFav(!!f);
      }
      if (data?.smm_service_id && data.smm_min) {
        setQty(Math.max(1, data.smm_min));
      }

      // Fix Broken Thumbnail: Get Signed URL from R2
      if (data?.thumbnail && !data.thumbnail.startsWith('http')) {
        const { data: r2Data } = await supabase.functions.invoke('r2-download', { body: { fileKey: data.thumbnail } });
        if (r2Data?.downloadUrl) setThumbUrl(r2Data.downloadUrl);
      } else if (data?.thumbnail) {
        setThumbUrl(data.thumbnail);
      }

      setLoading(false);

      // Fetch Reviews manually to avoid join errors
      setReviewLoading(true);
      const { data: revData } = await supabase
        .from('reviews')
        .select('*')
        .eq('product_id', id)
        .order('created_at', { ascending: false });
      
      if (revData && revData.length > 0) {
        const userIds = [...new Set(revData.map(r => r.user_id))];
        const { data: profiles } = await supabase.from('profiles').select('id, full_name, avatar_url').in('id', userIds);
        
        const enrichedReviews = revData.map(rev => ({
          ...rev,
          profile: profiles?.find(p => p.id === rev.user_id)
        }));
        setReviews(enrichedReviews);
      } else {
        setReviews([]);
      }
      setReviewLoading(false);
    })();
  }, [id, user]);

  const isSmm = !!product?.smm_service_id;

  const toggleFav = async () => {
    if (!product) return;
    if (!user) { requireLogin(); return; }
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
    if (!/^https?:\/\//i.test(t) && !/^@/.test(t) && !/^[a-zA-Z0-9._-]+$/.test(t)) return 'Enter a valid URL or username';
    return null;
  };

  const minQty = isSmm && product?.smm_min ? product.smm_min : 1;
  const maxQty = isSmm && product?.smm_max ? product.smm_max : product?.stock ?? 9999;

  const messageSeller = async () => {
    if (!product) return;
    if (!user) {
      push('Sign in to message the seller', 'error');
      nav('/login');
      return;
    }
    const sellerId = product.seller_id;
    if (!sellerId) {
      push('This listing has no seller attached', 'error');
      return;
    }
    if (sellerId === user.id) {
      push('This is your own listing', 'error');
      return;
    }
    setMsgBusy(true);
    const { data, error } = await supabase.rpc('get_or_create_conversation', {
      p_seller: sellerId,
      p_product: product.id,
    });
    setMsgBusy(false);
    const res = data as { conversation_id?: string; error?: string } | null;
    if (error || res?.error) {
      push(error?.message || res?.error || 'Could not open the chat', 'error');
      return;
    }
    if (res?.conversation_id) nav(`/chat/${res.conversation_id}`);
  };

  const buyNow = async () => {
    if (!product || buyBusy) return;
    if (!user) { requireLogin(); return; }
    if (isSmm) {
      const err = validateLink();
      if (err) { setLinkError(err); return; }
      setLinkError(null);
      setBuyBusy(true);
      nav(`/checkout?product=${product.id}&qty=${qty}&target=${encodeURIComponent(targetLink.trim())}`);
      return;
    }
    nav(`/checkout?product=${product.id}&qty=${qty}`);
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
      <div className="min-h-screen bg-[#f8fafc] p-4">
        <div className="flex gap-4">
          <div className="w-24 h-24 rounded-3xl bg-gray-200 animate-pulse" />
          <div className="flex-1 space-y-3 pt-2">
            <div className="h-6 w-3/4 rounded bg-gray-200 animate-pulse" />
            <div className="h-5 w-1/3 rounded bg-gray-200 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="p-8 text-center mt-20">
        <p className="font-semibold text-lg">Product not found</p>
        <button onClick={() => nav('/')} className="mt-4 px-6 py-2.5 rounded-xl bg-[#178a49] text-white text-sm font-bold">Back home</button>
      </div>
    );
  }

  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);
  const total = Number(product.price) * qty;
  const avgRating = reviews.length > 0 ? (reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length) : 0;

  // --- SHARED ELEMENTS ---
  const infoEl = (
    <div className="flex-1 min-w-0 pt-0.5 lg:pt-0">
      {product.brand && <p className="text-[10px] font-semibold text-ink-500 uppercase tracking-wide">{product.brand}</p>}
      <h1 className="text-[17px] font-bold tracking-tight leading-snug mt-0.5 line-clamp-2 lg:text-[26px] lg:line-clamp-4">{product.name}</h1>
      <div className="mt-2 flex items-baseline gap-1.5 flex-wrap">
        <span className="text-[22px] lg:text-[34px] font-bold text-brand-600 tabular-nums leading-none">{birr(product.price)}</span>
        {product.compare_at_price && Number(product.compare_at_price) > Number(product.price) && (
          <span className="text-[12px] text-ink-400 line-through tabular-nums">{birr(product.compare_at_price)}</span>
        )}
      </div>
      <div className="mt-2 flex items-center gap-1.5 flex-wrap">
        <span className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${product.stock > 0 ? 'bg-brand-50 text-brand-700' : 'bg-red-50 text-red-700'}`}>
          {product.stock > 0 ? `In stock · ${product.stock}` : 'Out of stock'}
        </span>
        {product.validity_days && (
          <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-ink-900/[0.05] text-ink-700">{product.validity_days}d access</span>
        )}
      </div>
    </div>
  );

  const descEl = (
    <section>
      <h2 className="text-[13px] lg:text-[17px] font-bold text-ink-900">Description</h2>
      <p className="mt-2 text-[13px] lg:text-[15px] text-ink-600 whitespace-pre-wrap leading-relaxed">{product.description || 'No description provided.'}</p>
    </section>
  );

  const reviewsEl = (
    <div className="bg-white rounded-[24px] p-5 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100 lg:border-ink-900/[0.06] lg:rounded-3xl lg:p-8">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center text-amber-500">
            <Star size={18} fill="currentColor" />
          </div>
          <h2 className="font-bold text-[16px] lg:text-[17px] text-[#1d1d1f] lg:text-ink-900">Customer Reviews</h2>
        </div>
        {reviews.length > 0 && (
          <div className="flex items-center gap-1 bg-amber-50 px-3 py-1.5 rounded-full">
            <Star size={14} className="text-amber-500 fill-amber-500" />
            <span className="font-bold text-amber-700 text-[14px]">{avgRating.toFixed(1)}</span>
            <span className="text-amber-600/70 text-[12px]">({reviews.length})</span>
          </div>
        )}
      </div>

      {reviewLoading ? (
        <div className="flex justify-center py-6"><Loader2 className="animate-spin text-gray-400" size={24} /></div>
      ) : reviews.length === 0 ? (
        <div className="text-center py-8 bg-gray-50 rounded-2xl">
          <Star size={24} className="mx-auto text-gray-300 mb-2" />
          <p className="text-[13px] text-gray-500 font-medium">No reviews yet.</p>
          <p className="text-[11px] text-gray-400 mt-1">Buy this product to leave the first review!</p>
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.map((rev) => (
            <div key={rev.id} className="border-b border-gray-100 pb-4 last:border-0 last:pb-0">
              <div className="flex items-start justify-between mb-2">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center font-bold text-sm overflow-hidden border border-gray-200 shadow-sm">
                    {rev.profile?.avatar_url ? (
                      <img src={rev.profile.avatar_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      rev.profile?.full_name?.charAt(0).toUpperCase() || 'U'
                    )}
                  </div>
                  <div>
                    <p className="font-bold text-[14px] text-gray-900">{rev.profile?.full_name || 'Anonymous User'}</p>
                    <div className="flex items-center gap-0.5 mt-0.5">
                      {[1, 2, 3, 4, 5].map(star => (
                        <Star key={star} size={12} className={rev.rating >= star ? "fill-amber-400 text-amber-400" : "text-gray-300"} />
                      ))}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-medium text-gray-400">{new Date(rev.created_at).toLocaleDateString()}</span>
              </div>
              {rev.comment && <p className="text-[13px] text-gray-600 mt-2 leading-relaxed bg-gray-50/50 p-3 rounded-xl">{rev.comment}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const optionsEl = (
    <>
      {isSmm && (
        <section className="mt-5">
          <label className="block">
            <span className="flex items-center gap-1.5 text-[13px] font-bold text-ink-900 mb-2">
              <Link2 size={14} className="text-brand-600" /> Target link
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
            <p className="text-[10px] text-ink-500 mt-1.5">Paste the URL or username where the service will be delivered.</p>
            {linkError && <p className="text-[11px] text-red-600 font-medium mt-1.5">{linkError}</p>}
          </label>
        </section>
      )}

      <section className="mt-5">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-[13px] font-bold text-ink-900">{isSmm ? 'Amount' : 'Quantity'}</span>
            {isSmm && product.smm_min && product.smm_max && (
              <p className="text-[10px] text-ink-500 mt-0.5">Min {product.smm_min.toLocaleString()} · Max {product.smm_max.toLocaleString()}</p>
            )}
          </div>
          <div className="flex items-center gap-1 bg-ink-900/[0.05] rounded-2xl p-1">
            <button onClick={() => setQty((q) => Math.max(minQty, q - (isSmm ? 100 : 1)))} className="w-9 h-9 rounded-xl bg-white flex items-center justify-center active:scale-95 transition shadow-sm">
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
            <button onClick={() => setQty((q) => Math.min(maxQty, q + (isSmm ? 100 : 1)))} className="w-9 h-9 rounded-xl bg-white flex items-center justify-center active:scale-95 transition shadow-sm">
              <Plus size={14} />
            </button>
          </div>
        </div>
      </section>

      <section className="mt-5 rounded-2xl bg-brand-50 border border-brand-100 p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-brand-700 uppercase tracking-wide">Order total</p>
            <p className="text-[10px] text-brand-600 mt-0.5">{birr(product.price)} × {qty.toLocaleString()}</p>
          </div>
          <p className="text-[20px] font-bold text-brand-700 tabular-nums">{birr(total)}</p>
        </div>
      </section>

      <section className="mt-5 rounded-2xl bg-ink-900/[0.03] p-4 space-y-3">
        {product.sku && <SpecRow label="SKU" value={product.sku} onCopy={copySku} copied={copied} />}
        <SpecRow label="Type" value={isSmm ? product.smm_type || 'SMM service' : 'Digital download'} />
        {product.brand && <SpecRow label="Brand" value={product.brand} />}
        {product.validity_days && <SpecRow label="Validity" value={`${product.validity_days} days`} />}
      </section>

      {isSmm ? (
        <section className="mt-4">
          <button
            disabled={product.stock <= 0 || buyBusy}
            onClick={buyNow}
            className="w-full h-14 rounded-2xl bg-brand-600 lg:bg-ink-900 lg:hover:bg-ink-500 text-white font-bold active:bg-brand-700 transition disabled:opacity-40 flex items-center justify-center gap-2 shadow-float"
          >
            {buyBusy ? (<>Processing…</>) : (
              <><Zap size={16} fill="white" /> Buy now <span className="text-white font-bold tabular-nums">· {birr(total)}</span></>
            )}
          </button>
          <p className="text-[10px] text-ink-400 text-center mt-2">Instant delivery after payment.</p>
        </section>
      ) : (
        <section className="mt-4">
          <button disabled={product.stock <= 0} onClick={buyNow} className="w-full h-12 rounded-2xl bg-brand-600 lg:bg-ink-900 lg:hover:bg-ink-500 text-white font-semibold active:bg-brand-700 transition disabled:opacity-40 flex items-center justify-center gap-1.5 px-3 overflow-hidden">
            <span className="whitespace-nowrap">Buy now</span>
            <span className="text-white text-[12px] font-semibold tabular-nums whitespace-nowrap">· {birr(total)}</span>
          </button>
        </section>
      )}

      {!(user && product.seller_id === user.id) && (
        <section className="mt-3">
          <button
            onClick={messageSeller}
            disabled={msgBusy}
            className="w-full h-12 rounded-2xl bg-white border border-ink-900/10 text-ink-900 font-semibold active:bg-ink-900/5 transition disabled:opacity-40 flex items-center justify-center gap-2"
          >
            {msgBusy ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />}
            Message seller
          </button>
          {product.seller_id && <p className="text-[10px] text-ink-400 text-center mt-2">Negotiate a price in chat, then pay safely through Shega Deals escrow.</p>}
        </section>
      )}
    </>
  );

  return (
    <>
      <Header desktopOnly />
      <div className="min-h-screen bg-white pb-28 lg:bg-transparent lg:max-w-6xl lg:mx-auto lg:pb-16">
        
        {/* MOBILE VIEW */}
        <div className="lg:hidden">
          <div className="px-5 pt-4 pb-2 flex items-center justify-between sticky top-0 z-30 bg-white/95 backdrop-blur">
            <button onClick={() => nav(-1)} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 active:scale-95 transition">
              <ArrowLeft size={20} />
            </button>
            <button onClick={toggleFav} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 active:scale-95 transition">
              <Heart size={20} className={fav ? 'fill-red-500 text-red-500' : ''} />
            </button>
          </div>

          <div className="bg-[#f8fafc] min-h-screen font-outfit">
            <div className="px-5 pt-2 flex gap-4 items-start">
              <div className="relative w-[110px] h-[110px] shrink-0">
                <div className="w-full h-full rounded-[26px] bg-white shadow-sm border border-gray-100 p-1">
                  <div className="w-full h-full rounded-[22px] overflow-hidden bg-gray-50 flex items-center justify-center">
                    {thumbUrl ? (
                      <img src={thumbUrl} alt={product.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-gray-300 text-[10px]">No image</span>
                    )}
                  </div>
                </div>
                {product.stock > 0 && (
                  <div className="absolute -top-1 -right-1 bg-[#178a49] rounded-full p-1.5 border-2 border-[#f8fafc] shadow-sm">
                    <Zap size={14} fill="white" className="text-white" />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0 pt-1">
                <h1 className="text-[22px] font-extrabold text-[#1d1d1f] leading-tight line-clamp-2">{product.name}</h1>
                <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                  <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full ${product.stock > 0 ? 'bg-[#eef8f3] text-[#178a49]' : 'bg-red-50 text-red-600'}`}>
                    <Zap size={12} fill="currentColor" /> {product.stock > 0 ? `IN STOCK · ${product.stock.toLocaleString()}` : 'OUT OF STOCK'}
                  </span>
                </div>
                <div className="text-[28px] font-extrabold text-[#178a49] mt-2 tracking-tight">
                  {birr(product.price)}
                </div>
              </div>
            </div>

            <div className="px-4 mt-6 space-y-4">
              {/* Description Card */}
              <div className="bg-white rounded-[24px] p-5 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-8 h-8 rounded-lg bg-[#eef8f3] flex items-center justify-center text-[#178a49]"><FileText size={18} strokeWidth={2.5} /></div>
                  <h2 className="font-bold text-[16px] text-[#1d1d1f]">Description</h2>
                </div>
                <p className="text-[14px] text-gray-600 leading-relaxed whitespace-pre-wrap">{product.description || 'No description provided.'}</p>
              </div>

              {/* Target Link Card */}
              {isSmm && (
                <div className="bg-white rounded-[24px] p-5 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-8 h-8 rounded-lg bg-[#eef8f3] flex items-center justify-center text-[#178a49]"><Link2 size={18} strokeWidth={2.5} /></div>
                    <h2 className="font-bold text-[16px] text-[#1d1d1f]">Target link</h2>
                  </div>
                  <input
                    type="text"
                    value={targetLink}
                    onChange={(e) => { setTargetLink(e.target.value); setLinkError(null); }}
                    placeholder="https://t.me/yourchannel"
                    className="w-full h-12 px-4 rounded-[16px] bg-[#f8fafc] border border-gray-200 outline-none text-[14px] focus:border-[#178a49] focus:ring-2 focus:ring-[#178a49]/20 transition placeholder:text-gray-400"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <div className="flex items-start gap-1.5 mt-2.5 text-gray-500">
                    <Info size={14} className="mt-0.5 shrink-0" />
                    <p className="text-[12px] font-medium leading-snug">Paste the URL or username where the service will be delivered.</p>
                  </div>
                  {linkError && <p className="text-[12px] text-red-600 font-bold mt-2">{linkError}</p>}
                </div>
              )}

              {/* Amount / Quantity Card */}
              <div className="bg-white rounded-[24px] p-4 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[#eef8f3] flex items-center justify-center text-[#178a49]"><Database size={18} strokeWidth={2.5} /></div>
                  <div>
                    <h2 className="font-bold text-[16px] text-[#1d1d1f] leading-tight">{isSmm ? 'Amount' : 'Quantity'}</h2>
                    {isSmm && product.smm_min && <p className="text-[11px] text-gray-500 font-medium mt-0.5">Min {product.smm_min.toLocaleString()} · Max {product.smm_max?.toLocaleString()}</p>}
                  </div>
                </div>
                <div className="flex items-center bg-[#f8fafc] border border-gray-200 rounded-full p-1">
                  <button onClick={() => setQty((q) => Math.max(minQty, q - (isSmm ? 100 : 1)))} className="w-8 h-8 rounded-full bg-white shadow-sm flex items-center justify-center active:scale-95 text-gray-600">
                    <Minus size={16} strokeWidth={3} />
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
                    className="w-14 text-center font-bold text-[16px] bg-transparent outline-none tabular-nums"
                  />
                  <button onClick={() => setQty((q) => Math.min(maxQty, q + (isSmm ? 100 : 1)))} className="w-8 h-8 rounded-full bg-white shadow-sm flex items-center justify-center active:scale-95 text-gray-600">
                    <Plus size={16} strokeWidth={3} />
                  </button>
                </div>
              </div>

              {/* Order Total Card */}
              <div className="bg-[#eefaf3] rounded-[24px] p-5 flex items-center justify-between border border-[#178a49]/10 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center text-[#178a49] shadow-sm"><FileText size={18} strokeWidth={2.5} /></div>
                  <div>
                    <h2 className="font-extrabold text-[16px] text-[#178a49]">Order Total</h2>
                    <p className="text-[12px] font-semibold text-[#178a49]/70 mt-0.5">{birr(product.price)} × {qty.toLocaleString()}</p>
                  </div>
                </div>
                <p className="text-[22px] font-extrabold text-[#178a49] tabular-nums">{birr(total)}</p>
              </div>

              {/* Type Dropdown */}
              <div className="bg-white rounded-[24px] p-5 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] border border-gray-100 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Layers size={20} className="text-gray-500" />
                  <span className="font-bold text-[15px] text-[#1d1d1f]">Type</span>
                </div>
                <div className="flex items-center gap-1.5 text-[14px] font-semibold text-gray-600">
                  {isSmm ? 'Default' : 'Standard'} <ChevronDown size={16} />
                </div>
              </div>

              {/* Action Button */}
              <div className="pt-2">
                {isSmm ? (
                  <button
                    disabled={product.stock <= 0 || buyBusy}
                    onClick={buyNow}
                    className="w-full h-[60px] rounded-full bg-[#178a49] hover:bg-[#0f7038] text-white font-bold text-[18px] shadow-[0_8px_20px_-6px_rgba(23,138,73,0.5)] active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                  >
                    <Zap size={20} fill="white" /> {buyBusy ? 'Processing…' : `Buy now · ${birr(total)}`}
                    <ChevronRight size={20} strokeWidth={3} />
                  </button>
                ) : (
                  <button disabled={product.stock <= 0} onClick={buyNow} className="w-full h-[56px] rounded-full bg-[#178a49] hover:bg-[#0f7038] text-white font-bold text-[15px] shadow-[0_8px_20px_-6px_rgba(23,138,73,0.5)] active:scale-[0.98] transition-all flex items-center justify-center gap-2">
                    Buy now · {birr(total)} <ChevronRight size={18} strokeWidth={3} />
                  </button>
                )}
                <button
                  onClick={messageSeller}
                  disabled={msgBusy}
                  className="w-full h-[52px] mt-3 rounded-full bg-white border border-gray-200 text-[#1d1d1f] font-bold text-[15px] active:bg-gray-50 transition disabled:opacity-40 flex items-center justify-center gap-2"
                >
                  {msgBusy ? <Loader2 size={18} className="animate-spin" /> : <MessageCircle size={18} />}
                  Message seller
                </button>
                <p className="text-[11px] font-medium text-gray-400 text-center mt-2">Agree a price in chat — Shega Deals holds the money in escrow until you confirm delivery.</p>
                {isSmm && <p className="text-[12px] font-medium text-gray-400 text-center mt-4">Instant delivery after payment.</p>}
              </div>

              {/* MOVED: REVIEWS SECTION AT THE VERY BOTTOM */}
              <div className="pb-8">
                {reviewsEl}
              </div>
            </div>
          </div>
        </div>

        {/* DESKTOP VIEW */}
        <div className="hidden lg:grid grid-cols-1 min-[1000px]:grid-cols-[minmax(0,1fr)_440px] gap-8 items-start mt-2">
          <div className="space-y-5">
            <div className="relative bg-white rounded-3xl border border-ink-900/[0.06] p-6">
              <div className="aspect-square max-w-[300px] mx-auto rounded-2xl overflow-hidden bg-ink-900/[0.04] flex items-center justify-center">
                {thumbUrl ? (
                  <img src={thumbUrl} alt={product.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="text-ink-300 text-[12px]">No image</div>
                )}
              </div>
              {off > 0 && (
                <span className="absolute top-5 left-5 bg-red-500 text-white text-[13px] font-bold px-3 py-1 rounded-full shadow-md">−{off}%</span>
              )}
            </div>
            <div className="bg-white rounded-3xl border border-ink-900/[0.06] p-8">{descEl}</div>
            
            {/* MOVED: DESKTOP REVIEWS AT THE BOTTOM LEFT */}
            {reviewsEl}
          </div>

          <aside className="min-[1000px]:sticky top-28 bg-white rounded-3xl border border-ink-900/[0.06] p-7 shadow-apple">
            {infoEl}
            <div className="mt-6">{optionsEl}</div>
            <div className="mt-5 grid gap-2.5 text-[12px] text-ink-500">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-green-100 text-green-700 flex items-center justify-center shrink-0"><Wallet size={14} /></span>
                Paid from your wallet balance
              </div>
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0"><PackageCheck size={14} /></span>
                Order details saved in My Products
              </div>
            </div>
          </aside>
        </div>

      </div>
    </>
  );
}

function SpecRow({ label, value, onCopy, copied }: { label: string; value: string; onCopy?: () => void; copied?: boolean; }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-semibold text-ink-500 uppercase tracking-wide">{label}</span>
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-medium text-ink-900 truncate">{value}</span>
        {onCopy && (
          <button onClick={onCopy} className="p-1.5 rounded-lg bg-white shrink-0">
            {copied ? <Check size={11} className="text-brand-600" /> : <Copy size={11} className="text-ink-500" />}
          </button>
        )}
      </div>
    </div>
  );
}
