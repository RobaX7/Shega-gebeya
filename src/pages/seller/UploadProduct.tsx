import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Upload, Image as ImageIcon, Loader2, CheckCircle2, ShieldAlert } from 'lucide-react';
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
  
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [disableSharing, setDisableSharing] = useState(false);
  
  const [file, setFile] = useState<File | null>(null);
  const [thumbnail, setThumbnail] = useState<File | null>(null);

  useEffect(() => {
    supabase.from('categories').select('*').eq('is_active', true).then(({ data }) => {
      setCategories(data || []);
      if (data && data.length > 0) setCategoryId(data[0].id);
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !file || !thumbnail) {
      push('Please upload both a file and a thumbnail', 'error');
      return;
    }
    setLoading(true);

    try {
      // 1. Upload File to Storage
      const fileExt = file.name.split('.').pop();
      const filePath = `${user.id}/${Date.now()}-file.${fileExt}`;
      const { error: fileError } = await supabase.storage.from('seller-files').upload(filePath, file);
      if (fileError) throw fileError;

      // 2. Upload Thumbnail to Storage
      const thumbExt = thumbnail.name.split('.').pop();
      const thumbPath = `${user.id}/${Date.now()}-thumb.${thumbExt}`;
      const { error: thumbError } = await supabase.storage.from('seller-files').upload(thumbPath, thumbnail);
      if (thumbError) throw thumbError;

      // 3. Insert Product into Database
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
        stock: 9999, // Digital products don't have physical stock limits
        is_active: true,
      });

      if (dbError) throw dbError;

      push('Product submitted for admin approval!', 'success');
      nav('/seller/dashboard');

    } catch (err: any) {
      push(err.message || 'Upload failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-24 font-outfit">
      <div className="bg-white px-4 py-4 flex items-center gap-3 sticky top-0 z-30 shadow-sm">
        <button onClick={() => nav(-1)} className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 active:scale-95 transition">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[18px] font-bold text-[#1d1d1f]">Upload Product</h1>
      </div>

      <div className="px-5 pt-6 max-w-md mx-auto">
        <form onSubmit={handleSubmit} className="space-y-5">
          
          {/* Title */}
          <div>
            <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Product Title</label>
            <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Ultimate UI Design Course" className="w-full px-4 py-3.5 bg-white border border-gray-200 rounded-[14px] outline-none focus:border-[#178a49] transition-all text-[15px]" />
          </div>

          {/* Description */}
          <div>
            <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Description</label>
            <textarea required value={description} onChange={e => setDescription(e.target.value)} rows={4} placeholder="What is included in this product?" className="w-full px-4 py-3.5 bg-white border border-gray-200 rounded-[14px] outline-none focus:border-[#178a49] transition-all text-[15px] resize-none"></textarea>
          </div>

          {/* Category & Price */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Category</label>
              <select value={categoryId} onChange={e => setCategoryId(e.target.value)} className="w-full px-4 py-3.5 bg-white border border-gray-200 rounded-[14px] outline-none focus:border-[#178a49] transition-all text-[15px] appearance-none">
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Price (ETB)</label>
              <input required type="number" min="0" value={price} onChange={e => setPrice(e.target.value)} placeholder="500" className="w-full px-4 py-3.5 bg-white border border-gray-200 rounded-[14px] outline-none focus:border-[#178a49] transition-all text-[15px]" />
            </div>
          </div>

          {/* Thumbnail Upload */}
          <div>
            <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Thumbnail Image</label>
            <div className="relative border-2 border-dashed border-gray-300 bg-white rounded-[14px] p-6 flex flex-col items-center justify-center hover:bg-gray-50 transition cursor-pointer">
              <input required type="file" accept="image/*" onChange={e => setThumbnail(e.target.files?.[0] || null)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
              <ImageIcon size={24} className="text-gray-400 mb-2" />
              <p className="text-[13px] font-semibold text-gray-600">{thumbnail ? thumbnail.name : 'Click to upload cover image'}</p>
            </div>
          </div>

          {/* File Upload */}
          <div>
            <label className="block text-[13px] font-bold text-gray-700 mb-1.5 ml-1">Product File (PDF, ZIP, etc)</label>
            <div className="relative border-2 border-dashed border-[#178a49]/40 bg-[#eef8f3] rounded-[14px] p-6 flex flex-col items-center justify-center hover:bg-[#e0f2ea] transition cursor-pointer">
              <input required type="file" onChange={e => setFile(e.target.files?.[0] || null)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
              <Upload size={24} className="text-[#178a49] mb-2" />
              <p className="text-[13px] font-semibold text-[#0a4a26]">{file ? file.name : 'Click to upload product file'}</p>
            </div>
          </div>

          {/* Disable Sharing Toggle */}
          <div className="bg-white p-4 rounded-[14px] border border-gray-200 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-red-50 text-red-500 flex items-center justify-center">
                <ShieldAlert size={16} />
              </div>
              <div>
                <p className="text-[14px] font-bold text-gray-800">Disable Sharing</p>
                <p className="text-[11px] text-gray-500 max-w-[180px]">Blocks screenshots & downloads for PDFs</p>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" checked={disableSharing} onChange={e => setDisableSharing(e.target.checked)} className="sr-only peer" />
              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#178a49]"></div>
            </label>
          </div>

          {/* Submit */}
          <button disabled={loading} type="submit" className="w-full bg-[#178a49] hover:bg-[#0f7038] text-white py-4 rounded-xl font-bold text-[16px] shadow-[0_8px_20px_-6px_rgba(23,138,73,0.5)] transition-all mt-4 disabled:opacity-60 flex items-center justify-center gap-2">
            {loading ? <Loader2 className="animate-spin" size={20} /> : 'Submit for Approval'}
          </button>
        </form>
      </div>
    </div>
  );
}
