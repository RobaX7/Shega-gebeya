import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Heart, Share2, Star, Loader2, MessageCircle, Link2, Zap,
  Check, Copy, PackageCheck, ImageOff, Clock, ChevronRight, ShieldCheck, Truck, LifeBuoy, Tag
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import Header from '@/components/Header';
import ProductCardDesktop from '@/components/ProductCardDesktop';
import { publicProducts } from '@/lib/productVisibility';
import { displayTitle } from '@/lib/displayTitle';
import Avatar from '@/components/ui/Avatar';
import type { Product } from '@/lib/types';
import { birr, discountPct, cn, productSlug, productIdFromSlug } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import { useToast } from '@/context/ToastContext';
import { Price, QtyStepper } from '@/components/ui/Price';
import { resolveAllMedia } from '@/lib/media';
import { galleryRefs } from '@/lib/productImages';
import { resolveAvatarUrl, loadProfiles, getCachedProfile } from '@/lib/profile';
import InfoTile from '@/components/ui/InfoTile';
import GlassButton from '@/components/ui/GlassButton';
import Segmented from '@/components/ui/Segmented';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import { REVIEWS_ENABLED } from '@/lib/features';
import { isVerifiedUser, SUPPORT_USER_ID } from '@/lib/chat';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { usePageMeta } from '@/hooks/usePageMeta';
import { scrollToTop } from '@/lib/scroll';

type Tab = 'overview' | 'specs' | 'reviews';

/** The network an SMM order is delivered on, taken from the product itself. */
function platformName(name?: string | null, type?: string | null): string | null {
  const s = `${name || ''} ${type || ''}`.toLowerCase();
  const table: [RegExp, string][] = [
    [/tiktok/, 'TikTok'],
    [/instagram|\big\b|reels/, 'Instagram'],
    [/youtube|shorts/, 'YouTube'],
    [/facebook|\bfb\b/, 'Facebook'],
    [/twitter|\bx\b/, 'X'],
    [/telegram|t\.me/, 'Telegram'],
    [/spotify/, 'Spotify'],
    [/soundcloud/, 'SoundCloud'],
    [/discord/, 'Discord'],
    [/twitch/, 'Twitch'],
    [/linkedin/, 'LinkedIn'],
    [/snapchat/, 'Snapchat'],
    [/whatsapp/, 'WhatsApp'],
  ];
  for (const [re, label] of table) if (re.test(s)) return label;
  return null;
}

