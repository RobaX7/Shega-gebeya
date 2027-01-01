import { useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Package, Loader2, Download, Star, ChevronRight, WifiOff, Search, MoreHorizontal,
  Receipt, MessageCircle, FileX, Clock, CheckCircle2
} from 'lucide-react';
import { displayTitle } from '@/lib/displayTitle';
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
import Skeleton, { SkeletonRow } from '@/components/ui/Skeleton';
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
  const [tab, setTab] = useState<'all' | 'ready' | 'processing' | 'awaiting' | 'removed'>('all');
  // Desktop only: search, sort and the per-card "..." menu.
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'new' | 'old' | 'price-high' | 'price-low' | 'name'>('new');
  const [menuId, setMenuId] = useState<string | null>(null);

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

  /** Desktop: is this row ready to download (file, CD keys or delivered items)? */
  const rowReady = (r: any) => {
    const product = productsData[r.product_id];
    if (product?.file_url) return true;
    const isTvr = !!r.toolverio_order_code || !!r.toolverio_items;
    const isNexus = !!r.nexus_order_id;
    const keys = r.nexus_delivery_data?.cdKeys;
    if (isNexus && ((Array.isArray(keys) && keys.length > 0) || r.nexus_status === 'completed')) return true;
    if (isTvr && !!r.toolverio_items) return true;
    return false;
  };
  const rowProcessing = (r: any) => {
    const product = productsData[r.product_id];
    if (product?.file_url || rowReady(r)) return false;
    const isTvr = !!r.toolverio_order_code;
    const isNexus = !!r.nexus_order_id;
    if (isTvr) return false;
    if (isNexus) return r.nexus_status === 'pending';
    return r.item_status === 'pending';
  };
  const shownRows = rows.filter((r) =>
    tab === 'all' ? true : tab === 'ready' ? rowReady(r) : rowProcessing(r)
  );

  /** Everything one desktop card needs, from the same rules as the mobile row. */
  const deskMeta = (r: any) => {
    const product = productsData[r.product_id];
    const hasFile = !!product?.file_url;
    const isFailed = r.item_status === 'refunded';
    const isArchived = product?.approval_status === 'archived';
    const isNexus = !!r.nexus_order_id;
    const isTvr = !!r.toolverio_order_code;
    const nexusCdKeys = r.nexus_delivery_data?.cdKeys;
    const hasNexusKeys = isNexus && Array.isArray(nexusCdKeys) && nexusCdKeys.length > 0;
    const tvrReady = isTvr && !!r.toolverio_items;
    const nexusDone = isNexus && r.nexus_status === 'completed';
    let daysLeft = 30;
    if (isArchived && product.archived_at) {
      const diffTime = Math.abs(new Date().getTime() - new Date(product.archived_at).getTime());
      daysLeft = Math.max(0, 30 - Math.floor(diffTime / (1000 * 60 * 60 * 24)));
    }
    const ready = hasFile || hasNexusKeys || tvrReady || nexusDone;
    const isProcessing = !ready && rowProcessing(r);
    const bucket: 'removed' | 'ready' | 'processing' | 'awaiting' | 'refunded' =
      isArchived && !isFailed ? 'removed'
        : isFailed ? 'refunded'
          : ready ? 'ready'
            : isProcessing ? 'processing' : 'awaiting';
    const status = bucket === 'removed'
      ? { label: daysLeft > 0 ? `Deleted in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}` : 'Seller removed file', cls: 'text-warn bg-warn/15' }
      : isFailed
        ? { label: 'Refunded', cls: 'text-muted bg-surface2' }
        : ready
          ? { label: 'Ready', cls: 'text-accent bg-accent/10' }
          : isProcessing
            ? { label: 'Processing', cls: 'text-muted bg-surface2', spin: true }
            : { label: 'Awaiting delivery', cls: 'text-muted bg-surface2' };
    return { product, hasFile, isFailed, isArchived, hasNexusKeys, tvrReady, daysLeft, ready, bucket, status };
  };

  const metas = useMemo(() => {
    const map: Record<string, ReturnType<typeof deskMeta>> = {};
    rows.forEach((r) => { map[r.id] = deskMeta(r); });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, productsData]);

  const counts = {
    all: rows.length,
    ready: rows.filter((r) => metas[r.id]?.bucket === 'ready').length,
    processing: rows.filter((r) => metas[r.id]?.bucket === 'processing').length,
    awaiting: rows.filter((r) => metas[r.id]?.bucket === 'ready' || metas[r.id]?.bucket === 'processing' ? false : !['removed', 'refunded'].includes(metas[r.id]?.bucket || '')).length,
    removed: rows.filter((r) => metas[r.id]?.bucket === 'removed').length
  };

  const deskRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = rows.filter((r) => {
      const b = metas[r.id]?.bucket;
      const inTab = tab === 'all' ? true : tab === 'ready' ? b === 'ready' : tab === 'processing' ? b === 'processing' : tab === 'awaiting' ? b === 'awaiting' : b === 'removed';
      if (!inTab) return false;
      if (!q) return true;
      return displayTitle(r.product_name).toLowerCase().includes(q);
    });
    const price = (r: any) => Number(r.amount_paid) * Number(r.quantity || 1);
    if (sort === 'old') list = [...list].sort((a, b) => new Date(a.paid_at || a.order_created_at).getTime() - new Date(b.paid_at || b.order_created_at).getTime());
    if (sort === 'price-high') list = [...list].sort((a, b) => price(b) - price(a));
    if (sort === 'price-low') list = [...list].sort((a, b) => price(a) - price(b));
    if (sort === 'name') list = [...list].sort((a, b) => displayTitle(a.product_name).localeCompare(displayTitle(b.product_name)));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, metas, tab, query, sort]);

  const LIB_TABS = [
    { key: 'all', label: 'All', icon: Package },
    { key: 'ready', label: 'Ready', icon: CheckCircle2 },
    { key: 'processing', label: 'Processing', icon: Loader2 },
    { key: 'awaiting', label: 'Awaiting delivery', icon: Clock },
    { key: 'removed', label: 'File removed', icon: FileX }
  ] as const;

  return (
    <>
      {/* ================= DESKTOP VIEW (>=1024px) ================= */}
      <div className="hidden desk:block">
        <div className="d-page px-6 pb-16 pt-8">
          <header className="mb-6">
            <h1 className="d-title">Library</h1>
            <p className="mt-1 text-[15px] text-muted">Everything you own, ready to download.</p>
          </header>

          <div className="grid grid-cols-[240px_minmax(0,1fr)] items-start gap-8">
            {/* Thin left sidebar, same shape as Browse */}
            <aside className="d-card sticky top-[88px] p-2" aria-label="Library filters">
              {LIB_TABS.map((t) => {
                const Icon = t.icon;
                const active = tab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => setTab(t.key)}
                    className={cn(
                      'flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[15px] font-medium transition-colors',
                      active ? 'bg-accent/10 font-semibold text-accent' : 'text-fg hover:bg-surface2'
                    )}
                  >
                    <Icon size={17} className={cn('shrink-0', t.key === 'processing' && active && 'animate-spin', active ? 'text-accent' : 'text-muted')} />
                    <span className="min-w-0 flex-1 truncate">{t.label}</span>
                    <span className="tnum text-[13px] opacity-70">{counts[t.key]}</span>
                  </button>
                );
              })}
            </aside>

            {/* Right: search, sort, then a 4-column grid of compact cards */}
            <section aria-label="Library items">
              <div className="d-card mb-4 flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="relative min-w-[220px] flex-1 max-w-[360px]">
                  <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search your library"
                    aria-label="Search your library"
                    className="h-10 w-full rounded-full bg-surface2 pl-10 pr-4 text-[14px] text-fg outline-none placeholder:text-faint focus:ring-2 focus:ring-accent/30"
                  />
                </div>
                <span className="flex-1" />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as typeof sort)}
                  aria-label="Sort library"
                  className="h-10 rounded-full bg-surface2 px-4 text-[13px] font-medium text-fg outline-none"
                >
                  <option value="new">Newest first</option>
                  <option value="old">Oldest first</option>
                  <option value="price-high">Price: high to low</option>
                  <option value="price-low">Price: low to high</option>
                  <option value="name">Name A–Z</option>
                </select>
              </div>

              {loading ? (
                <div className="grid grid-cols-3 gap-4 wide:grid-cols-4">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                    <div key={i} className="overflow-hidden rounded-[20px] border border-edge bg-surface p-3">
                      <Skeleton className="aspect-square w-full rounded-[14px]" />
                      <Skeleton className="mt-3 h-4 w-4/5" />
                      <Skeleton className="mt-2 h-3 w-1/2" />
                      <Skeleton className="mt-3 h-9 w-full rounded-full" />
                    </div>
                  ))}
                </div>
              ) : netError && rows.length === 0 ? (
                <EmptyState
                  icon={<WifiOff size={24} />}
                  title="You are not connected to the internet"
                  body="Connect to the internet to load your library. Your last items stay on this device."
                  action={
                    <button onClick={() => load()} className="d-btn d-btn-primary">Try again</button>
                  }
                />
              ) : rows.length === 0 ? (
                <EmptyState
                  icon={<Package size={24} />}
                  title="Nothing here yet"
                  body="Purchases appear here after payment is confirmed."
                  action={<button onClick={() => nav('/categories')} className="d-btn d-btn-primary">Browse products</button>}
                />
              ) : deskRows.length === 0 ? (
                <EmptyState
                  icon={<Search size={24} />}
                  title="No items match"
                  body="Try another search or pick a different filter."
                  action={
                    <button onClick={() => { setQuery(''); setTab('all'); }} className="d-btn d-btn-ghost">Clear filters</button>
                  }
                />
              ) : (
                <div className="grid auto-rows-fr grid-cols-3 gap-4 wide:grid-cols-4">
                  {deskRows.map((r) => {
                    const m = metas[r.id];
                    if (!m) return null;
                    const showThumb = !!r.product_thumbnail && !brokenThumbs[r.id];
                    const ThumbIcon = categoryIcon(r.product_name || '');
                    const title = displayTitle(r.product_name);
                    const canGet = m.hasFile || m.hasNexusKeys || m.tvrReady;
                    const busy = m.hasFile && downloading === r.product_id;
                    const onPrimary = m.hasFile
                      ? () => handleDownload(r.product_id, m.product.file_url, m.product.disable_sharing, r.product_name)
                      : canGet
                        ? () => handleSeeDetails(r)
                        : () => nav(`/orders/${r.order_id}`);
                    const warn = m.isFailed
                      ? 'Your money was refunded.'
                      : m.isArchived
                        ? `Available for ${m.daysLeft} ${m.daysLeft === 1 ? 'day' : 'days'} before it is removed.`
                        : '';
                    return (
                      <div key={r.id} className="d-lift relative flex h-full flex-col overflow-hidden rounded-[20px] border border-edge bg-surface">
                        {/* Image area: same square artwork as the Home product card —
                            fills the frame edge to edge, top corners clipped by the card. */}
                        <div className="relative aspect-square w-full shrink-0 overflow-hidden bg-surface2">
                          {showThumb ? (
                            <img
                              src={r.product_thumbnail}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              draggable={false}
                              className="absolute inset-0 h-full w-full object-cover object-center"
                              onError={() => setBrokenThumbs((b) => ({ ...b, [r.id]: true }))}
                            />
                          ) : (
                            <div className="grid h-full w-full place-items-center bg-surface2 text-faint" aria-hidden>
                              <ThumbIcon size={34} strokeWidth={1.5} />
                            </div>
                          )}
                          {m.bucket === 'removed' && (
                            <span className="absolute inset-0 grid place-items-center bg-scrim/50 text-[14px] font-semibold text-white">File removed</span>
                          )}
                        </div>

                        <div className="flex flex-1 flex-col p-4">
                        <p title={warn || title} className={cn('line-clamp-2 min-h-[36px] break-words text-[15px] font-semibold leading-snug tracking-tight', m.isFailed ? 'text-muted line-through' : 'text-fg')}>
                          {title}
                        </p>

                        <p className="mt-1 flex items-center justify-between gap-2 text-[12.5px] text-muted">
                          <span className="truncate">{new Date(r.paid_at || r.order_created_at).toLocaleDateString()}</span>
                          <span className="tnum shrink-0 font-semibold text-fg">{birr(Number(r.amount_paid) * Number(r.quantity || 1))}</span>
                        </p>

                        <span className={cn('mt-1.5 inline-flex w-fit items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold', m.status.cls)} title={warn || undefined}>
                          {'spin' in m.status && m.status.spin && <Loader2 size={11} className="animate-spin" />}
                          {m.status.label}
                        </span>

                        <div className="mt-auto flex items-center gap-1.5 pt-2">
                          <button
                            type="button"
                            onClick={onPrimary}
                            disabled={busy}
                            className="press inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-solid px-4 text-[14px] font-semibold text-onbrand disabled:opacity-60"
                          >
                            {busy ? <Loader2 size={15} className="animate-spin" /> : canGet ? <Download size={15} /> : null}
                            {canGet ? 'Get file' : 'View order'}
                          </button>
                          <div className="relative shrink-0">
                            <button
                              type="button"
                              aria-label="More actions"
                              aria-haspopup="menu"
                              aria-expanded={menuId === r.id}
                              onClick={() => setMenuId(menuId === r.id ? null : r.id)}
                              className="grid h-10 w-10 place-items-center rounded-full bg-surface2 text-fg transition-colors hover:bg-surface3"
                            >
                              <MoreHorizontal size={18} />
                            </button>
                            {menuId === r.id && (
                              <>
                                <div className="fixed inset-0 z-10" onClick={() => setMenuId(null)} />
                                <div role="menu" className="absolute bottom-12 right-0 z-20 w-44 rounded-[16px] bg-surface p-1.5 shadow-lift ring-1 ring-hairline/[0.08] sheet-in">
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => { setMenuId(null); nav(`/orders/${r.order_id}`); }}
                                    className="flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[14px] font-medium text-fg transition-colors hover:bg-surface2"
                                  >
                                    <Receipt size={15} className="text-muted" /> Order
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => { setMenuId(null); void support(r); }}
                                    disabled={supportBusy}
                                    className="flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[14px] font-medium text-fg transition-colors hover:bg-surface2 disabled:opacity-60"
                                  >
                                    <MessageCircle size={15} className="text-muted" /> Support
                                  </button>
                                  {REVIEWS_ENABLED && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => { setMenuId(null); setReviewItem(r); }}
                                      className="flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[14px] font-medium text-fg transition-colors hover:bg-surface2"
                                    >
                                      <Star size={15} className="text-muted" /> Rate product
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* ================= MOBILE + TABLET VIEW (unchanged) ================= */}
      <div className="nav-space relative desk:hidden">
        <div className="page-glow desk:hidden" aria-hidden />
        <div className="relative px-5 desk:px-0">
          <h1 className="pt-4 text-[30px] font-semibold leading-tight tracking-tight text-fg desk:pt-0 desk:text-[34px] desk:font-bold desk:tracking-[-0.03em]">Library</h1>
          <p className="mt-1 text-[13px] text-muted desk:text-[15px]">Everything you own, ready to download.</p>

          {/* Desktop tabs: All / Ready / Processing (mobile keeps its list) */}
          <div className="mt-6 hidden items-center gap-2 desk:flex" role="tablist">
            {([
              { key: 'all', label: 'All' },
              { key: 'ready', label: 'Ready' },
              { key: 'processing', label: 'Processing' }
            ] as const).map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  'inline-flex h-9 items-center gap-2 rounded-full px-4 text-[15px] font-medium transition-colors',
                  tab === t.key ? 'bg-accent/10 font-semibold text-accent' : 'text-muted hover:text-fg'
                )}
              >
                {t.label}
                <span className="tnum text-[13px] opacity-70">{counts[t.key]}</span>
              </button>
            ))}
          </div>

          {loading ? (
            <>
              <div className="mt-5 space-y-2.5 pb-4 desk:hidden">
                {[0, 1, 2, 3].map((i) => <SkeletonRow key={i} />)}
              </div>
              <div className="mt-6 hidden grid-cols-3 gap-4 pb-4 desk:grid wide:grid-cols-4">
                {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                  <div key={i} className="overflow-hidden rounded-[20px] border border-edge bg-surface">
                    <Skeleton className="aspect-[4/3] w-full rounded-none" />
                    <div className="space-y-2.5 p-4">
                      <Skeleton className="h-4 w-4/5" />
                      <Skeleton className="h-3 w-1/2" />
                      <Skeleton className="h-5 w-1/3" />
                      <Skeleton className="h-11 w-full rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            </>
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
            <div className="mt-5 grid grid-cols-1 gap-2.5 pb-4 desk:mt-6 desk:auto-rows-fr desk:grid-cols-3 desk:gap-4 wide:grid-cols-4">
              {shownRows.map((r) => {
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
                  ? { label: daysLeft > 0 ? `Deleted in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}` : 'Seller removed file', cls: 'text-warn desk:bg-warn/15' }
                  : isFailed
                    ? { label: 'Refunded', cls: 'text-muted desk:bg-surface2' }
                    : hasFile || hasNexusKeys || tvrReady || nexusDone
                      ? { label: 'Ready', cls: 'text-accent desk:bg-accent/10' }
                      : isPending
                        ? { label: 'Processing', cls: 'text-muted desk:bg-surface2', spin: true }
                        : { label: 'Awaiting delivery', cls: 'text-muted desk:bg-surface2' };

                const primary = hasFile
                  ? { label: 'Get file', onClick: () => handleDownload(r.product_id, product.file_url, product.disable_sharing, r.product_name), busy: downloading === r.product_id }
                  : (hasNexusKeys || tvrReady)
                    ? { label: 'See details', onClick: () => handleSeeDetails(r), busy: false }
                    : null;

                return (
                  <div key={r.id} className="d-lift rounded-[20px] border border-edge bg-surface p-3.5 desk:flex desk:h-full desk:flex-col desk:items-stretch desk:gap-0 desk:rounded-[20px] desk:p-4">
                    <div className="flex items-start gap-3 desk:min-w-0 desk:flex-1 desk:flex-col desk:items-stretch desk:gap-3">
                      <div className="img-bed grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[14px] desk:aspect-[4/3] desk:h-auto desk:w-full desk:rounded-[14px]">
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

                      <div className="min-w-0 flex-1 desk:flex-none">
                        <p className={cn('truncate text-[14px] font-medium desk:block desk:min-h-[44px] desk:whitespace-normal desk:line-clamp-2 desk:text-[15px] desk:font-semibold desk:leading-snug', isFailed ? 'text-muted line-through' : 'text-fg')}>
                          {r.product_name}
                        </p>
                        <p className="mt-0.5 truncate text-[11.5px] text-muted desk:mt-1.5 desk:text-[13px]">
                          {new Date(r.paid_at || r.order_created_at).toLocaleDateString()}
                          <span className="desk:hidden"> · Paid: {birr(Number(r.amount_paid) * r.quantity)}</span>
                        </p>
                        <p className="tnum mt-2 hidden text-[20px] font-bold leading-none tracking-tight text-fg desk:block">
                          {birr(Number(r.amount_paid) * r.quantity)}
                        </p>
                        <span className={cn(
                          'mt-1.5 inline-flex items-center gap-1 rounded-full bg-surface2 px-2 py-0.5 text-[10.5px] font-semibold desk:mt-2.5 desk:px-3 desk:py-1 desk:text-[13px]',
                          status.cls
                        )}>
                          {'spin' in status && status.spin && <Loader2 size={10} className="animate-spin" />}
                          {status.label}
                        </span>
                        {(isArchived && !isFailed) || isFailed ? (
                          <p className="mt-1 text-[11px] text-muted desk:min-h-[44px] desk:text-[13px] desk:leading-snug">
                            {isFailed
                              ? 'Your money was refunded.'
                              : `Download it within ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}; it is permanently deleted after that.`}
                          </p>
                        ) : (
                          /* Reserve the same space on every card so all cards
                             in the grid have equal height. */
                          <p className="hidden desk:block desk:min-h-[44px]" aria-hidden />
                        )}
                      </div>

                      {primary && (
                        <button
                          onClick={primary.onClick}
                          disabled={primary.busy}
                          className="press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-solid px-3 text-[11.5px] font-semibold text-onbrand disabled:opacity-60 desk:mt-auto desk:h-11 desk:w-full desk:justify-center desk:gap-2 desk:px-5 desk:text-[15px]"
                        >
                          {primary.busy ? <Loader2 size={12} className="animate-spin" /> : hasFile ? <Download size={14} className="desk:h-[17px] desk:w-[17px]" /> : null}
                          {primary.label}
                        </button>
                      )}
                      {!primary && isPending && (
                        <button
                          onClick={() => nav(`/orders/${r.order_id}`)}
                          className="press hidden h-11 w-full items-center justify-center gap-2 rounded-full bg-solid px-5 text-[15px] font-semibold text-onbrand desk:mt-auto desk:inline-flex"
                        >
                          View order
                        </button>
                      )}
                    </div>

                    <div className="mt-2.5 flex items-center gap-4 desk:mt-3 desk:shrink-0 desk:justify-center desk:gap-6">
                      <button onClick={() => nav(`/orders/${r.order_id}`)} className="press text-[12px] font-semibold text-accent desk:text-[13px]">
                        Order
                      </button>
                      {REVIEWS_ENABLED && (
                        <button onClick={() => setReviewItem(r)} className="press text-[12px] font-semibold text-accent desk:hidden">
                          Rate
                        </button>
                      )}
                      <button
                        onClick={() => support(r)}
                        disabled={supportBusy}
                        className="press flex items-center gap-1 text-[12px] font-semibold text-accent disabled:opacity-60 desk:text-[13px]"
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
