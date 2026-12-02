import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Heart, Share2,   Star, Loader2, MessageCircle, Link2, Zap,
  Check, Copy, PackageCheck, ShieldCheck, ImageOff
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import Avatar from '@/components/ui/Avatar';
import type { Product } from '@/lib/types';
import { birr, discountPct, cn } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import { useToast } from '@/context/ToastContext';
import { Price, QtyStepper } from '@/components/ui/Price';
import InfoTile from '@/components/ui/InfoTile';
import GlassButton from '@/components/ui/GlassButton';
import Segmented from '@/components/ui/Segmented';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';

type Tab = 'overview' | 'specs' | 'reviews';

/**
 * Pulls a soft tint out of the product photo.
 *
 * The dominant colour is lightened toward white before use, so it reads as a
 * pastel wash (never muddy brown or grey). Dark or dull photos fall back to
 * the brand green tint.
 */
function useProductTint(src?: string | null) {
  const [tint, setTint] = useState<string | null>(null);
  useEffect(() => {
    if (!src) { setTint(null); return; }
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 160) continue;
          const max = Math.max(data[i], data[i + 1], data[i + 2]);
          const min = Math.min(data[i], data[i + 1], data[i + 2]);
          if (max - min < 14) continue; // skip greys / studio white
          r += data[i]; g += data[i + 1]; b += data[i + 2]; n += 1;
        }
        if (n === 0 || !alive) return;

        const R = r / n / 255, G = g / n / 255, B = b / n / 255;
        const hi = Math.max(R, G, B);
        const lo = Math.min(R, G, B);
        const l = (hi + lo) / 2;
        const s = hi === lo ? 0 : l > 0.5 ? (hi - lo) / (2 - hi - lo) : (hi - lo) / (hi + lo);

        // Too dark or too grey would turn into mud on screen → brand green.
        if (l < 0.3 || s < 0.22) { setTint(null); return; }

        // Lighten toward white so the wash stays pastel in both themes.
        const k = Math.min(0.8, Math.max(0, (0.76 - l) / (1 - l)));
        const mix = (c: number) => Math.round((c + (1 - c) * k) * 255);
        setTint(`${mix(R)} ${mix(G)} ${mix(B)}`);
      } catch { /* tainted canvas / CORS — keep the neutral tint */ }
    };
    img.src = src;
    return () => { alive = false; };
  }, [src]);
  return tint;
}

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
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState<string | null>(null);
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewLoading, setReviewLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('overview');
  const [gallery, setGallery] = useState(0);
  const tabsRef = useRef<HTMLDivElement>(null);

  const tint = useProductTint(thumbUrl);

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
      if (data?.smm_service_id && data.smm_min) setQty(Math.max(1, data.smm_min));

      if (data?.category_id) {
        const { data: cat } = await supabase.from('categories').select('name').eq('id', data.category_id).maybeSingle();
        setCategoryName(cat?.name ?? null);
      } else {
        setCategoryName(null);
      }

      if (data?.thumbnail && !data.thumbnail.startsWith('http')) {
        const { data: r2Data } = await supabase.functions.invoke('r2-download', { body: { fileKey: data.thumbnail } });
        if (r2Data?.downloadUrl) setThumbUrl(r2Data.downloadUrl);
      } else if (data?.thumbnail) {
        setThumbUrl(data.thumbnail);
      }

      setLoading(false);

      setReviewLoading(true);
      const { data: revData } = await supabase
        .from('reviews')
        .select('*')
        .eq('product_id', id)
        .order('created_at', { ascending: false });

      if (revData && revData.length > 0) {
        const userIds = [...new Set(revData.map((r) => r.user_id))];
        const { data: profiles } = await supabase.from('profiles').select('id, full_name, avatar_url').in('id', userIds);
        setReviews(revData.map((rev) => ({ ...rev, profile: profiles?.find((p) => p.id === rev.user_id) })));
      } else {
        setReviews([]);
      }
      setReviewLoading(false);
    })();
  }, [id, user]);

  const isSmm = !!product?.smm_service_id;
  const images = useMemo(() => {
    if (!product) return [] as string[];
    // The 1024 master comes first (product page), the card thumbnail last.
    const list = [...(product.images ?? []), thumbUrl].filter(Boolean) as string[];
    return Array.from(new Set(list));
  }, [product, thumbUrl]);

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
    if (!sellerId) { push('This listing has no seller attached', 'error'); return; }
    if (sellerId === user.id) { push('This is your own listing', 'error'); return; }
    setMsgBusy(true);
    const { data, error } = await supabase.rpc('get_or_create_conversation', {
      p_seller: sellerId,
      p_product: product.id
    });
    setMsgBusy(false);
    const res = data as { conversation_id?: string; error?: string } | null;
    if (error || res?.error) {
      push(error?.message || res?.error || 'Could not open the chat', 'error');
      return;
    }
    if (res?.conversation_id) nav(`/chat/${res.conversation_id}`);
  };

  const buyNow = () => {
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

  const share = async () => {
    if (!product) return;
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: product.name, url });
      else { await navigator.clipboard.writeText(url); push('Link copied', 'success'); }
    } catch { /* dismissed */ }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas">
        <div className="px-5 pt-safe">
          <Skeleton className="mt-4 h-[46vh] w-full rounded-hero" />
          <div className="mt-5 space-y-3">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-4/5" />
            <Skeleton className="h-3 w-1/2" />
            <div className="mt-5 grid grid-cols-3 gap-2.5">
              <Skeleton className="h-16 rounded-tile" />
              <Skeleton className="h-16 rounded-tile" />
              <Skeleton className="h-16 rounded-tile" />
            </div>
            <Skeleton className="mt-4 h-28 w-full rounded-[20px]" />
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-canvas">
        <div className="pt-safe px-3">
          <GlassButton onClick={() => nav(-1)} aria-label="Back"><ArrowLeft size={20} /></GlassButton>
        </div>
        <EmptyState
          icon={<PackageCheck size={24} />}
          title="Product not found"
          body="It may have been removed by the seller."
          action={
            <button onClick={() => nav('/')} className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand">
              Back home
            </button>
          }
        />
      </div>
    );
  }

  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);
  const total = Number(product.price) * qty;
  const avgRating = reviews.length > 0 ? reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length : 0;
  const mutedLine = [product.brand, isSmm ? 'SMM service' : 'Digital product', product.validity_days ? `${product.validity_days} days access` : null]
    .filter(Boolean).join(' · ');
  const sellerName = isSmm ? 'Service provider' : 'Shega Gebeya';

  return (
    <div className="min-h-screen bg-canvas pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-16">
      <div className="pt-safe lg:mx-auto lg:max-w-[1120px] lg:px-6">

        {/* ---------------- Hero ---------------- */}
        {/* The artwork's dominant colour, faded into the page. Dark mode caps
            it at 20% (see .pdp-wash) so the photo never sits on a bright block. */}
        <div
          className={cn('relative overflow-hidden rounded-b-[24px] lg:mt-4 lg:rounded-[24px]', tint && 'pdp-wash')}
          style={tint ? ({ '--pdp-tint': tint } as React.CSSProperties) : undefined}
        >
          <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-3 pt-2.5">
            <GlassButton onClick={() => nav(-1)} aria-label="Back" tone="ink">
              <ArrowLeft size={20} />
            </GlassButton>
            <div className="flex items-center gap-2">
              <GlassButton onClick={toggleFav} aria-label="Save" tone="ink">
                <Heart size={19} className={fav ? 'fill-danger text-danger' : 'text-onink'} />
              </GlassButton>
              <GlassButton onClick={share} aria-label="Share" tone="ink">
                <Share2 size={18} />
              </GlassButton>
            </div>
          </div>

          <div className="flex gap-2.5 px-5 pb-4 pt-14">
            {/* Vertical thumbnail rail (only when there is more than one image) */}
            {images.length > 1 && (
              <div className="flex w-12 shrink-0 flex-col gap-2 self-center">
                {images.slice(0, 4).map((src, i) => (
                  <button
                    key={src}
                    onClick={() => setGallery(i)}
                    aria-label={`Photo ${i + 1}`}
                    className={cn(
                      'press h-12 w-12 overflow-hidden rounded-2xl bg-surface/70 p-0.5 ring-1',
                      gallery === i ? 'ring-accent/60' : 'ring-transparent'
                    )}
                  >
                    <img src={src} alt="" className="img-bed h-full w-full rounded-[14px] object-contain" />
                  </button>
                ))}
                {images.length > 4 && (
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-surface/70 text-[12px] font-semibold text-fg">
                    +{images.length - 4}
                  </span>
                )}
              </div>
            )}

            <div className="relative flex min-w-0 flex-1 items-center justify-center">
              {/* Hero: never taller than 36% of the viewport, contained and
                  centred so nothing is clipped at the right edge. */}
              <div className="flex h-[min(34vh,300px)] w-full items-center justify-center overflow-hidden rounded-[24px]">
                {images[gallery] ? (
                  <img
                    src={images[gallery]}
                    alt={product.name}
                    className="h-full w-full rounded-[24px] object-contain"
                  />
                ) : (
                  <div className="img-bed grid h-full w-full place-items-center rounded-[24px] text-faint">
                    <ImageOff size={30} strokeWidth={1.5} aria-hidden />
                  </div>
                )}
              </div>
              {off > 0 && (
                <span className="absolute left-2 top-2 rounded-full bg-deal px-2.5 py-1 text-[11px] font-semibold text-ondeal">
                  −{off}%
                </span>
              )}
            </div>
          </div>

          {images.length > 1 && (
            <div className="flex justify-center gap-1.5 pb-4">
              {images.map((src, i) => (
                <span
                  key={src}
                  className={cn('h-1.5 rounded-full transition-all', i === gallery ? 'w-4 bg-solid' : 'w-1.5 bg-fg/20')}
                />
              ))}
            </div>
          )}
        </div>

        {/* ---------------- Detail ---------------- */}
        <div className="px-5 pt-3 lg:px-0">
          <div className="flex items-center justify-between gap-3">
            <p className="truncate text-[12.5px] text-muted">{sellerName}</p>
            {reviews.length > 0 ? (
              <div className="flex shrink-0 items-center gap-1">
                <Star size={12} className="fill-warn text-warn" />
                <span className="tnum text-[12.5px] font-semibold text-fg">{avgRating.toFixed(1)}</span>
                <span className="tnum text-[11.5px] text-faint">({reviews.length})</span>
              </div>
            ) : (
              <span className="text-[11.5px] text-faint">No reviews yet</span>
            )}
          </div>

          <h1 className="mt-1 line-clamp-2 break-words text-[22px] font-semibold leading-[1.2] tracking-tight text-fg">
            {product.name}
          </h1>
          <p className="mt-1 truncate text-[12px] text-muted">
            {[categoryName, mutedLine].filter(Boolean).join(' · ')}
          </p>

          {/* Price + quantity */}
          <div className="mt-2.5 rounded-[20px] border border-hairline/[0.06] bg-surface p-3.5">
            <Price amount={Number(product.price)} compareAt={product.compare_at_price} size="lg" />
            <p className="mt-1 text-[11.5px] text-muted">
              {product.stock > 0 ? (
                <><span className="font-medium text-ok">In stock</span>{off > 0 && <> · save {off}%</>}</>
              ) : 'Out of stock'}
            </p>

            <div className="mt-2.5 flex items-center justify-between gap-3">
              <span className="text-[12.5px] font-medium text-muted">Quantity</span>
              <QtyStepper value={qty} onChange={setQty} min={minQty} max={maxQty} step={isSmm ? 100 : 1} />
            </div>

            {isSmm && product.smm_min && product.smm_max && (
              <p className="mt-1 text-[11px] text-faint">
                Min {product.smm_min.toLocaleString()} · Max {product.smm_max.toLocaleString()}
              </p>
            )}

            {isSmm && (
              <label className="mt-3 block">
                <span className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-fg">
                  <Link2 size={13} className="text-accent" /> Target link
                </span>
                <input
                  type="text"
                  value={targetLink}
                  onChange={(e) => { setTargetLink(e.target.value); setLinkError(null); }}
                  placeholder="https://t.me/yourchannel"
                  className="inp h-12 rounded-2xl bg-surface2"
                  autoComplete="off"
                  spellCheck={false}
                />
                <span className="mt-1.5 block text-[11px] text-faint">Where the service will be delivered.</span>
                {linkError && <span className="mt-1 block text-[11.5px] font-medium text-danger">{linkError}</span>}
              </label>
            )}

            <div className="mt-3 flex items-baseline justify-between border-t border-hairline/10 pt-3">
              <span className="text-[12.5px] text-muted">Total</span>
              <span className="tnum text-[17px] font-semibold text-fg">{birr(total)}</span>
            </div>

            <button
              onClick={buyNow}
              disabled={product.stock <= 0 || buyBusy}
              className="press mt-3 hidden h-12 w-full items-center justify-center gap-2 rounded-full bg-solid text-[15px] font-semibold text-onbrand disabled:opacity-40 lg:inline-flex"
            >
              {buyBusy ? <Loader2 size={16} className="animate-spin" /> : <Zap size={16} />}
              Buy now
            </button>
          </div>

          {/* Info tiles — text only, plain bordered tiles. */}
          <div className="mt-2.5 flex gap-2">
            <InfoTile label="Delivery" value={isSmm ? 'Instantly' : 'Instant'} />
            <InfoTile label="Method" value="In-app" />
            <InfoTile label="Support" value="24 hours" />
          </div>

          {/* Location / account row */}
          <div className="mt-2.5 flex items-center gap-2 rounded-[20px] border border-hairline/[0.06] bg-surface px-3.5 py-3">
            <p className="min-w-0 flex-1 truncate text-[12.5px] text-muted">
              Delivering to Ethiopia · <span className="font-medium text-fg">Shega wallet</span>
            </p>
            <button onClick={() => nav('/wallet')} className="press text-[12.5px] font-semibold text-accent">
              Update
            </button>
          </div>

          {/* Segmented detail tabs */}
          <div className="sticky top-0 z-20 -mx-5 mt-5 bg-canvas/85 px-5 py-2 backdrop-blur-md">
            <div ref={tabsRef}>
              <Segmented
                items={[
                  { key: 'overview', label: 'Overview' },
                  { key: 'specs', label: 'Specs' },
                  { key: 'reviews', label: 'Reviews', count: reviews.length || undefined }
                ]}
                value={tab}
                onChange={(v) => setTab(v as Tab)}
              />
            </div>
          </div>

          {tab === 'overview' && (
            <div className="mt-3 space-y-3">
              <section className="rounded-[20px] bg-surface p-4">
                <h2 className="text-[15px] font-semibold tracking-tight text-fg">About this product</h2>
                <p className="mt-2 whitespace-pre-wrap text-[14px] leading-relaxed text-muted">
                  {product.description || 'No description provided.'}
                </p>
              </section>

              <section className="rounded-[20px] bg-surface p-4">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-accent/10 text-accent">
                    <ShieldCheck size={15} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-fg">Escrow protected</p>
                    <p className="text-[12px] text-muted">Money is held until you confirm delivery.</p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === 'specs' && (
            <section className="mt-3 rounded-[20px] bg-surface p-4">
              <div className="divide-y divide-hairline/[0.07]">
                {product.sku && <SpecRow label="SKU" value={product.sku} onCopy={copySku} copied={copied} />}
                <SpecRow label="Type" value={isSmm ? product.smm_type || 'SMM service' : 'Digital product'} />
                {product.brand && <SpecRow label="Brand" value={product.brand} />}
                {product.validity_days ? <SpecRow label="Validity" value={`${product.validity_days} days`} /> : null}
                <SpecRow label="Stock" value={product.stock > 0 ? `${product.stock.toLocaleString()} available` : 'Sold out'} />
              </div>
            </section>
          )}

          {tab === 'reviews' && (
            <section className="mt-3 rounded-[20px] bg-surface p-4">
              {reviewLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-12 w-full rounded-tile" />
                  <Skeleton className="h-12 w-full rounded-tile" />
                </div>
              ) : reviews.length === 0 ? (
                <div className="py-6 text-center">
                  <Star size={22} className="mx-auto text-faint" />
                  <p className="mt-2 text-[14px] font-medium text-fg">No reviews yet</p>
                  <p className="mt-0.5 text-[12.5px] text-muted">Buy this product to leave the first one.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {reviews.map((rev) => (
                    <div key={rev.id} className="border-b border-hairline/[0.07] pb-4 last:border-0 last:pb-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar src={rev.profile?.avatar_url} name={rev.profile?.full_name} size={36} />
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-semibold text-fg">{rev.profile?.full_name || 'Anonymous'}</p>
                            <div className="mt-0.5 flex items-center gap-0.5">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <Star key={star} size={11} className={rev.rating >= star ? 'fill-warn text-warn' : 'text-surface3'} />
                              ))}
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] text-faint">{new Date(rev.created_at).toLocaleDateString()}</span>
                      </div>
                      {rev.comment && (
                        <p className="mt-2 rounded-tile bg-surface2 p-3 text-[13px] leading-relaxed text-muted">{rev.comment}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {!(user && product.seller_id === user.id) && (
            <button
              onClick={messageSeller}
              disabled={msgBusy}
              className="press mt-2.5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-surface2 text-[14px] font-semibold text-fg disabled:opacity-40"
            >
              {msgBusy ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />}
              Message seller
            </button>
          )}
        </div>
      </div>

      {/*
        Floating CTA. The bottom nav (and its Deals/chat FAB) is hidden on this
        route, so the two pills sit on the safe area with a soft gradient fade
        behind them and never overlap anything.
      */}
      <div className="fixed inset-x-0 bottom-0 z-40 lg:hidden">
        <div className="pointer-events-none h-6 bg-gradient-to-t from-canvas to-transparent" />
        <div className="nav-glass pb-[calc(12px+env(safe-area-inset-bottom))] pt-2">
          <div className="mx-auto flex max-w-md items-center gap-3 px-5">
            <button
              onClick={toggleFav}
              aria-label={fav ? 'Remove from favourites' : 'Save to favourites'}
              className="press grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full border border-hairline/[0.1] bg-surface"
            >
              <Heart size={21} className={fav ? 'fill-danger text-danger' : 'text-fg'} />
            </button>
            <button
              onClick={buyNow}
              disabled={product.stock <= 0 || buyBusy}
              className="press flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-solid px-4 text-[15px] font-semibold text-onbrand disabled:opacity-40"
            >
              {buyBusy ? <Loader2 size={17} className="animate-spin" /> : null}
              {product.stock > 0 ? <>Buy now · {birr(total)}</> : 'Out of stock'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SpecRow({
  label, value, onCopy, copied
}: { label: string; value: string; onCopy?: () => void; copied?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-[12.5px] text-muted">{label}</span>
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-[13px] font-medium text-fg">{value}</span>
        {onCopy && (
          <button onClick={onCopy} className="press grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface2">
            {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} className="text-muted" />}
          </button>
        )}
      </div>
    </div>
  );
}