export default function ProductDetails() {
  const { id: routeParam } = useParams();
  const nav = useNavigate();
  const [productId, setProductId] = useState<string | null>(null);
  const id = productId;
  const { user } = useAuth();
  const { push } = useToast();
  const [product, setProduct] = useState<Product | null>(null);
  const isApproved = !!product && (product as any).approval_status === 'approved' && product.is_active !== false && (product as any).is_banned !== true;
  // Older or imported rows can miss images or carry a non-list value. Read
  // them through one safe list so the page never throws on bad shape.
  const productImages: string[] = Array.isArray(product?.images)
    ? (product!.images as unknown[]).filter((x): x is string => typeof x === 'string' && !!x)
    : [];
  const productThumb = typeof product?.thumbnail === 'string' ? product.thumbnail : '';
  const productOgImage = productThumb.startsWith('http')
    ? productThumb
    : (productImages.find((x) => x.startsWith('http')) || undefined);
  usePageMeta({
    title: product ? `${displayTitle(product.name) || 'Product'} | MelaSeek` : 'Product | MelaSeek',
    description: (product?.description || '').slice(0, 160) || 'Buy digital products on MelaSeek, the global digital marketplace.',
    canonical: `https://melaseek.com/product/${product ? productSlug(product) : routeParam}`,
    robots: isApproved ? 'index, follow' : 'noindex, nofollow',
    ogImage: productOgImage,
    jsonLd: product && isApproved ? {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: displayTitle(product.name) || 'Product',
      description: product.description || undefined,
      image: productOgImage,
      sku: product.sku || undefined,
      brand: product.brand ? { '@type': 'Brand', name: product.brand } : undefined,
      offers: {
        '@type': 'Offer',
        price: Number(product.price) || 0,
        priceCurrency: 'ETB',
        availability: Number(product.stock) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        url: `https://melaseek.com/product/${productSlug(product)}`,
      },
    } : undefined,
  });


  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(1);
  const [qtyText, setQtyText] = useState('1');
  const [qtyWarn, setQtyWarn] = useState<string | null>(null);
  const [fav, setFav] = useState(false);
  const [copied, setCopied] = useState(false);
  const [targetLink, setTargetLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [buyBusy, setBuyBusy] = useState(false);
  const [msgBusy, setMsgBusy] = useState(false);
  const [categoryName, setCategoryName] = useState<string | null>(null);
  const [seller, setSeller] = useState<{ name: string | null; verified: boolean } | null>(null);
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewLoading, setReviewLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('overview');
  const [gallery, setGallery] = useState(0);
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [related, setRelated] = useState<Product[]>([]);
  const tabsRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollToTop();
  }, [routeParam]);

  useEffect(() => {
    (async () => {
      if (!routeParam) return;
      setLoading(true);

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(routeParam);
      const legacyId = isUuid ? routeParam : productIdFromSlug(routeParam);
      const isLegacy = !isUuid && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(legacyId);

      let query = supabase.from('products').select('*');
      if (isUuid || isLegacy) query = query.eq('id', legacyId);
      else query = query.eq('slug', routeParam);

      const { data } = await query.maybeSingle();
      setProduct(data);
      setProductId(data?.id ?? null);

      // 301-style client redirect to the clean slug URL for old formats.
      if (data?.slug && routeParam !== data.slug) {
        nav(`/product/${data.slug}`, { replace: true });
      }

      if (data && user) {
        const { data: f } = await supabase.from('favorites').select('id').eq('user_id', user.id).eq('product_id', data.id).maybeSingle();
        setFav(!!f);
      }
      if (data?.smm_service_id) {
        const start = data.smm_min ? Math.max(1, data.smm_min) : 1;
        setQty(start);
        setQtyText(String(start));
      }

      if (data?.category_id) {
        const { data: cat } = await supabase.from('categories').select('name').eq('id', data.category_id).maybeSingle();
        setCategoryName(cat?.name ?? null);
      } else {
        setCategoryName(null);
      }

      setLoading(false);

      if (!data || !REVIEWS_ENABLED) {
        setReviews([]);
        setReviewLoading(false);
        return;
      }

      setReviewLoading(true);
      const { data: revData } = await supabase
        .from('reviews')
        .select('*')
        .eq('product_id', data.id)
        .order('created_at', { ascending: false });

      if (revData && revData.length > 0) {
        const userIds = [...new Set(revData.map((r) => r.user_id))];
        // One shared profile source, never a per-screen `profiles` select that
        // RLS can silently empty out.
        await loadProfiles(userIds);
        const rows = await Promise.all(revData.map(async (rev) => {
          const profile = getCachedProfile(rev.user_id);
          return {
            ...rev,
            profile: profile
              ? { ...profile, avatar_url: await resolveAvatarUrl(profile.avatar_url) }
              : null
          };
        }));
        setReviews(rows);
      } else {
        setReviews([]);
      }
      setReviewLoading(false);
    })();
  }, [routeParam, user]);

  // "You may also like": same category first, then the newest listings.
  useEffect(() => {
    if (!product?.id) { setRelated([]); return; }
    let alive = true;
    (async () => {
      const { data } = await supabase
        .from('products')
        .select('*')
        .eq('is_active', true)
        .eq('is_listed', true)
        .order('created_at', { ascending: false })
        .limit(80);
      if (!alive) return;
      const list = (publicProducts(data as any) as Product[]).filter((p) => p.id !== product.id);
      const cat = (product as any).category_id;
      const same = cat ? list.filter((p) => (p as any).category_id === cat) : [];
      const rest = list.filter((p) => !same.includes(p));
      setRelated([...same, ...rest].slice(0, 5));
    })();
    return () => { alive = false; };
  }, [product?.id, (product as any)?.category_id]);

  const isSmm = !!product?.smm_service_id;

  // The seller's public name and badge, from the one shared profile cache.
  useEffect(() => {
    const sellerId = product?.seller_id;
    if (!sellerId) { setSeller(null); return; }
    let alive = true;
    loadProfiles([sellerId]).then(() => {
      if (!alive) return;
      const p = getCachedProfile(sellerId);
      if (p) {
        setSeller({
          name: p.full_name || p.username || null,
          verified: !!(p.is_verified || isVerifiedUser(p.username))
        });
      }
    });
    return () => { alive = false; };
  }, [product?.seller_id]);

  // Every stored reference is either an https URL or a bare R2 key. Raw keys in
  // an <img src> 404, which is why the master photo used to never appear. Sign
  // them once. galleryRefs() collapses the 512 thumbnail and the 1024 master of
  // the same picture, so one upload is one slide, not two.
  useEffect(() => {
    let alive = true;
    if (!product) { setGalleryImages([]); return; }
    const refs = galleryRefs(product);
    resolveAllMedia(refs).then((urls) => {
      if (!alive) return;
      setGalleryImages(Array.from(new Set(urls.filter(Boolean) as string[])));
      setGallery(0);
    });
    return () => { alive = false; };
  }, [product]);

  const images = galleryImages;

  // The hero is a native horizontal scroller with scroll-snap: swiping it is
  // the browser's own gesture, so it cannot fight the page's vertical scroll.
  const onGalleryScroll = () => {
    const el = scrollerRef.current;
    if (!el || images.length < 2) return;
    const index = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    setGallery(Math.min(images.length - 1, Math.max(0, index)));
  };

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

  // SMM quantities are typed, not stepped: the limits are checked as you type
  // and again when the field loses focus.
  const rangeText = `${minQty.toLocaleString()} to ${maxQty.toLocaleString()}`;
  const onQtyText = (raw: string) => {
    const clean = raw.replace(/[^0-9]/g, '').slice(0, 9);
    setQtyText(clean);
    if (clean === '') { setQtyWarn(null); return; }
    const v = parseInt(clean, 10);
    if (v >= minQty && v <= maxQty) {
      setQty(v);
      setQtyWarn(null);
    } else {
      setQtyWarn(`Enter a quantity from ${rangeText}`);
    }
  };
  const commitQty = () => {
    const v = parseInt(qtyText, 10);
    const fixed = Number.isFinite(v) ? Math.min(maxQty, Math.max(minQty, v)) : minQty;
    setQty(fixed);
    setQtyText(String(fixed));
    setQtyWarn(null);
  };
  const qtyInRange = (() => {
    const v = parseInt(qtyText, 10);
    return Number.isFinite(v) && v >= minQty && v <= maxQty ? v : null;
  })();

  const messageSeller = async (withOffer = false) => {
    if (!product) return;
    if (!user) {
      push(withOffer ? 'Sign in to make an offer' : 'Sign in to message the seller', 'error');
      nav('/login');
      return;
    }
    // Imported listings carry no seller row. The support account is always
    // there, so every product can open a real chat.
    const sellerId = product.seller_id ?? SUPPORT_USER_ID;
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
    if (res?.conversation_id) nav(`/chat/${res.conversation_id}${withOffer ? '?offer=1' : ''}`);
  };

  // A product that is still waiting for review, rejected, banned or switched
  // off must not be sold, even when someone opens its link.
  const isNotForSale = (p: Product) => {
    const status = (p as any).approval_status as string | null | undefined;
    return (!!status && status !== 'approved') || p.is_active === false || p.is_banned === true;
  };

  const buyNow = () => {
    if (!product || buyBusy) return;
    if (isNotForSale(product)) { push('This product is not for sale yet.', 'error'); return; }
    if (!user) { requireLogin(); return; }
    if (isSmm) {
      const err = validateLink();
      if (err) { setLinkError(err); return; }
      setLinkError(null);
      if (qtyInRange === null) { setQtyWarn(`Enter a quantity from ${rangeText}`); return; }
      setBuyBusy(true);
      nav(`/checkout?product=${product.id}&qty=${qtyInRange}&target=${encodeURIComponent(targetLink.trim())}`);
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
        <div className="px-5 pt-safe lg:px-0 lg:pt-4">
          <div className="mt-4 flex items-center justify-between">
            <Skeleton className="h-10 w-10 rounded-full" />
            <div className="flex gap-2">
              <Skeleton className="h-10 w-10 rounded-full" />
              <Skeleton className="h-10 w-10 rounded-full" />
            </div>
          </div>
          <Skeleton className="mx-auto mt-4 aspect-square w-full max-w-[360px] rounded-[24px]" />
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

  const notForSale = isNotForSale(product);
  const reviewPending = (product as any).approval_status === 'pending';
  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);
  const total = Number(product.price) * qty;
  const avgRating = reviews.length > 0 ? reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length : 0;
  const mutedLine = [product.brand, isSmm ? 'SMM service' : 'Digital product', product.validity_days ? `${product.validity_days} days access` : null]
    .filter(Boolean).join(' · ');
  const sellerName = seller?.name || (isSmm ? 'Service provider' : 'MelaSeek');
  // A listing without its own seller row is sold by the MelaSeek account.
  const sellerVerified = seller ? seller.verified : true;
  const platform = isSmm ? platformName(product.name, product.smm_type) : null;

  const cleanTitle = displayTitle(product.name);
  const offPct = off;
  const highlights = [
    isSmm ? 'Automated delivery starts right after payment' : 'Instant delivery after payment',
    product.validity_days ? `${product.validity_days} days of access` : 'Lifetime access, no monthly fee',
    'Payment protected by MelaSeek escrow',
    product.stock > 0 ? `${product.stock.toLocaleString()} in stock` : 'Currently out of stock'
  ];
  const buyCard = (
    <div className="d-card p-5">
      {notForSale && (
        <div className="mb-3 rounded-[14px] bg-warn/[var(--status-tint)] p-3 ring-1 ring-warn/[var(--status-ring)]">
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-warn">
            <Clock size={13} /> {reviewPending ? 'Waiting for review' : 'Not available'}
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-warn">
            {reviewPending ? 'This product can be bought after an admin approves it.' : 'This product is not for sale right now.'}
          </p>
        </div>
      )}

      {/* Price, old price, discount */}
      <div className="flex flex-wrap items-center gap-2">
        <Price amount={Number(product.price)} compareAt={product.compare_at_price} size="lg" />
        {offPct > 0 && (
          <span className="rounded-full bg-deal px-2.5 py-1 text-[12px] font-semibold text-ondeal">−{offPct}%</span>
        )}
      </div>
      {product.compare_at_price && Number(product.compare_at_price) > Number(product.price) && offPct > 0 && (
        <p className="mt-1 text-[13px] text-muted">You save {birr(Number(product.compare_at_price) - Number(product.price))}</p>
      )}

      {/* Quantity */}
      <div className="mt-4 border-t border-edge pt-4">
        {isSmm ? (
          <div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="smm-qty-d" className="text-[14px] font-medium text-fg">Quantity</label>
              <input
                id="smm-qty-d"
                type="number"
                inputMode="numeric"
                min={minQty}
                max={maxQty}
                value={qtyText}
                onChange={(e) => onQtyText(e.target.value)}
                onBlur={commitQty}
                aria-describedby="smm-qty-d-hint"
                className="tnum h-11 w-32 rounded-xl border border-edge bg-surface2 px-3 text-center text-[16px] font-semibold text-fg outline-none transition [appearance:textfield] focus:border-accent focus:ring-4 focus:ring-accent/15 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
            </div>
            <p id="smm-qty-d-hint" className="mt-1 text-[12px] text-muted">
              Min {minQty.toLocaleString()} · Max {maxQty.toLocaleString()}
            </p>
            {qtyWarn && <p className="mt-1 text-[12px] font-medium text-danger">{qtyWarn}</p>}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[14px] font-medium text-fg">Quantity</span>
            <QtyStepper value={qty} onChange={setQty} min={minQty} max={maxQty} />
          </div>
        )}

        {isSmm && (
          <div className="mt-3 rounded-[14px] border border-edge bg-surface2/50 p-3">
            <label htmlFor="smm-target-d" className="flex items-center gap-1.5 text-[13px] font-semibold text-fg">
              <Link2 size={14} className="text-accent" /> Target link
              <span className="text-[11px] font-medium text-danger">required</span>
            </label>
            <input
              id="smm-target-d"
              type="text"
              inputMode="url"
              value={targetLink}
              onChange={(e) => { setTargetLink(e.target.value); setLinkError(null); }}
              placeholder={platform ? `Paste your ${platform} link` : 'Paste your link here'}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!linkError}
              className={cn(
                'mt-2 h-11 w-full rounded-xl border bg-surface px-3 text-[14px] text-fg outline-none transition placeholder:text-faint focus:ring-4',
                linkError ? 'border-danger/70 focus:border-danger focus:ring-danger/15' : 'border-edge focus:border-accent focus:ring-accent/20'
              )}
            />
            {linkError && <p className="mt-1 text-[12px] font-medium text-danger">{linkError}</p>}
          </div>
        )}
      </div>

      {/* Total */}
      <div className="mt-4 flex items-baseline justify-between border-t border-edge pt-4">
        <span className="text-[14px] text-muted">Total</span>
        <span className="tnum text-[24px] font-bold tracking-tight text-fg">{birr(total)}</span>
      </div>

      <button
        onClick={buyNow}
        disabled={notForSale || product.stock <= 0 || buyBusy}
        className="d-btn d-btn-primary mt-4 h-12 w-full text-[16px] disabled:opacity-40"
      >
        {buyBusy ? <Loader2 size={17} className="animate-spin" /> : <Zap size={17} />}
        {notForSale ? 'Not for sale yet' : product.stock > 0 ? 'Buy now' : 'Out of stock'}
      </button>

      {!(user && product.seller_id === user.id) && (
        <button
          type="button"
          onClick={() => messageSeller(true)}
          disabled={msgBusy}
          className="d-btn d-btn-ghost mt-2.5 h-11 w-full text-[14px] text-accent disabled:opacity-40"
        >
          {msgBusy ? <Loader2 size={15} className="animate-spin" /> : <Tag size={15} />}
          Make an offer
        </button>
      )}

      {/* Save and share */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={toggleFav}
          aria-pressed={fav}
          className="d-btn d-btn-outline h-11 text-[14px]"
        >
          <Heart size={16} className={fav ? 'fill-danger-solid text-danger-solid' : ''} />
          {fav ? 'Saved' : 'Save'}
        </button>
        <button type="button" onClick={share} className="d-btn d-btn-outline h-11 text-[14px]">
          <Share2 size={16} /> Share
        </button>
      </div>
    </div>
  );

  return (
    <>
    {/* ================= DESKTOP VIEW (>=1024px) ================= */}
    <div className="hidden desk:block">
      <Header desktopOnly />
      <div className="d-page px-6 pb-20 pt-6">
        {/* Breadcrumb instead of a floating back arrow */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] text-muted">
          <Link to="/" className="transition-colors hover:text-fg">Home</Link>
          <ChevronRight size={13} className="shrink-0 text-faint" />
          <Link to="/categories" className="max-w-[160px] truncate transition-colors hover:text-fg">
            {categoryName || 'Browse'}
          </Link>
          <ChevronRight size={13} className="shrink-0 text-faint" />
          <span className="max-w-[380px] truncate font-medium text-fg">{cleanTitle}</span>
        </nav>

        {/* Three columns: image | details | sticky buy card */}
        <div className="mt-5 grid grid-cols-[minmax(280px,440px)_minmax(0,1fr)_288px] items-start gap-6 wide:grid-cols-[440px_minmax(0,1fr)_320px] wide:gap-8">
          {/* Image, 440x440, never taller than the screen */}
          <div className="min-w-0">
            <div className="relative aspect-square w-full max-w-[min(440px,calc(100dvh-150px))] overflow-hidden rounded-[24px] border border-edge bg-surface2">
              {images.length > 0 ? (
                <div
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    if (images.length < 2) return;
                    setGallery(Math.min(images.length - 1, Math.max(0, Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))));
                  }}
                  className="flex h-full w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar"
                >
                  {images.map((src, i) => (
                    <div key={src} className="h-full w-full shrink-0 snap-center snap-always">
                      <img
                        src={src}
                        alt={i === 0 ? cleanTitle : `${cleanTitle} — photo ${i + 1}`}
                        loading={i === 0 ? 'eager' : 'lazy'}
                        decoding="async"
                        draggable={false}
                        className="h-full w-full object-cover object-center"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid h-full w-full place-items-center text-faint">
                  <ImageOff size={34} strokeWidth={1.4} aria-hidden />
                </div>
              )}
            </div>
            {images.length > 1 && (
              <div className="mt-3 flex items-center gap-1.5" aria-label={`Image ${gallery + 1} of ${images.length}`}>
                {images.map((src, i) => (
                  <span key={src} className={cn('h-1.5 rounded-full transition-all', i === gallery ? 'w-4 bg-accent' : 'w-1.5 bg-surface3')} />
                ))}
              </div>
            )}
          </div>

          {/* Title, seller, rating (only when real), short highlights */}
          <div className="min-w-0 py-1">
            <p className="flex items-center gap-1.5 text-[14px] text-muted">
              <span className="truncate font-medium text-fg">{sellerName}</span>
              {sellerVerified && <VerifiedBadge size={15} />}
              <span aria-hidden>·</span>
              <span>{isSmm ? 'Service seller' : 'Verified seller'}</span>
            </p>

            <h1 className="mt-2 break-words text-[30px] font-bold leading-[1.15] tracking-[-0.03em] text-fg">
              {cleanTitle}
            </h1>

            {REVIEWS_ENABLED && reviews.length > 0 ? (
              <div className="mt-3 flex items-center gap-1.5">
                <Star size={15} className="fill-warn text-warn" />
                <span className="tnum text-[14px] font-semibold text-fg">{avgRating.toFixed(1)}</span>
                <span className="text-[13px] text-muted">({reviews.length} {reviews.length === 1 ? 'review' : 'reviews'})</span>
              </div>
            ) : null}

            {categoryName && (
              <p className="mt-2 text-[14px] text-muted">
                Category:{' '}
                <Link to="/categories" className="font-medium text-accent hover:opacity-80">{categoryName}</Link>
              </p>
            )}

            <ul className="mt-5 space-y-2.5">
              {highlights.map((h) => (
                <li key={h} className="flex items-start gap-2.5 text-[15px] leading-snug text-fg">
                  <span className="mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                    <Check size={12} strokeWidth={2.6} />
                  </span>
                  {h}
                </li>
              ))}
            </ul>

            {!(user && product.seller_id === user.id) && (
              <button
                type="button"
                onClick={() => messageSeller(false)}
                disabled={msgBusy}
                className="d-btn d-btn-ghost mt-6 h-11 text-[14px] disabled:opacity-40"
              >
                {msgBusy ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />}
                Message seller
              </button>
            )}
          </div>

          {/* Sticky buy card, 320px */}
          <aside className="sticky top-[96px] w-full">
            {buyCard}
            {/* Delivery, Method, Support: three icon rows */}
            <div className="d-card mt-4 overflow-hidden">
              {[
                { icon: Truck, label: 'Delivery', value: isSmm ? 'Instantly' : 'Instant' },
                { icon: ShieldCheck, label: 'Method', value: 'In-app' },
                { icon: LifeBuoy, label: 'Support', value: '24 hours' }
              ].map((row, i) => (
                <div key={row.label} className={cn('flex items-center gap-3 px-5 py-3.5', i < 2 && 'border-b border-edge')}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                    <row.icon size={17} strokeWidth={2} />
                  </span>
                  <span className="text-[14px] text-muted">{row.label}</span>
                  <span className="ml-auto text-[14px] font-semibold text-fg">{row.value}</span>
                </div>
              ))}
            </div>
          </aside>
        </div>

        {/* Overview and Specs tabs, 760px wide */}
        <section className="mt-10 w-full max-w-[760px]" aria-label="Product details">
          <div className="inline-flex items-center gap-1 rounded-full bg-surface2 p-1" role="tablist">
            {([
              { key: 'overview', label: 'Overview' },
              { key: 'specs', label: 'Specs' }
            ] as const).map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key as Tab)}
                className={cn(
                  'h-10 rounded-full px-6 text-[15px] font-semibold transition-colors',
                  tab === t.key ? 'bg-surface text-fg shadow-[0_1px_3px_rgba(0,0,0,0.1)]' : 'text-muted hover:text-fg'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <div className="d-card mt-4 p-6">
              <h2 className="text-[17px] font-semibold tracking-tight text-fg">About this product</h2>
              <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-muted">
                {product.description || 'No description provided.'}
              </p>
            </div>
          )}

          {tab === 'specs' && (
            <div className="d-card mt-4 p-6">
              <dl className="divide-y divide-edge">
                {product.sku && (
                  <div className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                    <dt className="w-[140px] shrink-0 text-[14px] text-muted">SKU</dt>
                    <dd className="flex min-w-0 items-center gap-1.5 text-[14px] font-medium text-fg">
                      <span className="truncate">{product.sku}</span>
                      <button onClick={copySku} aria-label="Copy SKU" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface2">
                        {copied ? <Check size={12} className="text-accent" /> : <Copy size={12} className="text-muted" />}
                      </button>
                    </dd>
                  </div>
                )}
                {[
                  { label: 'Type', value: isSmm ? product.smm_type || 'SMM service' : 'Digital product' },
                  ...(product.brand ? [{ label: 'Brand', value: product.brand }] : []),
                  ...(product.validity_days ? [{ label: 'Validity', value: `${product.validity_days} days` }] : []),
                  { label: 'Delivery', value: isSmm ? 'Automatic' : 'Instant' },
                  { label: 'Stock', value: product.stock > 0 ? `${product.stock.toLocaleString()} available` : 'Sold out' }
                ].map((row) => (
                  <div key={row.label} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                    <dt className="w-[140px] shrink-0 text-[14px] text-muted">{row.label}</dt>
                    <dd className="min-w-0 break-words text-[14px] font-medium text-fg">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </section>

        {/* You may also like: 5 cards */}
        {related.length > 0 && (
          <section className="mt-12" aria-label="You may also like">
            <h2 className="d-h2">You may also like</h2>
            <div className="mt-5 grid grid-cols-5 gap-4">
              {related.map((p) => (
                <ProductCardDesktop key={p.id} product={p} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>

    {/* ================= MOBILE + TABLET VIEW (unchanged) ================= */}
    <div className="min-h-screen bg-canvas pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-16 desk:hidden">
      <div className="lg:pt-2">

        {/* ---------------- Top bar ---------------- */}
        <div
          className="flex items-center justify-between px-5 lg:px-0"
          style={{ paddingTop: 'calc(env(safe-area-inset-top) + 10px)' }}
        >
          <button
            onClick={() => nav(-1)}
            aria-label="Back"
            className="press grid h-10 w-10 place-items-center rounded-full border border-hairline/[0.1] bg-surface text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/70"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={toggleFav}
              aria-label={fav ? 'Remove from favourites' : 'Save to favourites'}
              className="press grid h-10 w-10 place-items-center rounded-full border border-hairline/[0.1] bg-surface text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/70"
            >
              <Heart size={19} className={fav ? 'fill-danger-solid text-danger-solid' : 'text-fg'} />
            </button>
            <button
              onClick={share}
              aria-label="Share"
              className="press grid h-10 w-10 place-items-center rounded-full border border-hairline/[0.1] bg-surface text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/70"
            >
              <Share2 size={18} />
            </button>
          </div>
        </div>

        <div className="lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-start lg:gap-10 xl:gap-14">
        <div className="lg:sticky lg:top-6">
        {/* ---------------- Square product image ---------------- */}
        <div className="mt-4 flex justify-center px-5 lg:mt-0 lg:px-0">
          <div
            className="relative w-[calc(100vw-40px)] max-w-[360px] overflow-hidden rounded-[24px] border border-hairline/[0.1] bg-surface2 lg:w-full lg:max-w-[640px]"
            style={{ aspectRatio: '1 / 1' }}
          >
            {images.length > 0 ? (
              <div
                ref={scrollerRef}
                onScroll={onGalleryScroll}
                className="flex h-full w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar"
              >
                {images.map((src, i) => (
                  <div key={src} className="h-full w-full shrink-0 snap-center snap-always">
                    <img
                      src={src}
                      alt={i === 0 ? product.name : `${product.name} — photo ${i + 1}`}
                      loading={i === 0 ? 'eager' : 'lazy'}
                      decoding="async"
                      draggable={false}
                      className="h-full w-full object-cover object-center"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid h-full w-full place-items-center text-faint">
                <ImageOff size={30} strokeWidth={1.5} aria-hidden />
              </div>
            )}
          </div>
        </div>

        {images.length > 1 && (
          <div className="mt-3 flex justify-center gap-1.5" aria-label={`Image ${gallery + 1} of ${images.length}`}>
            {images.map((src, i) => (
              <span
                key={src}
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  i === gallery ? 'w-4 bg-accent' : 'w-1.5 bg-surface3'
                )}
              />
            ))}
          </div>
        )}
        </div>

        <div className="mt-4 px-5 lg:mt-0 lg:px-0">
          <div className="flex items-center justify-between gap-3">
            <p className="flex min-w-0 items-center gap-1 text-[12.5px] text-muted">
              <span className="truncate">{sellerName}</span>
              {sellerVerified && <VerifiedBadge size={13} />}
            </p>
            {REVIEWS_ENABLED && (reviews.length > 0 ? (
              <div className="flex shrink-0 items-center gap-1">
                <Star size={12} className="fill-warn text-warn" />
                <span className="tnum text-[12.5px] font-semibold text-fg">{avgRating.toFixed(1)}</span>
                <span className="tnum text-[11.5px] text-faint">({reviews.length})</span>
              </div>
            ) : (
              <span className="text-[11.5px] text-faint">No reviews yet</span>
            ))}
          </div>

          <h1 className="mt-1 line-clamp-2 break-words text-[22px] font-semibold leading-[1.2] tracking-tight text-fg">
            {displayTitle(product.name)}
          </h1>
          <p className="mt-1 truncate text-[12px] text-muted">
            {[categoryName, mutedLine].filter(Boolean).join(' · ')}
          </p>

          {/* Price + quantity */}
          {notForSale && (
            <div className="mt-3 rounded-[16px] bg-warn/[var(--status-tint)] p-3 ring-1 ring-warn/[var(--status-ring)]">
              <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-warn">
                <Clock size={13} /> {reviewPending ? 'Waiting for review' : 'Not available'}
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-warn">
                {reviewPending
                  ? 'This product is not for sale yet. It can be bought after an admin approves it.'
                  : 'This product is not for sale right now.'}
              </p>
            </div>
          )}

          <div className="mt-2.5 rounded-[20px] border border-edge bg-surface p-3.5">
            {/* The discount pill lives in the price card now — nothing overlaps
                the photo edge. */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Price amount={Number(product.price)} compareAt={product.compare_at_price} size="lg" />
              {off > 0 && (
                <span className="rounded-full bg-deal px-2 py-0.5 text-[11px] font-semibold text-ondeal">
                  −{off}%
                </span>
              )}
            </div>
            <p className="mt-1 text-[11.5px] text-muted">
              {product.stock > 0 ? (
                <><span className="font-medium text-ok">In stock</span>{off > 0 && <> · save {off}%</>}</>
              ) : 'Out of stock'}
            </p>

            {isSmm ? (
              <div className="mt-2.5">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="smm-qty" className="text-[12.5px] font-semibold text-fg">Quantity</label>
                  <input
                    id="smm-qty"
                    type="number"
                    inputMode="numeric"
                    min={minQty}
                    max={maxQty}
                    value={qtyText}
                    onChange={(e) => onQtyText(e.target.value)}
                    onBlur={commitQty}
                    aria-describedby="smm-qty-hint"
                    className="tnum h-11 w-32 rounded-2xl border border-hairline/[0.18] bg-surface2 px-3 text-center text-[16px] font-semibold text-fg outline-none transition [appearance:textfield] focus:border-accent focus:ring-4 focus:ring-accent/15 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </div>
                <p id="smm-qty-hint" className="mt-1 text-[11px] text-faint">
                  Type the exact amount · Min {minQty.toLocaleString()} · Max {maxQty.toLocaleString()}
                </p>
                {qtyWarn && <p className="mt-1 text-[11.5px] font-medium text-danger">{qtyWarn}</p>}
              </div>
            ) : (
              <div className="mt-2.5 flex items-center justify-between gap-3">
                <span className="text-[12.5px] font-medium text-muted">Quantity</span>
                <QtyStepper value={qty} onChange={setQty} min={minQty} max={maxQty} />
              </div>
            )}

            {isSmm && (
              <div className="mt-4 rounded-2xl border border-hairline/[0.14] bg-surface p-3.5">
                <label htmlFor="smm-target" className="flex items-center gap-1.5 text-[13px] font-semibold text-fg">
                  <Link2 size={14} className="text-accent" /> Target link
                  <span className="text-[11px] font-medium text-danger">required</span>
                </label>
                <input
                  id="smm-target"
                  type="text"
                  inputMode="url"
                  value={targetLink}
                  onChange={(e) => { setTargetLink(e.target.value); setLinkError(null); }}
                  placeholder={platform ? `Paste your ${platform} link here` : 'Paste your link here'}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={!!linkError}
                  className={cn(
                    'mt-2 h-12 w-full rounded-xl border-2 bg-surface2 px-4 text-[14px] font-medium text-fg outline-none transition placeholder:font-normal placeholder:text-faint focus:ring-4',
                    linkError
                      ? 'border-danger/70 focus:border-danger focus:ring-danger/15'
                      : 'border-hairline/[0.28] focus:border-accent focus:ring-accent/20'
                  )}
                />
                <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                  {platform ? `The ${platform} post, profile or channel that receives this order.` : 'The post, profile or channel that receives this order.'}
                </p>
                {linkError && <p className="mt-1 text-[11.5px] font-medium text-danger">{linkError}</p>}
              </div>
            )}

            <div className="mt-3 flex items-baseline justify-between border-t border-hairline/10 pt-3">
              <span className="text-[12.5px] text-muted">Total</span>
              <span className="tnum text-[17px] font-semibold text-fg">{birr(total)}</span>
            </div>

            <button
              onClick={buyNow}
              disabled={notForSale || product.stock <= 0 || buyBusy}
              className="press mt-3 hidden h-12 w-full items-center justify-center gap-2 rounded-full bg-solid text-[15px] font-semibold text-onbrand disabled:opacity-40 lg:inline-flex"
            >
              {buyBusy ? <Loader2 size={16} className="animate-spin" /> : <Zap size={16} />}
              {notForSale ? 'Not for sale yet' : 'Buy now'}
            </button>

            {!(user && product.seller_id === user.id) && (
              <button
                type="button"
                onClick={() => messageSeller(true)}
                disabled={msgBusy}
                className="press mt-2 flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-accent/10 text-[13px] font-semibold text-accent disabled:opacity-40"
              >
                {msgBusy ? <Loader2 size={14} className="animate-spin" /> : <Tag size={14} />}
                Make an offer
              </button>
            )}
          </div>

          {/* Info tiles — text only, plain bordered tiles. */}
          <div className="mt-2.5 flex gap-2">
            <InfoTile label="Delivery" value={isSmm ? 'Instantly' : 'Instant'} />
            <InfoTile label="Method" value="In-app" />
            <InfoTile label="Support" value="24 hours" />
          </div>

          {/* Segmented detail tabs */}
          <div className="sticky top-0 z-20 -mx-5 mt-5 bg-canvas/85 px-5 py-2 backdrop-blur-md lg:static lg:mx-0 lg:mt-6 lg:bg-transparent lg:px-0 lg:py-0 lg:backdrop-blur-none">
            <div ref={tabsRef}>
              <Segmented
                items={[
                  { key: 'overview', label: 'Overview' },
                  { key: 'specs', label: 'Specs' },
                  ...(REVIEWS_ENABLED ? [{ key: 'reviews', label: 'Reviews', count: reviews.length || undefined }] : [])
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

          {REVIEWS_ENABLED && tab === 'reviews' && (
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
              onClick={() => messageSeller(false)}
              disabled={msgBusy}
              className="press mt-2.5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-surface2 text-[14px] font-semibold text-fg disabled:opacity-40"
            >
              {msgBusy ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />}
              Message seller
            </button>
          )}
        </div>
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
              disabled={notForSale || product.stock <= 0 || buyBusy}
              className="press flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-solid px-4 text-[15px] font-semibold text-onbrand disabled:opacity-40"
            >
              {buyBusy ? <Loader2 size={17} className="animate-spin" /> : null}
              {notForSale ? 'Not for sale yet' : product.stock > 0 ? <>Buy now · {birr(total)}</> : 'Out of stock'}
            </button>
          </div>
        </div>
      </div>
    </div>
    </>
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
