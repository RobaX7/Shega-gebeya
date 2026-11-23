import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, X, FileText, Image, DollarSign, Tag, Type, File } from 'lucide-react';
import Header from '@/components/Header';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { requireLogin } from '@/lib/requireLogin';

const CATEGORIES = [
  'Courses', 'Ebooks', 'Templates', 'Software', 
  'Music', 'Graphics', 'Documents', 'Other'
];

export default function SellerProductUpload() {
  const { user, isSeller } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  
  const [form, setForm] = useState({
    name: '',
    description: '',
    price: '',
    category: '',
    is_free: false
  });
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [productFile, setProductFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState('');

  if (!user) {
    requireLogin();
    return null;
  }
  if (!isSeller) {
    navigate('/seller/apply');
    return null;
  }

  function handleCoverChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCoverFile(file);
    const reader = new FileReader();
    reader.onloadend = () => setCoverPreview(reader.result as string);
    reader.readAsDataURL(file);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      alert('File too large. Max 50MB.');
      return;
    }
    setProductFile(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!productFile) {
      alert('Please select a product file');
      return;
    }
    if (!coverFile) {
      alert('Please select a cover image');
      return;
    }

    setUploading(true);
    setProgress('Uploading cover...');

    try {
      // Upload cover image
      const coverExt = coverFile.name.split('.').pop();
      const coverPath = `product-covers/${user.id}/${Date.now()}.${coverExt}`;
      const { error: coverError } = await supabase.storage
        .from('products')
        .upload(coverPath, coverFile);
      if (coverError) throw coverError;

      const { data: coverUrl } = supabase.storage.from('products').getPublicUrl(coverPath);

      // Upload product file
      setProgress('Uploading product file...');
      const fileExt = productFile.name.split('.').pop();
      const filePath = `digital-products/${user.id}/${Date.now()}-${form.name.replace(/\s+/g, '-').toLowerCase()}.${fileExt}`;
      const { error: fileError } = await supabase.storage
        .from('products')
        .upload(filePath, productFile);
      if (fileError) throw fileError;

      const { data: fileUrl } = supabase.storage.from('products').getPublicUrl(filePath);

      // Create product record
      setProgress('Creating product...');
      const { error: productError } = await supabase.from('products').insert({
        name: form.name,
        description: form.description,
        price: form.is_free ? 0 : parseFloat(form.price),
        category: form.category,
        image_url: coverUrl.publicUrl,
        seller_id: user.id,
        is_active: false, // pending admin approval
        status: 'pending_review'
      });

      if (productError) throw productError;

      // Create digital product record for file delivery
      const { data: newProduct } = await supabase
        .from('products')
        .select('id')
        .eq('seller_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (newProduct) {
        await supabase.from('digital_products').insert({
          product_id: newProduct.id,
          file_path: filePath,
          file_url: fileUrl.publicUrl,
          content_type: productFile.type || 'application/octet-stream',
          file_size: productFile.size
        });
      }

      alert('Product submitted for review! You will be notified once approved.');
      navigate('/seller');
    } catch (err: any) {
      console.error('Upload error:', err);
      alert('Error: ' + (err.message || 'Failed to upload'));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <Header title="Add Product" backTo="/seller" />

      <form onSubmit={handleSubmit} className="max-w-lg mx-auto px-4 py-4 space-y-4">
        {/* Cover Image */}
        <div>
          <label className="block text-sm font-medium text-ink-700 mb-1.5">Cover Image *</label>
          <div
            onClick={() => coverInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
              coverPreview ? 'border-brand-300 bg-brand-50' : 'border-gray-300 hover:border-brand-400'
            }`}
          >
            {coverPreview ? (
              <img src={coverPreview} alt="Cover" className="w-full h-40 object-cover rounded-lg" />
            ) : (
              <div className="py-6">
                <Image size={32} className="mx-auto text-ink-400 mb-2" />
                <p className="text-sm text-ink-500">Click to upload cover image</p>
              </div>
            )}
            <input
              ref={coverInputRef}
              type="file"
              accept="image/*"
              onChange={handleCoverChange}
              className="hidden"
            />
          </div>
        </div>

        {/* Name */}
        <div>
          <label className="block text-sm font-medium text-ink-700 mb-1.5">Product Name *</label>
          <div className="relative">
            <Type size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g., React Masterclass"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none"
            />
          </div>
        </div>

        {/* Description */}
        <div>
          <label className="block text-sm font-medium text-ink-700 mb-1.5">Description *</label>
          <textarea
            required
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="What's included? Who is it for?"
            className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none resize-none"
          />
        </div>

        {/* Category */}
        <div>
          <label className="block text-sm font-medium text-ink-700 mb-1.5">Category *</label>
          <div className="relative">
            <Tag size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <select
              required
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none appearance-none bg-white"
            >
              <option value="">Select category</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Price */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-sm font-medium text-ink-700">Price (Birr) *</label>
            <label className="flex items-center gap-2 text-sm text-ink-600">
              <input
                type="checkbox"
                checked={form.is_free}
                onChange={(e) => setForm({ ...form, is_free: e.target.checked, price: '' })}
                className="rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              />
              Free
            </label>
          </div>
          {!form.is_free && (
            <div className="relative">
              <DollarSign size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="number"
                required={!form.is_free}
                min="1"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="199"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 outline-none"
              />
            </div>
          )}
        </div>

        {/* Product File */}
        <div>
          <label className="block text-sm font-medium text-ink-700 mb-1.5">Product File *</label>
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-gray-300 rounded-xl p-4 text-center cursor-pointer hover:border-brand-400 transition-colors"
          >
            {productFile ? (
              <div className="flex items-center gap-3">
                <File size={24} className="text-brand-600" />
                <div className="text-left">
                  <p className="text-sm font-medium text-ink-900 truncate">{productFile.name}</p>
                  <p className="text-xs text-ink-500">{(productFile.size / 1024 / 1024).toFixed(2)} MB</p>
                </div>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setProductFile(null); }}
                  className="ml-auto p-1 hover:bg-gray-100 rounded"
                >
                  <X size={16} className="text-ink-400" />
                </button>
              </div>
            ) : (
              <div className="py-4">
                <Upload size={32} className="mx-auto text-ink-400 mb-2" />
                <p className="text-sm text-ink-500">Click to upload (PDF, ZIP, EPUB, etc.)</p>
                <p className="text-xs text-ink-400 mt-1">Max 50MB</p>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={uploading}
          className="w-full py-3 bg-brand-600 text-white rounded-xl font-semibold hover:bg-brand-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {uploading ? (
            <>
              <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              {progress}
            </>
          ) : (
            <>
              <Upload size={18} />
              Submit for Review
            </>
          )}
        </button>

        <p className="text-xs text-ink-500 text-center">
          Your product will be reviewed before going live. This usually takes 1-2 business days.
        </p>
      </form>
    </div>
  );
}