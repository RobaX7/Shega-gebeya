import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Upload, Image as ImageIcon, Loader2, ShieldAlert, Store, AlertCircle, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import type { Category } from '@/lib/types';
import ImageCropper from '@/components/ui/ImageCropper';
import { uploadBlobToR2 } from '@/lib/imageUpload';

export default function UploadProduct() {
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();

  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  // 0-100 for the upload overlay. It creeps forward while a request runs, then
  // jumps to each step ceiling, so the bar never sits still or finishes early.
  const [progress, setProgress] = useState(0);
  const [checkingLimits, setCheckingLimits] = useState(true);
  const [limitReached, setLimitReached] = useState(false);
  const [maxLimit, setMaxLimit] = useState(3);
  
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [disableSharing, setDisableSharing] = useState(false);
  const [isListed, setIsListed] = useState(true);
  
  const [file, setFile] = useState<File | null>(null);
  // The cover is normalised on save: 1024 square for the product page, 512
  // thumbnail for cards. `coverName` is only for the file-picker label.
  const [cover, setCover] = useState<{ full: Blob; thumb: Blob; name: string } | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);

  useEffect(() => {
    if (!loading) return;
    const id = setInterval(() => {
      setProgress(p => {
        // Ceiling per step: file 0-58, cover 58-86, save 86-96.
        const cap = p < 58 ? 58 : p < 86 ? 86 : 96;
        if (p >= cap) return p;
        return Math.min(cap, p + 0.5 + Math.random() * 1.6);
      });
    }, 160);
    return () => clearInterval(id);
  }, [loading]);

  useEffect(() => {
    (async () => {
      if (!user) return;
      
      const { data: cats } = await supabase.from('categories').select('*').eq('is_active', true);
      if (cats) {
        setCategories(cats);
        if (cats.length > 0) setCategoryId(cats[0].id);
      }

      const { count: prodCount } = await supabase.from('products').select('*', { count: 'exact', head: true }).eq('seller_id', user.id).eq('is_active', true);
      
      const { data: prods } = await supabase.from('products').select('id').eq('seller_id', user.id);
      const pIds = prods?.map(p => p.id) || [];
      
      let salesCount = 0;
      if (pIds.length > 0) {
        const { count } = await supabase.from('order_items').select('*', { count: 'exact', head: true }).in('product_id', pIds);
        salesCount = count || 0;
      }

      const allowedMax = salesCount > 0 ? 10 : 3;
      setMaxLimit(allowedMax);
      
      if ((prodCount || 0) >= allowedMax) {
        setLimitReached(true);
      }
      setCheckingLimits(false);
    })();
  }, [user]);

  // Returns the R2 object key. The database columns (file_url, thumbnail,
  // image_url) must hold a key, not the whole upload result.
  const uploadToR2 = async (blob: Blob, name: string, contentType: string) => {
    const safe = (name.split('/').pop() || 'file').replace(/[^A-Za-z0-9._-]/g, '') || 'file';
    const uploaded = await uploadBlobToR2(blob, `${user?.id}/${Date.now()}-${safe}`, contentType);
    return uploaded.fileKey;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !file || !cover) {
      push('Please upload both a file and a cover image', 'error');
      return;
    }

    if (file.size > 104857600) {
      push('File is too large. Maximum size is 100MB.', 'error');
      return;
    }

    const validExtensions = [
      'pdf', 'doc', 'docx', 'txt', 'rtf', 'odt', 'md', 'ppt', 'pptx', 'odp',
      'epub', 'mobi', 'azw', 'azw3', 'fb2', 'djvu', 'cbz', 'cbr',
      'tex', 'bib', 'ipynb', 'html', 'xml'
    ];

    const fileExt = file.name.split('.').pop()?.toLowerCase();
    if (!fileExt || !validExtensions.includes(fileExt)) {
      push('Invalid file type. Please upload a supported document or e-book.', 'error');
      return;
    }

    setLoading(true);
    setProgress(2);

    try {
      // Step 1: Upload File
      setUploadStatus('Uploading product file... (This may take a minute)');
      const filePath = await uploadToR2(file, file.name, file.type || 'application/octet-stream');

      // Step 2: Upload the normalised cover (512 for cards, 1024 for the page)
      setUploadStatus('Uploading cover image...');
      const [thumbKey, fullKey] = await Promise.all([
        uploadToR2(cover.thumb, 'cover-512.webp', 'image/webp'),
        uploadToR2(cover.full, 'cover-1024.webp', 'image/webp')
      ]);

      // Step 3: Save to Database
      setUploadStatus('Saving product details...');
      const { error: dbError } = await supabase.from('products').insert({
        name: title,
        description,
        price: Number(price),
        category_id: categoryId,
        seller_id: user.id,
        is_seller_product: true,
        approval_status: 'pending',
        disable_sharing: disableSharing,
        file_url: filePath,
        thumbnail: thumbKey,
        image_url: fullKey,
        images: [fullKey],
        is_listed: isListed, 
        stock: 9999, 
        is_active: true,
      });

      if (dbError) throw dbError;

      setUploadStatus('All done!');
      setProgress(100);
      await new Promise(r => setTimeout(r, 650));
      push('Product submitted for admin approval!', 'success');
      nav('/seller/dashboard');

    } catch (err: any) {
      push(err.message || 'Upload failed', 'error');
      setUploadStatus('');
      setProgress(0);
    } finally {
      setLoading(false);
    }
  };

  if (checkingLimits) return <div className="min-h-screen flex items-center justify-center bg-canvas text-fg"><Loader2 className="animate-spin text-accent" size={32} /></div>;

  const steps = [
    { label: 'Product file', at: 58 },
    { label: 'Cover image', at: 86 },
    { label: 'Save details', at: 100 },
  ];

  return (
    <div className="min-h-screen bg-canvas text-fg nav-space desk:pb-16">
      <div className="d-page hidden px-6 pb-4 pt-8 desk:block">
        <h1 className="d-title">Upload product</h1>
        <p className="mt-1.5 text-[15px] text-muted">Add a cover, a price and your file. It goes live after review.</p>
      </div>
      <div className="bg-surface px-4 py-4 flex items-center gap-3 sticky top-0 z-30 shadow-sm desk:hidden">
        <button onClick={() => nav(-1)} disabled={loading} className="w-10 h-10 rounded-full bg-surface2 flex items-center justify-center text-muted active:scale-95 transition disabled:opacity-50">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[18px] font-bold text-fg">Upload Product</h1>
      </div>

      <div className="px-5 pt-6 max-w-md mx-auto desk:max-w-[760px] desk:px-6 desk:pt-0">
        
        {limitReached ? (
          <div className="bg-danger/[var(--status-tint)] border ring-1 ring-danger/[var(--status-ring)] p-6 rounded-[20px] text-center">
            <AlertCircle className="mx-auto text-danger mb-3" size={32} />
            <h2 className="font-bold text-danger text-lg mb-2">Limit Reached</h2>
            <p className="text-sm text-danger mb-4">
              You have reached your maximum of {maxLimit} products. Please delete an existing product from your dashboard to upload a new one.
            </p>
            <button onClick={() => nav('/seller/dashboard')} className="bg-danger-solid text-onink font-bold py-3 px-6 rounded-xl w-full">
              Go to Dashboard
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Title */}
            <div>
              <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">Product Title</label>
              <input required disabled={loading} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Ultimate UI Design Course" className="w-full px-4 py-3.5 bg-surface border border-hairline/10 rounded-[14px] outline-none focus:border-accent transition-all text-[15px] disabled:opacity-60" />
            </div>

            {/* Description */}
            <div>
              <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">Description</label>
              <textarea required disabled={loading} value={description} onChange={e => setDescription(e.target.value)} rows={4} placeholder="What is included in this product?" className="w-full px-4 py-3.5 bg-surface border border-hairline/10 rounded-[14px] outline-none focus:border-accent transition-all text-[15px] resize-none disabled:opacity-60"></textarea>
            </div>

            {/* Category & Price */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">Category</label>
                <select disabled={loading} value={categoryId} onChange={e => setCategoryId(e.target.value)} className="w-full px-4 py-3.5 bg-surface border border-hairline/10 rounded-[14px] outline-none focus:border-accent transition-all text-[15px] appearance-none disabled:opacity-60">
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">Price (ETB)</label>
                <input required disabled={loading} type="number" min="0" value={price} onChange={e => setPrice(e.target.value)} placeholder="500" className="w-full px-4 py-3.5 bg-surface border border-hairline/10 rounded-[14px] outline-none focus:border-accent transition-all text-[15px] disabled:opacity-60" />
              </div>
            </div>

            {/* Thumbnail Upload */}
            <div>
              <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">Thumbnail Image</label>
              <div className={`relative border-2 border-dashed border-hairline/20 bg-surface rounded-[14px] p-6 flex flex-col items-center justify-center transition ${loading ? 'opacity-50 cursor-not-allowed' : 'hover:bg-surface2 cursor-pointer'}`}>
                <input
                  disabled={loading}
                  type="file"
                  accept="image/*"
                  onChange={e => { setCoverFile(e.target.files?.[0] || null); e.currentTarget.value = ''; }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                />
                <ImageIcon size={24} className="text-faint mb-2" />
                <p className="text-[13px] font-semibold text-muted">{cover ? cover.name : 'Choose a cover image'}</p>
                <p className="text-[11px] text-faint mt-0.5">You can crop it on the next screen</p>
              </div>
            </div>

            {coverFile && (
              <ImageCropper
                file={coverFile}
                title="Crop cover"
                outputSize={1024}
                onCancel={() => setCoverFile(null)}
                onSave={({ full, thumb }) => {
                  setCover({ full, thumb, name: coverFile.name });
                  setCoverFile(null);
                }}
              />
            )}

            {/* File Upload */}
            <div>
              <label className="block text-[13px] font-bold text-fg mb-1.5 ml-1">Product File (Max 100MB)</label>
              <div className={`relative border-2 border-dashed border-accent/40 bg-accent/10 rounded-[14px] p-6 flex flex-col items-center justify-center transition ${loading ? 'opacity-50 cursor-not-allowed' : 'hover:bg-accent/15 cursor-pointer'}`}>
                <input 
                  required 
                  disabled={loading}
                  type="file" 
                  accept=".pdf,.doc,.docx,.txt,.rtf,.odt,.md,.ppt,.pptx,.odp,.epub,.mobi,.azw,.azw3,.fb2,.djvu,.cbz,.cbr,.tex,.bib,.ipynb,.html,.xml" 
                  onChange={e => setFile(e.target.files?.[0] || null)} 
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed" 
                />
                <Upload size={24} className="text-accent mb-2" />
                <p className="text-[13px] font-semibold text-accent text-center px-4">
                  {file ? file.name : 'Click to upload PDF, Docs, or E-books'}
                </p>
              </div>
            </div>

            {/* Toggles */}
            <div className="bg-surface p-4 rounded-[14px] border border-hairline/10 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-ok/[var(--status-tint)] text-accent flex items-center justify-center"><Store size={16} /></div>
                <div><p className="text-[14px] font-bold text-fg">List on Main Marketplace</p><p className="text-[11px] text-muted max-w-[180px]">Turn off to create a "Link Only" product</p></div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input disabled={loading} type="checkbox" checked={isListed} onChange={e => setIsListed(e.target.checked)} className="sr-only peer" />
                <div className="w-11 h-6 bg-surface3 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-surface after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-surface after:border-hairline/20 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-solid"></div>
              </label>
            </div>

            <div className="bg-surface p-4 rounded-[14px] border border-hairline/10 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-danger/[var(--status-tint)] text-danger flex items-center justify-center"><ShieldAlert size={16} /></div>
                <div><p className="text-[14px] font-bold text-fg">Disable Sharing</p><p className="text-[11px] text-muted max-w-[180px]">Blocks screenshots & downloads for PDFs</p></div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input disabled={loading} type="checkbox" checked={disableSharing} onChange={e => setDisableSharing(e.target.checked)} className="sr-only peer" />
                <div className="w-11 h-6 bg-surface3 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-surface after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-surface after:border-hairline/20 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-solid"></div>
              </label>
            </div>

            {/* Submit Button with Dynamic Status */}
            <button disabled={loading} type="submit" className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-solid py-4 text-[16px] font-bold text-onbrand shadow-float transition-all hover:opacity-90 disabled:opacity-80">
              {loading ? (
                <>
                  <Loader2 className="animate-spin shrink-0" size={20} /> 
                  <span className="text-[14px]">{uploadStatus}</span>
                </>
              ) : (
                'Submit for Approval'
              )}
            </button>
          </form>
        )}
      </div>

      {/* Upload animation: a progress ring, the live step, and the file name. */}
      {loading && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-canvas/80 px-6 fade-in">
          <div
            className="w-full max-w-[320px] rounded-[28px] border border-hairline/10 bg-surface p-7 text-center shadow-float pop-in"
            role="status"
            aria-live="polite"
          >
            <div className="relative mx-auto mb-6 h-28 w-28">
              <div className="upload-glow absolute -inset-3 rounded-full bg-accent/25 blur-xl" />
              <div
                className="absolute inset-0 rounded-full transition-[background] duration-300 ease-linear"
                style={{
                  background: `conic-gradient(rgb(var(--brand)) ${progress * 3.6}deg, rgb(var(--surface-3)) ${progress * 3.6}deg)`,
                }}
              />
              <div className="absolute inset-[9px] rounded-full bg-surface" />
              <div className="upload-orbit absolute inset-0 rounded-full">
                <span className="absolute left-1/2 top-0 -ml-[4px] h-2 w-2 rounded-full bg-accent shadow-[0_0_10px_3px_rgb(var(--brand)/0.55)]" />
              </div>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="tnum text-[26px] font-extrabold tracking-tight text-fg">{Math.round(progress)}<span className="text-[15px] font-bold text-faint">%</span></span>
              </div>
            </div>

            <p className="text-[15px] font-bold text-fg">{uploadStatus || 'Starting upload…'}</p>
            <p className="mt-1 truncate text-[12px] text-muted">{file?.name}</p>

            <div className="mt-5 space-y-2 text-left">
              {steps.map((s, i) => {
                const done = progress >= s.at;
                const active = !done && (i === 0 || progress >= steps[i - 1].at);
                return (
                  <div key={s.label} className="flex items-center gap-2.5">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                        done ? 'bg-solid text-onbrand' : active ? 'bg-accent/15 text-accent' : 'bg-surface2 text-faint'
                      }`}
                    >
                      {done ? <Check size={12} strokeWidth={3} /> : active ? <Loader2 size={11} className="animate-spin" /> : <span className="h-1 w-1 rounded-full bg-current" />}
                    </span>
                    <span className={`text-[12px] font-semibold ${done ? 'text-fg' : active ? 'text-fg' : 'text-faint'}`}>{s.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
