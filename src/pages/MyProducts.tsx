import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, Calendar, Shield, LifeBuoy, ChevronRight, Loader2, Eye, X, Gamepad2, XCircle, Download, Star, AlertTriangle, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import Header from '@/components/Header';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';
import { categoryIcon, categoryTint } from '@/lib/categoryIcons';

export default function MyProducts() {
  const { user } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  
  const [rows, setRows] = useState<any[]>([]);
  const [productsData, setProductsData] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);
  // Thumbnails that 404 (or were never uploaded) fall back to a tinted tile.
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

  const load = useCallback(async (silent = false) => {
    if (!user) return;
    if (!silent) setLoading(true);

    const { data, error } = await supabase.from('my_products').select('*').order('order_created_at', { ascending: false });

    if (!error && data) {
      // 1. Fix broken R2 thumbnails
      const enrichedRows = await Promise.all(data.map(async (r: any) => {
        let thumbUrl = r.product_thumbnail;
        if (thumbUrl && !thumbUrl.startsWith('http')) {
          const { data: r2Data } = await supabase.functions.invoke('r2-download', { body: { fileKey: thumbUrl } });
          if (r2Data?.downloadUrl) thumbUrl = r2Data.downloadUrl;
        }
        return { ...r, product_thumbnail: thumbUrl };
      }));
      setRows(enrichedRows);

      const pIds = data.map((r: any) => r.product_id).filter(Boolean);
      if (pIds.length > 0) {
        const { data: pData } = await supabase.from('products').select('id, file_url, disable_sharing, approval_status, archived_at').in('id', pIds);
        if (pData) {
          const pMap: Record<string, any> = {};
          pData.forEach(p => pMap[p.id] = p);
          setProductsData(pMap);
        }
      }
    }
    if (!silent) setLoading(false);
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

  const handleDownload = async (productId: string, fileKey: string, disableSharing: boolean) => {
    const isPdf = fileKey.toLowerCase().endsWith('.pdf');
    if (disableSharing && isPdf) {
      nav(`/read/${productId}`);
      return;
    }
    setDownloading(productId);
    try {
      const { data, error } = await supabase.functions.invoke('r2-download', { body: { fileKey } });
      if (error) throw error;
      if (data?.downloadUrl) window.location.href = data.downloadUrl;
    } catch (err) {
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
    const template = `Hi Shega Gebeya support,\n\nOrder ID: #${r.order_id.slice(0, 8)}\nProduct: ${r.product_name}\n\nIssue: `;
    try { await navigator.clipboard.writeText(template); push('Order info copied', 'success'); } catch {}
    setTimeout(() => window.open('https://t.me/Shegagebeyasupport', '_blank'), 300);
  };

  return (
    <>
      <Header />
      <div className="nav-space relative px-4 lg:max-w-5xl lg:mx-auto">
        <div className="page-glow" aria-hidden />
        <div className="relative">
          <p className="pt-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-accent">Library</p>
          <h1 className="mt-0.5 text-[28px] font-light leading-tight tracking-tighter text-fg">My products</h1>
          <p className="mt-1 text-[12.5px] text-muted">Everything you own, ready to download.</p>

        {loading ? (
          <p className="mt-6 text-sm text-muted">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-accent/10"><Package size={26} className="text-accent" /></div>
            <p className="mt-4 font-semibold">Nothing here yet</p>
            <p className="text-xs text-muted mt-1">Purchases appear here after payment is confirmed.</p>
          </div>
        ) : (
          <div className="mt-4 space-y-3 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0 lg:items-stretch">
            {rows.map((r) => {
              const product = productsData[r.product_id];
              const hasFile = !!product?.file_url;
              const isFailed = r.item_status === 'refunded';
              const isArchived = product?.approval_status === 'archived';
              
              const isTvr = !!r.toolverio_order_code;
              const isNexus = !!r.nexus_order_id;
              
              // LOGIC FIX: Only show processing if it's NOT a digital file
              let isPending = false;
              if (!hasFile) {
                if (isTvr) isPending = !r.toolverio_order_code;
                else if (isNexus) isPending = r.nexus_status === 'pending';
                else isPending = r.item_status === 'pending';
              }

              const nexusCdKeys = r.nexus_delivery_data?.cdKeys;
              const hasNexusKeys = isNexus && Array.isArray(nexusCdKeys) && nexusCdKeys.length > 0;

              let daysLeft = 30;
              if (isArchived && product.archived_at) {
                const archivedDate = new Date(product.archived_at);
                const diffTime = Math.abs(new Date().getTime() - archivedDate.getTime());
                daysLeft = Math.max(0, 30 - Math.floor(diffTime / (1000 * 60 * 60 * 24)));
              }
              
              const ThumbIcon = categoryIcon(r.product_name || '');
              const thumbTint = categoryTint(r.product_name || r.id);
              const showThumb = !!r.product_thumbnail && !brokenThumbs[r.id];

              return (
                <div key={r.id} className="card overflow-hidden lg:flex lg:flex-col">
                  <div className="p-4 flex items-start gap-3">
                    {/* Tinted placeholder keeps the row readable when a file
                        thumbnail is missing or the object was deleted. */}
                    <div
                      className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-tile ring-1 ring-inset ring-hairline/[0.06] lg:h-16 lg:w-16"
                      style={{ background: thumbTint.bg, color: thumbTint.fg }}
                    >
                      {showThumb ? (
                        <img
                          src={r.product_thumbnail}
                          alt=""
                          loading="lazy"
                          className="h-full w-full bg-surface2/60 object-contain p-1"
                          onError={() => setBrokenThumbs((b) => ({ ...b, [r.id]: true }))}
                        />
                      ) : (
                        <ThumbIcon size={22} strokeWidth={1.7} aria-hidden />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-bold line-clamp-2 ${isFailed ? 'text-muted line-through' : 'text-fg'}`}>{r.product_name}</p>
                      <div className="mt-1 flex items-center gap-3 text-[11px] text-muted">
                        <span className="flex items-center gap-1"><Calendar size={11} /> {new Date(r.paid_at || r.order_created_at).toLocaleDateString()}</span>
                      </div>
                      <p className="mt-1 text-xs"><span className="text-muted">Paid: </span><span className="font-bold text-accent">{birr(Number(r.amount_paid) * r.quantity)}</span></p>
                    </div>
                  </div>

                  {isArchived && !isFailed && (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-3 rounded-xl bg-warn/[var(--status-tint)] ring-1 ring-warn/[var(--status-ring)]">
                      <AlertTriangle size={16} className="text-warn shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[12px] font-bold text-warn">Seller removed this file</p>
                        <p className="text-[11px] text-warn mt-0.5">Download it now! It will be permanently deleted in <strong>{daysLeft} days</strong>.</p>
                      </div>
                    </div>
                  )}

                  {/* DELIVERY STATUS BLOCKS */}
                  {isFailed ? (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-danger/[var(--status-tint)] ring-1 ring-danger/[var(--status-ring)]">
                      <XCircle size={14} className="text-danger shrink-0 mt-0.5" />
                      <div><p className="text-[11px] font-bold text-danger">Failed & Refunded</p><p className="text-[11px] text-danger mt-0.5">Your money was refunded.</p></div>
                    </div>
                  ) : hasFile ? (
                    <div className="mx-4 mb-3 flex items-center gap-2 p-2.5 rounded-xl bg-ok/[var(--status-tint)] ring-1 ring-ok/[var(--status-ring)]">
                      <Check size={14} className="text-accent shrink-0" />
                      <div className="flex-1"><p className="text-[11px] font-bold text-ok">Ready</p><p className="text-[11px] text-ok mt-0.5">Your digital file is ready.</p></div>
                      <button onClick={() => handleDownload(r.product_id, product.file_url, product.disable_sharing)} disabled={downloading === r.product_id} className="h-8 px-3 rounded-lg bg-solid text-onbrand text-[11px] font-semibold flex items-center gap-1 shadow-sm">
                        {downloading === r.product_id ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} Get File
                      </button>
                    </div>
                  ) : isPending ? (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-info/[var(--status-tint)] ring-1 ring-info/[var(--status-ring)]">
                      <Loader2 size={14} className="text-info shrink-0 mt-0.5 animate-spin" />
                      <div><p className="text-[11px] font-bold text-info">Processing</p><p className="text-[11px] text-info mt-0.5">Your order is being delivered.</p></div>
                    </div>
                  ) : hasNexusKeys ? (
                    <div className="mx-4 mb-3 flex flex-col gap-2">
                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-ok/[var(--status-tint)] ring-1 ring-ok/[var(--status-ring)]">
                        <Gamepad2 size={14} className="text-accent shrink-0" />
                        <div className="flex-1"><p className="text-[11px] font-bold text-ok">Ready</p><p className="text-[11px] text-ok mt-0.5">Your CD-Keys are ready.</p></div>
                        <button onClick={() => setDetailsModal(r)} className="h-8 px-3 rounded-lg bg-solid text-onbrand text-[11px] font-semibold flex items-center gap-1 shadow-sm"><Eye size={12} /> See details</button>
                      </div>
                    </div>
                  ) : isNexus && r.nexus_status === 'completed' ? (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-ok/[var(--status-tint)] ring-1 ring-ok/[var(--status-ring)]">
                      <Check size={14} className="text-accent shrink-0 mt-0.5" />
                      <div><p className="text-[11px] font-bold text-ok">Delivered</p><p className="text-[11px] text-ok mt-0.5">Top-up applied to your game account.</p></div>
                    </div>
                  ) : isTvr && r.toolverio_items ? (
                    <div className="mx-4 mb-3 flex flex-col gap-2">
                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-ok/[var(--status-tint)] ring-1 ring-ok/[var(--status-ring)]">
                        <Check size={14} className="text-accent shrink-0" />
                        <div className="flex-1"><p className="text-[11px] font-bold text-ok">Ready</p><p className="text-[11px] text-ok mt-0.5">Your credentials are securely stored.</p></div>
                        <button onClick={() => handleSeeDetails(r)} className="h-8 px-3 rounded-lg bg-solid text-onbrand text-[11px] font-semibold flex items-center gap-1 shadow-sm"><Eye size={12} /> See details</button>
                      </div>
                    </div>
                  ) : (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-surface2">
                      <Package size={14} className="text-muted shrink-0 mt-0.5" />
                      <p className="text-[11px] text-muted">Check your email for access details.</p>
                    </div>
                  )}

                  <div className="px-4 pb-4 flex gap-2 lg:mt-auto">
                    <button onClick={() => nav(`/orders/${r.order_id}`)} className="flex-1 h-10 rounded-xl bg-surface2 text-fg text-xs font-semibold flex items-center justify-center gap-1">
                      Order <ChevronRight size={12} />
                    </button>
                    <button onClick={() => setReviewItem(r)} className="flex-1 h-10 rounded-xl bg-warn/[var(--status-tint)] text-warn text-xs font-semibold flex items-center justify-center gap-1">
                      <Star size={12} /> Rate
                    </button>
                    <button onClick={() => support(r)} className="flex-1 h-10 rounded-xl bg-info/[var(--status-tint)] text-info text-xs font-semibold flex items-center justify-center gap-1">
                      <LifeBuoy size={12} /> Support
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
      {reviewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/55 backdrop-blur-sm">
          <div className="bg-surface rounded-3xl p-6 w-full max-w-sm shadow-2xl text-center">
            <h3 className="font-extrabold text-lg text-fg mb-1">Rate this product</h3>
            <p className="text-xs text-muted mb-5">How was <strong>{reviewItem.product_name}</strong>?</p>
            <div className="flex justify-center gap-2 mb-6">
              {[1, 2, 3, 4, 5].map((star) => (
                <button key={star} onClick={() => setRating(star)} className="p-1 transition-transform hover:scale-110">
                  <Star size={32} className={rating >= star ? "fill-warn text-warn" : "text-faint"} />
                </button>
              ))}
            </div>
            <textarea value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} rows={3} className="w-full border border-hairline/10 p-3 rounded-xl text-sm mb-4 outline-none focus:border-warn/60 bg-surface2" placeholder="Leave a comment (optional)..." />
            <div className="flex gap-2">
              <button onClick={() => { setReviewItem(null); setRating(0); setReviewComment(''); }} className="flex-1 py-3 rounded-xl bg-surface2 font-bold text-sm text-fg">Cancel</button>
              <button onClick={submitReview} disabled={isRating} className="flex-1 py-3 rounded-xl bg-warn-solid text-onbrand font-bold text-sm flex items-center justify-center gap-2">
                {isRating ? <Loader2 className="animate-spin" size={16} /> : 'Submit Review'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pinPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-scrim/55 backdrop-blur-sm" onClick={() => setPinPrompt(null)} />
          <div className="relative w-full max-w-sm bg-surface rounded-3xl shadow-2xl p-6 text-center">
            <h3 className="text-lg font-bold">Secure View</h3>
            <p className="text-xs text-muted mt-1 mb-4">Enter your account password to reveal credentials.</p>
            <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="Account password" className="w-full h-12 px-4 rounded-xl border border-hairline/10 outline-none text-center" autoFocus />
            <div className="mt-4 flex gap-2">
              <button onClick={() => setPinPrompt(null)} className="flex-1 h-11 rounded-xl bg-surface2 font-semibold">Cancel</button>
              <button disabled={pinBusy || !pin} onClick={verifyPin} className="flex-1 h-11 rounded-xl bg-solid text-onbrand font-semibold disabled:opacity-50">{pinBusy ? 'Checking…' : 'Unlock'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
