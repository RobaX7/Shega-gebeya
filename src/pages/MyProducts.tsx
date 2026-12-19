import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, Loader2, Download, Star, ChevronRight, WifiOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr, cn } from '@/lib/utils';
import { fileKeyFrom, normalizeFileKey, isHttpUrl } from '@/lib/media';
import { downloadProductFile } from '@/lib/download';
import { openSupportChat } from '@/lib/support';
import { categoryIcon } from '@/lib/categoryIcons';
import { REVIEWS_ENABLED } from '@/lib/features';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonRow } from '@/components/ui/Skeleton';
import { readCache, writeCache } from '@/lib/cache';

/**
 * Library: every purchase is one white card with a hairline border, a 56px
 * thumbnail, a one-line title, a single grey detail line and — when it
 * matters — one small text pill for status. Actions are one green pill plus
 * plain green text links. No coloured status boxes.
 */
export default function MyProducts() {
  const { user } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();

  const [rows, setRows] = useState<any[]>([]);
  const [productsData, setProductsData] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  // Set when the read fails with no data on the device (usually no internet).
  const [netError, setNetError] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  // Thumbnails that 404 (or were never uploaded) fall back to a neutral tile.
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  const [detailsModal, setDetailsModal] = useState<any | null>(null);
  const [unlockedId, setUnlockedId] = useState<string | null>(null);
  const [pinPrompt, setPinPrompt] = useState<any | null>(null);
  const [pin, setPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  const [reviewItem, setReviewItem] = useState<any>(null);
  const [rating, setRating] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [isRating, setIsRating] = useState(false);
  const [supportBusy, setSupportBusy] = useState(false);

  const cacheKey = user ? `my_products_${user.id}` : '';

  const load = useCallback(async (silent = false) => {
    if (!user) return;
    if (!silent && !readCache(cacheKey)) setLoading(true);

    const { data, error } = await supabase.from('my_products').select('*').order('order_created_at', { ascending: false });

    if (error) {
      setNetError(true);
      if (!silent) setLoading(false);
      return;
    }
    setNetError(false);

    if (!error && data) {
      // 1. Fix broken R2 thumbnails
      const enrichedRows = await Promise.all(data.map(async (r: any) => {
        let thumbUrl = normalizeFileKey(r.product_thumbnail);
        if (thumbUrl && !isHttpUrl(thumbUrl)) {
          const { data: r2Data } = await supabase.functions.invoke('r2-download', { body: { fileKey: thumbUrl } });
          if (r2Data?.downloadUrl) thumbUrl = r2Data.downloadUrl;
        }
        return { ...r, product_thumbnail: thumbUrl };
      }));
      setRows(enrichedRows);

      const pIds = data.map((r: any) => r.product_id).filter(Boolean);
      let pMap: Record<string, any> = {};
      if (pIds.length > 0) {
        const { data: pData } = await supabase.from('products').select('id, file_url, disable_sharing, approval_status, archived_at').in('id', pIds);
        if (pData) {
          pData.forEach(p => pMap[p.id] = p);
          setProductsData(pMap);
        }
      }
      writeCache(cacheKey, { rows: enrichedRows, products: pMap });
    }
    if (!silent) setLoading(false);
  }, [user, cacheKey]);

  // The last library stays on the device, so the screen opens offline too.
  useEffect(() => {
    if (!user) return;
    const cached = readCache<{ rows: any[]; products: Record<string, any> }>(`my_products_${user.id}`);
    if (!cached) return;
    setRows(cached.rows ?? []);
    setProductsData(cached.products ?? {});
    setLoading(false);
  }, [user]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!user) return;
    const channel = supabase.channel('my-products-live')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'order_items' }, () => load(true))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `user_id=eq.${user.id}` }, () => load(true))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, load]);

  const handleDownload = async (productId: string, fileUrl: string, disableSharing: boolean, productName: string) => {
    const isPdf = (fileKeyFrom(fileUrl) ?? '').toLowerCase().endsWith('.pdf');
    if (disableSharing && isPdf) {
      nav(`/read/${productId}`);
      return;
    }
    setDownloading(productId);
    try {
      await downloadProductFile(fileUrl, productName);
    } catch {
      push('Failed to get file.', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const submitReview = async () => {
    if (rating === 0) return push('Please select a star rating', 'error');
    setIsRating(true);
    const { error } = await supabase.from('reviews').insert({ product_id: reviewItem.product_id, user_id: user?.id, rating, comment: reviewComment });
    if (error) {
      if (error.code === '23505') push('You already reviewed this product!', 'error');
      else push(error.message, 'error');
    } else {
      push('Thank you for your review!', 'success');
      setReviewItem(null); setRating(0); setReviewComment('');
    }
    setIsRating(false);
  };

  const handleSeeDetails = (r: any) => {
    if (unlockedId === r.id) { setDetailsModal(r); return; }
    setPinPrompt(r); setPin('');
  };

  const verifyPin = async () => {
    if (!pin) return;
    setPinBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: user?.email || '', password: pin });
    setPinBusy(false);
    if (error) return push('Incorrect password', 'error');
    setUnlockedId(pinPrompt.id); setDetailsModal(pinPrompt); setPinPrompt(null); setPin(''); push('Unlocked', 'success');
  };

  const support = async (r: any) => {
    setSupportBusy(true);
    try {
      await openSupportChat(nav, { orderId: r.order_id, product: r.product_name });
    } catch (err) {
      push((err as Error).message || 'Could not open the support chat', 'error');
    } finally {
      setSupportBusy(false);
    }
  };

  return (
    <>
      <div className="nav-space relative lg:mx-auto lg:max-w-3xl">
        <div className="page-glow" aria-hidden />
        <div className="relative px-5">
          <h1 className="pt-4 text-[30px] font-semibold leading-tight tracking-tight text-fg">Library</h1>
          <p className="mt-1 text-[13px] text-muted">Everything you own, ready to download.</p>

          {loading ? (
            <div className="mt-5 space-y-2.5 pb-4">
              {[0, 1, 2, 3].map((i) => <SkeletonRow key={i} />)}
            </div>
          ) : netError && rows.length === 0 ? (
            <EmptyState
              icon={<WifiOff size={24} />}
              title="You are not connected to the internet"
              body="Connect to the internet to load your library. Your last items stay on this device."
              action={
                <button
                  onClick={() => load()}
                  className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand"
                >
                  Try again
                </button>
              }
            />
          ) : rows.length === 0 ? (
            <div className="mt-16 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent/10"><Package size={24} className="text-accent" /></div>
              <p className="mt-4 font-semibold">Nothing here yet</p>
              <p className="mt-1 text-xs text-muted">Purchases appear here after payment is confirmed.</p>
            </div>
          ) : (
            <div className="mt-5 space-y-2.5 pb-4">
              {rows.map((r) => {
                const product = productsData[r.product_id];
                const hasFile = !!product?.file_url;
                const isFailed = r.item_status === 'refunded';
                const isArchived = product?.approval_status === 'archived';

                const isTvr = !!r.toolverio_order_code;
                const isNexus = !!r.nexus_order_id;

                // Only show processing if it's NOT a digital file
                let isPending = false;
                if (!hasFile) {
                  if (isTvr) isPending = !r.toolverio_order_code;
                  else if (isNexus) isPending = r.nexus_status === 'pending';
                  else isPending = r.item_status === 'pending';
                }

                const nexusCdKeys = r.nexus_delivery_data?.cdKeys;
                const hasNexusKeys = isNexus && Array.isArray(nexusCdKeys) && nexusCdKeys.length > 0;
                const tvrReady = isTvr && !!r.toolverio_items;
                const nexusDone = isNexus && r.nexus_status === 'completed';

                let daysLeft = 30;
                if (isArchived && product.archived_at) {
                  const archivedDate = new Date(product.archived_at);
                  const diffTime = Math.abs(new Date().getTime() - archivedDate.getTime());
                  daysLeft = Math.max(0, 30 - Math.floor(diffTime / (1000 * 60 * 60 * 24)));
                }

                const ThumbIcon = categoryIcon(r.product_name || '');
                const showThumb = !!r.product_thumbnail && !brokenThumbs[r.id];

                // One small text pill. Colour carries the status, nothing else.
                const status = isArchived && !isFailed
                  ? { label: 'Seller removed file', cls: 'text-warn' }
                  : isFailed
                    ? { label: 'Refunded', cls: 'text-muted' }
                    : hasFile || hasNexusKeys || tvrReady || nexusDone
                      ? { label: 'Ready', cls: 'text-accent' }
                      : isPending
                        ? { label: 'Processing', cls: 'text-muted', spin: true }
                        : { label: 'Awaiting delivery', cls: 'text-muted' };

                const primary = hasFile
                  ? { label: 'Get file', onClick: () => handleDownload(r.product_id, product.file_url, product.disable_sharing, r.product_name), busy: downloading === r.product_id }
                  : (hasNexusKeys || tvrReady)
                    ? { label: 'See details', onClick: () => handleSeeDetails(r), busy: false }
                    : null;

                return (
                  <div key={r.id} className="rounded-[20px] border border-edge bg-surface p-3.5">
                    <div className="flex items-start gap-3">
                      <div className="img-bed grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[14px]">
                        {showThumb ? (
                          <img
                            src={r.product_thumbnail}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover"
                            onError={() => setBrokenThumbs((b) => ({ ...b, [r.id]: true }))}
                          />
                        ) : (
                          <ThumbIcon size={20} strokeWidth={1.7} className="text-accent" aria-hidden />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className={cn('truncate text-[14px] font-medium', isFailed ? 'text-muted line-through' : 'text-fg')}>
                          {r.product_name}
                        </p>
                        <p className="mt-0.5 truncate text-[11.5px] text-muted">
                          {new Date(r.paid_at || r.order_created_at).toLocaleDateString()} · Paid: {birr(Number(r.amount_paid) * r.quantity)}
                        </p>
                        <span className={cn(
                          'mt-1.5 inline-flex items-center gap-1 rounded-full bg-surface2 px-2 py-0.5 text-[10.5px] font-semibold',
                          status.cls
                        )}>
                          {'spin' in status && status.spin && <Loader2 size={10} className="animate-spin" />}
                          {status.label}
                        </span>
                        {isArchived && !isFailed && (
                          <p className="mt-1 text-[11px] text-muted">
                            Download it within {daysLeft} {daysLeft === 1 ? 'day' : 'days'}; it is permanently deleted after that.
                          </p>
                        )}
                        {isFailed && (
                          <p className="mt-1 text-[11px] text-muted">Your money was refunded.</p>
                        )}
                      </div>

                      {primary && (
                        <button
                          onClick={primary.onClick}
                          disabled={primary.busy}
                          className="press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-solid px-3 text-[11.5px] font-semibold text-onbrand disabled:opacity-60"
                        >
                          {primary.busy ? <Loader2 size={12} className="animate-spin" /> : hasFile ? <Download size={12} /> : null}
                          {primary.label}
                        </button>
                      )}
                    </div>

                    <div className="mt-2.5 flex items-center gap-4">
                      <button onClick={() => nav(`/orders/${r.order_id}`)} className="press text-[12px] font-semibold text-accent">
                        Order
                      </button>
                      {REVIEWS_ENABLED && (
                        <button onClick={() => setReviewItem(r)} className="press text-[12px] font-semibold text-accent">
                          Rate
                        </button>
                      )}
                      <button
                        onClick={() => support(r)}
                        disabled={supportBusy}
                        className="press flex items-center gap-1 text-[12px] font-semibold text-accent disabled:opacity-60"
                      >
                        {supportBusy ? 'Opening…' : 'Support'}
                        {supportBusy && <Loader2 size={11} className="animate-spin" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Rating Modal */}
      {REVIEWS_ENABLED && reviewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/55 backdrop-blur-sm">
          <div className="bg-surface rounded-[24px] p-6 w-full max-w-sm shadow-2xl text-center">
            <h3 className="text-lg font-semibold text-fg mb-1">Rate this product</h3>
            <p className="text-xs text-muted mb-5">How was <strong>{reviewItem.product_name}</strong>?</p>
            <div className="flex justify-center gap-2 mb-6">
              {[1, 2, 3, 4, 5].map((star) => (
                <button key={star} onClick={() => setRating(star)} className="p-1 transition-transform hover:scale-110">
                  <Star size={32} className={rating >= star ? "fill-warn text-warn" : "text-faint"} />
                </button>
              ))}
            </div>
            <textarea value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} rows={3} className="w-full border border-hairline/10 p-3 rounded-[14px] text-sm mb-4 outline-none focus:border-warn/60 bg-surface2" placeholder="Leave a comment (optional)..." />
            <div className="flex gap-2">
              <button onClick={() => { setReviewItem(null); setRating(0); setReviewComment(''); }} className="flex-1 py-3 rounded-full bg-surface2 font-semibold text-sm text-fg">Cancel</button>
              <button onClick={submitReview} disabled={isRating} className="flex-1 py-3 rounded-full bg-solid text-onbrand font-semibold text-sm flex items-center justify-center gap-2">
                {isRating ? <Loader2 className="animate-spin" size={16} /> : 'Submit review'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pinPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-scrim/55 backdrop-blur-sm" onClick={() => setPinPrompt(null)} />
          <div className="relative w-full max-w-sm bg-surface rounded-[24px] shadow-2xl p-6 text-center">
            <h3 className="text-lg font-semibold">Secure view</h3>
            <p className="text-xs text-muted mt-1 mb-4">Enter your account password to reveal credentials.</p>
            <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="Account password" className="inp text-center" autoFocus />
            <div className="mt-4 flex gap-2">
              <button onClick={() => setPinPrompt(null)} className="flex-1 h-11 rounded-full bg-surface2 font-semibold">Cancel</button>
              <button disabled={pinBusy || !pin} onClick={verifyPin} className="flex-1 h-11 rounded-full bg-solid text-onbrand font-semibold disabled:opacity-50">{pinBusy ? 'Checking…' : 'Unlock'}</button>
            </div>
          </div>
        </div>
      )}

      {detailsModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
          <div className="absolute inset-0 bg-scrim/55 backdrop-blur-sm" onClick={() => setDetailsModal(null)} />
          <div className="relative w-full max-w-sm rounded-[24px] bg-surface p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{detailsModal.product_name}</h3>
              <button onClick={() => setDetailsModal(null)} aria-label="Close" className="press shrink-0 text-[12px] font-semibold text-accent">Done</button>
            </div>
            <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-[14px] bg-surface2 p-3 text-[12px] leading-relaxed text-fg">
              {detailsModal.toolverio_items
                ? JSON.stringify(detailsModal.toolverio_items, null, 2)
                : JSON.stringify(detailsModal.nexus_delivery_data, null, 2)}
            </pre>
            <button onClick={() => nav(`/orders/${detailsModal.order_id}`)} className="press mt-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-accent">
              Open order <ChevronRight size={13} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
