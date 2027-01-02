import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, Calendar, Shield, LifeBuoy, ChevronRight, Loader2, Eye, X, Gamepad2, XCircle, Download, Star, AlertTriangle, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import Header from '@/components/Header';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';

export default function MyProducts() {
  const { user } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  
  const [rows, setRows] = useState<any[]>([]);
  const [productsData, setProductsData] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);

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
      <div className="px-4 pb-24 lg:max-w-5xl lg:mx-auto">
        <h1 className="text-xl font-bold pt-2 lg:text-[28px]">My products</h1>

        {loading ? (
          <p className="mt-6 text-sm text-ink-500">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto"><Package size={26} className="text-ink-500" /></div>
            <p className="mt-4 font-semibold">Nothing here yet</p>
            <p className="text-xs text-ink-500 mt-1">Purchases appear here after payment is confirmed.</p>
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
              
              return (
                <div key={r.id} className="bg-white rounded-2xl shadow-card overflow-hidden lg:flex lg:flex-col lg:border lg:border-ink-900/[0.06] transition">
                  <div className="p-4 flex items-start gap-3">
                    <div className="w-14 h-14 lg:w-16 lg:h-16 rounded-xl bg-ink-900/5 overflow-hidden shrink-0 border border-gray-100">
                      {r.product_thumbnail ? <img src={r.product_thumbnail} alt="" className="w-full h-full object-cover" /> : <Package size={20} className="text-ink-300 m-auto mt-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-bold line-clamp-2 ${isFailed ? 'text-ink-400 line-through' : 'text-ink-900'}`}>{r.product_name}</p>
                      <div className="mt-1 flex items-center gap-3 text-[11px] text-ink-500">
                        <span className="flex items-center gap-1"><Calendar size={11} /> {new Date(r.paid_at || r.order_created_at).toLocaleDateString()}</span>
                      </div>
                      <p className="mt-1 text-xs"><span className="text-ink-500">Paid: </span><span className="font-bold text-brand-700">{birr(Number(r.amount_paid) * r.quantity)}</span></p>
                    </div>
                  </div>

                  {isArchived && !isFailed && (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200">
                      <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[12px] font-bold text-amber-900">Seller removed this file</p>
                        <p className="text-[11px] text-amber-800 mt-0.5">Download it now! It will be permanently deleted in <strong>{daysLeft} days</strong>.</p>
                      </div>
                    </div>
                  )}

                  {/* DELIVERY STATUS BLOCKS */}
                  {isFailed ? (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-red-50 border border-red-200">
                      <XCircle size={14} className="text-red-700 shrink-0 mt-0.5" />
                      <div><p className="text-[11px] font-bold text-red-900">Failed & Refunded</p><p className="text-[11px] text-red-800 mt-0.5">Your money was refunded.</p></div>
                    </div>
                  ) : hasFile ? (
                    <div className="mx-4 mb-3 flex items-center gap-2 p-2.5 rounded-xl bg-brand-50 border border-brand-200">
                      <Check size={14} className="text-brand-700 shrink-0" />
                      <div className="flex-1"><p className="text-[11px] font-bold text-brand-900">Ready</p><p className="text-[11px] text-brand-800 mt-0.5">Your digital file is ready.</p></div>
                      <button onClick={() => handleDownload(r.product_id, product.file_url, product.disable_sharing)} disabled={downloading === r.product_id} className="h-8 px-3 rounded-lg bg-brand-600 text-white text-[11px] font-semibold flex items-center gap-1 shadow-sm">
                        {downloading === r.product_id ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} Get File
                      </button>
                    </div>
                  ) : isPending ? (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-blue-50 border border-blue-200">
                      <Loader2 size={14} className="text-blue-700 shrink-0 mt-0.5 animate-spin" />
                      <div><p className="text-[11px] font-bold text-blue-900">Processing</p><p className="text-[11px] text-blue-800 mt-0.5">Your order is being delivered.</p></div>
                    </div>
                  ) : hasNexusKeys ? (
                    <div className="mx-4 mb-3 flex flex-col gap-2">
                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-brand-50 border border-brand-200">
                        <Gamepad2 size={14} className="text-brand-700 shrink-0" />
                        <div className="flex-1"><p className="text-[11px] font-bold text-brand-900">Ready</p><p className="text-[11px] text-brand-800 mt-0.5">Your CD-Keys are ready.</p></div>
                        <button onClick={() => setDetailsModal(r)} className="h-8 px-3 rounded-lg bg-brand-600 text-white text-[11px] font-semibold flex items-center gap-1 shadow-sm"><Eye size={12} /> See details</button>
                      </div>
                    </div>
                  ) : isNexus && r.nexus_status === 'completed' ? (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-brand-50 border border-brand-200">
                      <Check size={14} className="text-brand-700 shrink-0 mt-0.5" />
                      <div><p className="text-[11px] font-bold text-brand-900">Delivered</p><p className="text-[11px] text-brand-800 mt-0.5">Top-up applied to your game account.</p></div>
                    </div>
                  ) : isTvr && r.toolverio_items ? (
                    <div className="mx-4 mb-3 flex flex-col gap-2">
                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-brand-50 border border-brand-200">
                        <Check size={14} className="text-brand-700 shrink-0" />
                        <div className="flex-1"><p className="text-[11px] font-bold text-brand-900">Ready</p><p className="text-[11px] text-brand-800 mt-0.5">Your credentials are securely stored.</p></div>
                        <button onClick={() => handleSeeDetails(r)} className="h-8 px-3 rounded-lg bg-brand-600 text-white text-[11px] font-semibold flex items-center gap-1 shadow-sm"><Eye size={12} /> See details</button>
                      </div>
                    </div>
                  ) : (
                    <div className="mx-4 mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-ink-900/[0.03]">
                      <Package size={14} className="text-ink-500 shrink-0 mt-0.5" />
                      <p className="text-[11px] text-ink-600">Check your email for access details.</p>
                    </div>
                  )}

                  <div className="px-4 pb-4 flex gap-2 lg:mt-auto">
                    <button onClick={() => nav(`/orders/${r.order_id}`)} className="flex-1 h-10 rounded-xl bg-ink-900/5 text-ink-900 text-xs font-semibold flex items-center justify-center gap-1">
                      Order <ChevronRight size={12} />
                    </button>
                    <button onClick={() => setReviewItem(r)} className="flex-1 h-10 rounded-xl bg-amber-50 text-amber-700 text-xs font-semibold flex items-center justify-center gap-1">
                      <Star size={12} /> Rate
                    </button>
                    <button onClick={() => support(r)} className="flex-1 h-10 rounded-xl bg-blue-50 text-blue-700 text-xs font-semibold flex items-center justify-center gap-1">
                      <LifeBuoy size={12} /> Support
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Rating Modal */}
      {reviewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl text-center">
            <h3 className="font-extrabold text-lg text-gray-900 mb-1">Rate this product</h3>
            <p className="text-xs text-gray-500 mb-5">How was <strong>{reviewItem.product_name}</strong>?</p>
            <div className="flex justify-center gap-2 mb-6">
              {[1, 2, 3, 4, 5].map((star) => (
                <button key={star} onClick={() => setRating(star)} className="p-1 transition-transform hover:scale-110">
                  <Star size={32} className={rating >= star ? "fill-amber-400 text-amber-400" : "text-gray-300"} />
                </button>
              ))}
            </div>
            <textarea value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} rows={3} className="w-full border border-gray-200 p-3 rounded-xl text-sm mb-4 outline-none focus:border-amber-500 bg-gray-50" placeholder="Leave a comment (optional)..." />
            <div className="flex gap-2">
              <button onClick={() => { setReviewItem(null); setRating(0); setReviewComment(''); }} className="flex-1 py-3 rounded-xl bg-gray-100 font-bold text-sm text-gray-700">Cancel</button>
              <button onClick={submitReview} disabled={isRating} className="flex-1 py-3 rounded-xl bg-amber-500 text-white font-bold text-sm flex items-center justify-center gap-2">
                {isRating ? <Loader2 className="animate-spin" size={16} /> : 'Submit Review'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pinPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink-900/60 backdrop-blur-sm" onClick={() => setPinPrompt(null)} />
          <div className="relative w-full max-w-sm bg-white rounded-3xl shadow-2xl p-6 text-center">
            <h3 className="text-lg font-bold">Secure View</h3>
            <p className="text-xs text-ink-500 mt-1 mb-4">Enter your account password to reveal credentials.</p>
            <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="Account password" className="w-full h-12 px-4 rounded-xl border border-ink-900/10 outline-none text-center" autoFocus />
            <div className="mt-4 flex gap-2">
              <button onClick={() => setPinPrompt(null)} className="flex-1 h-11 rounded-xl bg-ink-900/5 font-semibold">Cancel</button>
              <button disabled={pinBusy || !pin} onClick={verifyPin} className="flex-1 h-11 rounded-xl bg-brand-600 text-white font-semibold disabled:opacity-50">{pinBusy ? 'Checking…' : 'Unlock'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
