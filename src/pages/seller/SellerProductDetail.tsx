import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Package, Loader2, Copy, Pencil, TrendingUp, ShoppingBag,
  Wallet, Clock, CheckCircle2, XCircle, X, ImagePlus,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { birr, productSlug } from '@/lib/utils';
import { normalizeFileKey } from '@/lib/media';
import { uploadBlobToR2 } from '@/lib/imageUpload';
import ImageCropper from '@/components/ui/ImageCropper';
import { useToast } from '@/context/ToastContext';
import type { Product } from '@/lib/types';

const PLATFORM_FEE = 0.10;

type Sale = { id: string; unit_price: number; quantity: number; created_at: string };
type ProductStats = {
  id: string;
  sales: number;
  units: number;
  orders: number;
  last_sale: string | null;
  recent: Sale[];
};

/**
 * The seller's own view of one product: sales, earnings and the last buyers.
 * The buyer page shows a price and a buy button; this page shows the numbers
 * behind it.
 */
export default function SellerProductDetail() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();

  const [loading, setLoading] = useState(true);
  const [product, setProduct] = useState<Product | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  const [stats, setStats] = useState<ProductStats | null>(null);
  const [statsReady, setStatsReady] = useState(true);
  // True when the numbers come from the last-ten list of an older database
  // function, so they can be short of the full total.
  const [partial, setPartial] = useState(false);

  // Edit: the name and the cover image only. The product file stays as it is.
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [pickFile, setPickFile] = useState<File | null>(null);
  const [newCover, setNewCover] = useState<{ full: Blob; thumb: Blob; preview: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const loadCover = async (thumb: string | null) => {
    const thumbKey = normalizeFileKey(thumb);
    if (!thumbKey) return setCover(null);
    if (thumbKey.startsWith('http')) return setCover(thumbKey);
    const { data: r2 } = await supabase.functions.invoke('r2-download', { body: { fileKey: thumbKey } });
    setCover(r2?.downloadUrl ?? null);
  };

  useEffect(() => {
    if (!user || !id) return;
    let alive = true;

    (async () => {
      setLoading(true);

      const { data: row } = await supabase
        .from('products')
        .select('*')
        .eq('id', id)
        .eq('seller_id', user.id)
        .maybeSingle();

      if (!alive) return;
      setProduct((row as Product) ?? null);
      await loadCover((row as Product | null)?.thumbnail ?? null);
      if (!alive) return;

      // The database function scopes the numbers to this seller. A database
      // without the latest update has no `products` list, so the page falls
      // back to a direct read and says so if that returns nothing.
      const { data: rpc, error } = await supabase.rpc('seller_dashboard');
      if (!alive) return;

      const list = (rpc as any)?.products;
      if (!error && Array.isArray(list)) {
        setStats((list.find((p: any) => p.id === id) as ProductStats) ?? null);
        setStatsReady(true);
      } else {
        // Older database: the function has no `products` list. Its `recent` rows
        // still carry the product name, so use the matches for this product.
        // That list holds ten rows at most, so the numbers can be short.
        const all = Array.isArray((rpc as any)?.recent) ? ((rpc as any).recent as any[]) : [];
        const want = ((row as Product | null)?.name ?? '').trim().toLowerCase();
        const rows: Sale[] = all
          .filter((r) => want && String(r?.product_name ?? '').trim().toLowerCase() === want)
          .map((r) => ({
            id: String(r.id),
            unit_price: Number(r.unit_price),
            quantity: Number(r.quantity),
            created_at: String(r.created_at),
          }));
        setStats({
          id,
          sales: rows.reduce((s, r) => s + r.unit_price * r.quantity, 0),
          units: rows.reduce((s, r) => s + r.quantity, 0),
          orders: rows.length,
          last_sale: rows[0]?.created_at ?? null,
          recent: rows.slice(0, 5),
        });
        setPartial(rows.length > 0 && all.length >= 10);
        setStatsReady(!error);
      }

      setLoading(false);
    })();

    return () => { alive = false; };
  }, [user, id]);

  const copyLink = () => {
    navigator.clipboard.writeText(`${window.location.origin}/product/${product ? productSlug(product) : id}`);
    push('Checkout link copied!', 'success');
  };

  const openEdit = () => {
    if (!product) return;
    setEditName(product.name);
    setPickFile(null);
    setNewCover(null);
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!product) return;
    const name = editName.trim();
    if (name.length < 3) return push('The name needs at least 3 letters.', 'error');

    setSaving(true);
    try {
      const patch: Record<string, unknown> = { name };

      if (newCover) {
        const base = `${user?.id}/${Date.now()}-cover`;
        const [thumbKey, fullKey] = await Promise.all([
          uploadBlobToR2(newCover.thumb, `${base}-512.webp`, 'image/webp'),
          uploadBlobToR2(newCover.full, `${base}-1024.webp`, 'image/webp'),
        ]);
        patch.thumbnail = thumbKey.fileKey;
        patch.image_url = fullKey.fileKey;
        patch.images = [fullKey.fileKey];
      }

      const { error } = await supabase.from('products').update(patch).eq('id', product.id);
      if (error) throw error;

      setProduct({ ...product, ...(patch as Partial<Product>) });
      if (newCover) await loadCover((patch.thumbnail as string) ?? null);
      setEditing(false);
      push('Product updated.', 'success');
    } catch (err: any) {
      push(err?.message || 'Could not save the changes.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen bg-canvas flex items-center justify-center"><Loader2 className="animate-spin text-accent" size={32} /></div>;
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-canvas nav-space">
        <div className="px-5 pt-6 max-w-lg mx-auto text-center">
          <Package size={32} className="mx-auto text-faint mb-3" />
          <p className="text-[15px] font-bold text-fg">Product not found</p>
          <p className="text-[12px] text-muted mt-1">It may belong to another seller, or it was deleted.</p>
          <button onClick={() => nav('/seller/dashboard')} className="mt-5 h-11 px-5 rounded-xl bg-solid text-onbrand text-[13px] font-bold">Back to dashboard</button>
        </div>
      </div>
    );
  }

  const gross = Number(stats?.sales ?? 0);
  const net = gross * (1 - PLATFORM_FEE);
  const isApproved = product.approval_status === 'approved';
  const isArchived = (product as any).approval_status === 'archived' || !product.is_active;

  return (
    <div className="min-h-screen bg-canvas nav-space desk:pb-16">
      <div className="d-page hidden items-end justify-between gap-4 px-6 pb-4 pt-8 desk:flex">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-muted">Your product</p>
          <h1 className="d-title mt-1 truncate">{product.name}</h1>
        </div>
      </div>
      <div className="bg-surface px-4 py-4 flex items-center gap-3 sticky top-0 z-30 shadow-sm desk:hidden">
        <button onClick={() => nav('/seller/dashboard')} className="w-10 h-10 rounded-full bg-surface2 flex items-center justify-center text-muted active:scale-95 transition"><ArrowLeft size={20} /></button>
        <div className="min-w-0">
          <h1 className="text-[16px] font-bold text-fg truncate">{product.name}</h1>
          <p className="text-[11px] text-muted font-medium">Your product</p>
        </div>
      </div>

      <div className="px-5 pt-5 max-w-lg mx-auto pb-8 desk:max-w-[900px] desk:px-6 desk:pt-0 desk:pb-8">
        <div className="bg-surface rounded-tile p-4 shadow-sm border border-hairline/[0.07] flex items-center gap-3 desk:p-5 desk:rounded-[20px] desk:border-edge">
          <div className="img-bed w-16 h-16 rounded-xl overflow-hidden shrink-0 flex items-center justify-center">
            {cover ? <img src={cover} alt="" className="w-full h-full object-cover object-center" /> : <Package size={22} className="text-faint" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[15px] font-bold text-fg truncate">{product.name}</p>
            <p className="text-[14px] font-extrabold text-accent mt-0.5">{birr(product.price)}</p>
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
              {isArchived ? (
                <span className="flex items-center gap-1 text-[10px] font-bold text-danger bg-danger/[var(--status-tint)] px-2 py-0.5 rounded-full"><XCircle size={10} /> Archived</span>
              ) : isApproved ? (
                <span className="flex items-center gap-1 text-[10px] font-bold text-ok bg-ok/[var(--status-tint)] px-2 py-0.5 rounded-full"><CheckCircle2 size={10} /> Approved</span>
              ) : (
                <span className="flex items-center gap-1 text-[10px] font-bold text-warn bg-warn/[var(--status-tint)] px-2 py-0.5 rounded-full"><Clock size={10} /> Pending review</span>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-2 shrink-0">
            <button onClick={copyLink} aria-label="Copy checkout link" className="w-9 h-9 rounded-full bg-surface2 text-muted flex items-center justify-center active:scale-95 transition">
              <Copy size={15} />
            </button>
            <button onClick={openEdit} aria-label="Edit product" className="w-9 h-9 rounded-full bg-accent/12 text-accent flex items-center justify-center active:scale-95 transition">
              <Pencil size={15} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 mt-4 desk:grid-cols-4 desk:gap-4 desk:mt-5">
          <div className="bg-surface rounded-tile p-4 shadow-sm border border-hairline/[0.07] desk:rounded-[20px] desk:border-edge">
            <div className="w-8 h-8 rounded-lg bg-accent/12 text-accent flex items-center justify-center mb-3"><TrendingUp size={16} /></div>
            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-1">Gross sales</p>
            <p className="text-[20px] font-extrabold text-fg">{birr(gross)}</p>
          </div>
          <div className="bg-surface rounded-tile p-4 shadow-sm border border-hairline/[0.07]">
            <div className="w-8 h-8 rounded-lg bg-ok/[var(--status-tint)] text-ok flex items-center justify-center mb-3"><Wallet size={16} /></div>
            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-1">Your earnings</p>
            <p className="text-[20px] font-extrabold text-fg">{birr(net)}</p>
          </div>
          <div className="bg-surface rounded-tile p-4 shadow-sm border border-hairline/[0.07]">
            <div className="w-8 h-8 rounded-lg bg-info/[var(--status-tint)] text-info flex items-center justify-center mb-3"><ShoppingBag size={16} /></div>
            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-1">Units sold</p>
            <p className="text-[20px] font-extrabold text-fg">{stats?.units ?? 0}</p>
          </div>
          <div className="bg-surface rounded-tile p-4 shadow-sm border border-hairline/[0.07]">
            <div className="w-8 h-8 rounded-lg bg-surface2 text-muted flex items-center justify-center mb-3"><Clock size={16} /></div>
            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-1">Last sale</p>
            <p className="text-[13px] font-extrabold text-fg mt-1">{stats?.last_sale ? new Date(stats.last_sale).toLocaleDateString() : 'No sales yet'}</p>
          </div>
        </div>

        <p className="text-[11px] text-faint mt-2">MelaSeek keeps 10% of each sale. The rest is your earnings.</p>

        {!statsReady && (
          <p className="text-[11px] text-warn mt-3">Sales detail is not available yet. The database needs the latest update.</p>
        )}
        {partial && (
          <p className="text-[11px] text-faint mt-2">These numbers cover your last 10 sales.</p>
        )}

        <h3 className="text-[14px] font-bold text-fg mt-6 mb-2">Recent sales</h3>
        {!stats?.recent?.length ? (
          <div className="bg-surface rounded-tile p-6 text-center border border-hairline/[0.07]">
            <p className="text-[13px] text-muted">No sales for this product yet.</p>
          </div>
        ) : (
          <div className="space-y-2 desk:grid desk:grid-cols-2 desk:gap-3 desk:space-y-0">
            {stats.recent.map((s) => (
              <div key={s.id} className="flex items-center justify-between bg-surface rounded-xl p-3 border border-hairline/[0.07]">
                <div>
                  <p className="text-[13px] font-bold text-fg">{birr(Number(s.unit_price) * Number(s.quantity))}</p>
                  <p className="text-[10px] text-faint mt-0.5">{new Date(s.created_at).toLocaleDateString()} · Qty {s.quantity}</p>
                </div>
                <span className="text-[10px] font-bold text-ok bg-ok/[var(--status-tint)] px-2 py-0.5 rounded-full">Paid</span>
              </div>
            ))}
          </div>
        )}

        {product.description && (
          <>
            <h3 className="text-[14px] font-bold text-fg mt-6 mb-2">Description</h3>
            <p className="text-[12px] text-muted leading-relaxed whitespace-pre-line">{product.description}</p>
          </>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim/55 backdrop-blur-sm">
          <div className="bg-surface rounded-[20px] w-full max-w-sm p-6 shadow-2xl">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-[18px] font-extrabold text-fg">Edit product</h3>
              <button onClick={() => setEditing(false)} className="w-8 h-8 rounded-full bg-surface2 flex items-center justify-center"><X size={16} /></button>
            </div>

            <label className="block text-[13px] font-bold text-fg mb-2">Name</label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full bg-surface2 border border-hairline/10 rounded-xl px-4 py-3 text-[15px] outline-none focus:border-accent mb-4"
            />

            <label className="block text-[13px] font-bold text-fg mb-2">Cover image</label>
            <div className="flex items-center gap-3 mb-2">
              <div className="img-bed w-16 h-16 rounded-xl overflow-hidden shrink-0 flex items-center justify-center">
                {newCover?.preview || cover ? (
                  <img src={newCover?.preview || cover || ''} alt="" className="w-full h-full object-cover object-center" />
                ) : (
                  <Package size={20} className="text-faint" />
                )}
              </div>
              <label className="flex-1 h-11 rounded-xl bg-surface2 border border-hairline/10 text-fg text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer">
                <ImagePlus size={15} /> Change image
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) setPickFile(f); e.target.value = ''; }}
                />
              </label>
            </div>
            <p className="text-[11px] text-faint mb-5">The product file stays the same. Only the name and the cover change.</p>

            <button
              onClick={saveEdit}
              disabled={saving}
              className="w-full bg-solid text-onbrand py-3.5 rounded-xl font-bold text-[15px] shadow-sm active:scale-95 transition disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saving ? <Loader2 className="animate-spin" size={18} /> : 'Save changes'}
            </button>
          </div>
        </div>
      )}

      {pickFile && (
        <ImageCropper
          file={pickFile}
          title="Crop cover"
          outputSize={1024}
          onCancel={() => setPickFile(null)}
          onSave={({ full, thumb }) => {
            setNewCover({ full, thumb, preview: URL.createObjectURL(full) });
            setPickFile(null);
          }}
        />
      )}
    </div>
  );
}
