import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Upload, Image as ImageIcon, Loader2, ShieldAlert, Store, AlertCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import type { Category } from '@/lib/types';

export default function UploadProduct() {
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();

  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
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
  const [thumbnail, setThumbnail] = useState<File | null>(null);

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

  const uploadToR2 = async (fileToUpload: File, prefix: string) => {
    const fileExt = fileToUpload.name.split('.').pop();
    const fileName = `${user?.id}/${Date.now()}-${prefix}.${fileExt}`;

    const { data: r2Data, error: r2Error } = await supabase.functions.invoke('r2-upload', {
      body: { fileName, contentType: fileToUpload.type }
    });
    
    if (r2Error || !r2Data?.uploadUrl) throw new Error('Failed to get upload URL');

    const uploadRes = await fetch(r2Data.uploadUrl, {
      method: 'PUT',
      body: fileToUpload,
      headers: { 'Content-Type': fileToUpload.type }
    });

    if (!uploadRes.ok) throw new Error('Failed to upload to R2');
    return r2Data.fileKey;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !file || !thumbnail) {
      push('Please upload both a file and a thumbnail', 'error');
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

    try {
      // Step 1: Upload File
      setUploadStatus('Uploading product file... (This may take a minute)');
      const filePath = await uploadToR2(file, 'file');

      // Step 2: Upload Thumbnail
      setUploadStatus('Uploading cover image...');
      const thumbPath = await uploadToR2(thumbnail, 'thumb');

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
        thumbnail: thumbPath,
        image_url: thumbPath, 
        is_listed: isListed, 
        stock: 9999, 
        is_active: true,
      });

      if (dbError) throw dbError;

      push('Product submitted for admin approval!', 'success');
      nav('/seller/dashboard');

    } catch (err: any) {
      push(err.message || 'Upload failed', 'error');
      setUploadStatus('');
    } finally {
      setLoading(false);
    }
  };

  if (checkingLimits) return <div className="min-h-screen flex items-center justify-center bg-[#f8fafc]"><Loader2 className="animate-spin text-[#178a49]" size={32} /></div>;

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-24 font-outfit">
      <div className="bg-white px-4 py-4 flex items-center gap-3 sticky top-0 z-30 shadow-sm">
        <button onClick={() => nav(-1)} disabled={loading} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 active:scale-95 transition disabled:opacity-50">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[18px] font-bold text-[#1d1d1f]">Upload Product</h1>
      </div>

      <div className="px-5 pt-6 max-w-md mx-auto">
        
        {limitReached ? (
          <div className="bg-red-50 border border-red-200 p-6 rounded-[20px] text-center">
            <AlertCircle className="mx-auto text-red-500 mb-3" size={32} />
            <h2 className="font-bold text-red-900 text-lg mb-2">Limit Reached</h2>
            <p className="text-sm text-red-700 mb-4">
              You have reached your maximum of {maxLimit} products. Please delete an existing product from your dashboard to upload a new one.
            </p>
            <button onClick={() => nav('/seller/dashboard')} className="bg-red-600 text-white font-bold py-3 px-6 rounded-xl w-full">
              Go to Dashboard
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Title */}
            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Product Title</label>
              <input required disabled={loading} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Ultimate UI Design Course" className="w-full px-4 py-3.5 bg-white border border-gray-200 rounded-[14px] outline-none focus:border-[#178a49] transition-all text-[15px] disabled:opacity-60" />
            </div>

            {/* Description */}
            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Description</label>
              <textarea required disabled={loading} value={description} onChange={e => setDescription(e.target.value)} rows={4} placeholder="What is included in this product?" className="w-full px-4 py-3.5 bg-white border border-gray-200 rounded-[14px] outline-none focus:border-[#178a49] transition-all text-[15px] resize-none disabled:opacity-60"></textarea>
            </div>

            {/* Category & Price */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Category</label>
                <select disabled={loading} value={categoryId} onChange={e => setCategoryId(e.target.value)} className="w-full px-4 py-3.5 bg-white border border-gray-200 rounded-[14px] outline-none focus:border-[#178a49] transition-all text-[15px] appearance-none disabled:opacity-60">
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Price (ETB)</label>
                <input required disabled={loading} type="number" min="0" value={price} onChange={e => setPrice(e.target.value)} placeholder="500" className="w-full px-4 py-3.5 bg-white border border-gray-200 rounded-[14px] outline-none focus:border-[#178a49] transition-all text-[15px] disabled:opacity-60" />
              </div>
            </div>

            {/* Thumbnail Upload */}
            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Thumbnail Image</label>
              <div className={`relative border-2 border-dashed border-gray-300 bg-white rounded-[14px] p-6 flex flex-col items-center justify-center transition ${loading ? 'opacity-50 cursor-not-allowed' : 'hover:bg-gray-50 cursor-pointer'}`}>
                <input required disabled={loading} type="file" accept="image/*" onChange={e => setThumbnail(e.target.files?.[0] || null)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed" />
                <ImageIcon size={24} className="text-gray-400 mb-2" />
                <p className="text-[13px] font-semibold text-gray-600">{thumbnail ? thumbnail.name : 'Click to upload cover image'}</p>
              </div>
            </div>

            {/* File Upload */}
            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Product File (Max 100MB)</label>
              <div className={`relative border-2 border-dashed border-[#178a49]/40 bg-[#eef8f3] rounded-[14px] p-6 flex flex-col items-center justify-center transition ${loading ? 'opacity-50 cursor-not-allowed' : 'hover:bg-[#e0f2ea] cursor-pointer'}`}>
                <input 
                  required 
                  disabled={loading}
                  type="file" 
                  accept=".pdf,.doc,.docx,.txt,.rtf,.odt,.md,.ppt,.pptx,.odp,.epub,.mobi,.azw,.azw3,.fb2,.djvu,.cbz,.cbr,.tex,.bib,.ipynb,.html,.xml" 
                  onChange={e => setFile(e.target.files?.[0] || null)} 
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed" 
                />
                <Upload size={24} className="text-[#178a49] mb-2" />
                <p className="text-[13px] font-semibold text-[#0a4a26] text-center px-4">
                  {file ? file.name : 'Click to upload PDF, Docs, or E-books'}
                </p>
              </div>
            </div>

            {/* Toggles */}
            <div className="bg-white p-4 rounded-[14px] border border-gray-200 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-green-50 text-[#178a49] flex items-center justify-center"><Store size={16} /></div>
                <div><p className="text-[14px] font-bold text-gray-800">List on Main Marketplace</p><p className="text-[11px] text-gray-500 max-w-[180px]">Turn off to create a "Link Only" product</p></div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input disabled={loading} type="checkbox" checked={isListed} onChange={e => setIsListed(e.target.checked)} className="sr-only peer" />
                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#178a49]"></div>
              </label>
            </div>

            <div className="bg-white p-4 rounded-[14px] border border-gray-200 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-red-50 text-red-500 flex items-center justify-center"><ShieldAlert size={16} /></div>
                <div><p className="text-[14px] font-bold text-gray-800">Disable Sharing</p><p className="text-[11px] text-gray-500 max-w-[180px]">Blocks screenshots & downloads for PDFs</p></div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input disabled={loading} type="checkbox" checked={disableSharing} onChange={e => setDisableSharing(e.target.checked)} className="sr-only peer" />
                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#178a49]"></div>
              </label>
            </div>

            {/* Submit Button with Dynamic Status */}
            <button disabled={loading} type="submit" className="w-full bg-[#178a49] hover:bg-[#0f7038] text-white py-4 rounded-xl font-bold text-[16px] shadow-[0_8px_20px_-6px_rgba(23,138,73,0.5)] transition-all mt-4 disabled:opacity-80 flex items-center justify-center gap-2">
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
    </div>
  );
}
