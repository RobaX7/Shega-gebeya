import { useEffect, useState } from 'react';
import {
  Camera, Loader2, Trash2, ArrowUp, ArrowDown, Eye, EyeOff, Video, X,
  LayoutGrid, GalleryHorizontalEnd, Pencil, Package, Check, Search, FolderOpen, Folder
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Category, Product } from '@/lib/types';
import { useToast } from '@/context/ToastContext';

type CategoryFull = Category & {
  parent_id: string | null;
  video_url?: string | null;
  display_mode?: 'grid' | 'carousel' | null;
  cover_mode?: 'image' | 'video' | null;
};

function activeCover(c: CategoryFull): { type: 'video' | 'image' | null; url: string | null } {
  const mode = c.cover_mode ?? 'video';
  if (mode === 'video' && c.video_url) return { type: 'video', url: c.video_url };
  if (mode === 'image' && c.image_url) return { type: 'image', url: c.image_url };
  if (c.video_url) return { type: 'video', url: c.video_url };
  if (c.image_url) return { type: 'image', url: c.image_url };
  return { type: null, url: null };
}

export default function AdminCategories() {
  const [rows, setRows] = useState<CategoryFull[]>([]);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState<string>('');
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [videoUploadingId, setVideoUploadingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [productsModalCat, setProductsModalCat] = useState<CategoryFull | null>(null);
  const { push } = useToast();

  const load = () =>
    supabase
      .from('categories')
      .select('*')
      .order('position')
      .then(({ data }) => setRows((data as CategoryFull[]) ?? []));

  useEffect(() => {
    load();
  }, []);

  const add = async () => {
    if (!name.trim()) return;
    const slug = name.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + Math.random().toString(36).substring(2, 5);
    
    const { error } = await supabase
      .from('categories')
      .insert({
        name,
        slug,
        parent_id: parentId || null,
        position: parentId ? rows.filter(r => r.parent_id === parentId).length : rows.filter(r => !r.parent_id).length
      });
      
    if (error) return push(error.message, 'error');
    setName('');
    load();
  };

  const startRename = (c: CategoryFull) => {
    setEditingId(c.id);
    setEditName(c.name);
  };

  const saveRename = async (c: CategoryFull) => {
    const trimmed = editName.trim();
    if (!trimmed || trimmed === c.name) {
      setEditingId(null);
      return;
    }
    const slug = trimmed.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + Math.random().toString(36).substring(2, 5);
    const { error } = await supabase.from('categories').update({ name: trimmed, slug }).eq('id', c.id);
    if (error) return push(error.message, 'error');
    push('Renamed', 'success');
    setEditingId(null);
    load();
  };

  const uploadImage = async (c: CategoryFull, file: File) => {
    setUploadingId(c.id);
    const ext = file.name.split('.').pop() || 'png';
    const path = `${c.id}/cover-${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await supabase.storage.from('category-images').upload(path, file, { upsert: false, cacheControl: '3600' });
    if (upErr) { setUploadingId(null); return push(upErr.message, 'error'); }
    const { data: pub } = supabase.storage.from('category-images').getPublicUrl(path);
    const url = pub.publicUrl;
    
    if (c.image_url) {
      const oldPath = c.image_url.split('/category-images/')[1];
      if (oldPath) await supabase.storage.from('category-images').remove([oldPath]);
    }
    
    const { error: updErr } = await supabase.from('categories').update({ image_url: url }).eq('id', c.id);
    setUploadingId(null);
    if (updErr) return push(updErr.message, 'error');
    push('Cover image updated', 'success');
    load();
  };

  const uploadVideo = async (c: CategoryFull, file: File) => {
    if (file.size > 5 * 1024 * 1024) return push('Video too big. Keep it under 5 MB', 'error');
    setVideoUploadingId(c.id);
    const ext = file.name.split('.').pop() || 'mp4';
    const path = `${c.id}/video-${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await supabase.storage.from('category-images').upload(path, file, { upsert: false, cacheControl: '3600', contentType: file.type });
    if (upErr) { setVideoUploadingId(null); return push(upErr.message, 'error'); }
    const { data: pub } = supabase.storage.from('category-images').getPublicUrl(path);
    const url = pub.publicUrl;
    
    if (c.video_url) {
      const oldPath = c.video_url.split('/category-images/')[1];
      if (oldPath) await supabase.storage.from('category-images').remove([oldPath]);
    }
    
    const { error: updErr } = await supabase.from('categories').update({ video_url: url }).eq('id', c.id);
    setVideoUploadingId(null);
    if (updErr) return push(updErr.message, 'error');
    push('Category video updated', 'success');
    load();
  };

  /** Drop the file in storage too, so the bucket does not collect orphans. */
  const removeStored = async (url: string | null | undefined) => {
    const path = url?.split('/category-images/')[1]?.split('?')[0];
    if (path) await supabase.storage.from('category-images').remove([path]);
  };

  const removeImage = async (c: CategoryFull) => {
    if (!confirm(`Delete the cover image of ${c.name}?`)) return;
    setUploadingId(c.id);
    const { error } = await supabase.from('categories').update({ image_url: null }).eq('id', c.id);
    if (error) { setUploadingId(null); return push(error.message, 'error'); }
    await removeStored(c.image_url);
    setUploadingId(null);
    push('Image deleted', 'success');
    load();
  };

  const removeVideo = async (c: CategoryFull) => {
    if (!confirm(`Delete the cover video of ${c.name}?`)) return;
    setVideoUploadingId(c.id);
    const { error } = await supabase.from('categories').update({ video_url: null }).eq('id', c.id);
    if (error) { setVideoUploadingId(null); return push(error.message, 'error'); }
    await removeStored(c.video_url);
    setVideoUploadingId(null);
    push('Video deleted', 'success');
    load();
  };

  const toggleCover = async (c: CategoryFull) => {
    const next = (c.cover_mode ?? 'video') === 'video' ? 'image' : 'video';
    if (next === 'video' && !c.video_url) return push('Upload a video first', 'error');
    if (next === 'image' && !c.image_url) return push('Upload an image first', 'error');
    await supabase.from('categories').update({ cover_mode: next }).eq('id', c.id);
    push(`Cover: ${next}`, 'success');
    load();
  };

  const toggleMode = async (c: CategoryFull) => {
    const next = c.display_mode === 'carousel' ? 'grid' : 'carousel';
    await supabase.from('categories').update({ display_mode: next }).eq('id', c.id);
    push(`Layout: ${next}`, 'success');
    load();
  };

  const toggle = async (c: CategoryFull) => {
    await supabase.from('categories').update({ is_active: !c.is_active }).eq('id', c.id);
    load();
  };

  const move = async (c: CategoryFull, dir: -1 | 1) => {
    const siblings = rows.filter(r => r.parent_id === c.parent_id).sort((a,b) => a.position - b.position);
    const idx = siblings.findIndex(r => r.id === c.id);
    const target = siblings[idx + dir];
    if (!target) return;
    
    await supabase.from('categories').update({ position: target.position }).eq('id', c.id);
    await supabase.from('categories').update({ position: c.position }).eq('id', target.id);
    load();
  };

  const del = async (c: CategoryFull) => {
    if (!confirm(`Delete ${c.name}? Products inside will become Uncategorized.`)) return;
    if (c.image_url) {
      const oldPath = c.image_url.split('/category-images/')[1];
      if (oldPath) await supabase.storage.from('category-images').remove([oldPath]);
    }
    if (c.video_url) {
      const oldPath = c.video_url.split('/category-images/')[1];
      if (oldPath) await supabase.storage.from('category-images').remove([oldPath]);
    }
    const { error } = await supabase.from('categories').delete().eq('id', c.id);
    if (error) {
      push(error.message, 'error');
    } else {
      push('Category deleted', 'success');
      load();
    }
  };

  const renderCategoryCard = (c: CategoryFull, isChild: boolean = false) => {
    const cover = activeCover(c);
    const isEditing = editingId === c.id;
    const hasBoth = !!c.video_url && !!c.image_url;
    const childrenCount = rows.filter(r => r.parent_id === c.id).length;

    return (
      <div key={c.id} className={`bg-white rounded-2xl p-3 shadow-card ${isChild ? 'ml-3 border-l-2 border-brand-500 mt-2 bg-brand-50/20' : 'mt-3'}`}>
        <div className="flex items-start gap-3">
          {/* Cover Image / Video */}
          <div className="relative w-16 h-16 rounded-xl bg-ink-900/5 overflow-hidden shrink-0">
            {cover.type === 'video' && cover.url ? (
              <video src={cover.url} autoPlay muted loop playsInline className="w-full h-full object-cover" />
            ) : cover.type === 'image' && cover.url ? (
              <img src={cover.url} alt={c.name} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-ink-300">
                {isChild ? <Folder size={20} /> : <FolderOpen size={20} />}
              </div>
            )}
            {(uploadingId === c.id || videoUploadingId === c.id) && (
              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                <Loader2 size={18} className="text-white animate-spin" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            {/* Name / Rename Input */}
            {isEditing ? (
              <div className="flex items-center gap-1.5">
                <input autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveRename(c)} className="flex-1 h-8 px-2 rounded-lg border border-brand-500 text-sm" />
                <button onClick={() => saveRename(c)} className="w-8 h-8 rounded-lg bg-brand-600 text-white flex items-center justify-center"><Check size={14} /></button>
                <button onClick={() => setEditingId(null)} className="w-8 h-8 rounded-lg bg-ink-900/5 flex items-center justify-center"><X size={14} /></button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                {isChild && <Folder size={12} className="text-brand-500" />}
                <p className="font-semibold text-sm truncate">{c.name}</p>
                <button onClick={() => startRename(c)} className="p-1 rounded-md text-ink-400 active:bg-ink-900/5"><Pencil size={11} /></button>
              </div>
            )}
            
            <p className="text-[11px] text-ink-500 truncate mt-0.5">{c.slug} · pos {c.position}</p>

            <div className="mt-1 flex items-center gap-1.5 flex-wrap">
              <span className={`inline-block text-[10px] px-1.5 py-0.5 rounded-full font-bold ${c.is_active ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-700'}`}>{c.is_active ? 'active' : 'disabled'}</span>
              {!isChild && <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-ink-900/5">{childrenCount} folders</span>}
            </div>

            {/* Action Buttons */}
            <div className="mt-3 flex items-center gap-1.5 flex-wrap">
              <label className="h-7 px-2 rounded-lg bg-ink-900/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer">
                <Camera size={11} /> {c.image_url ? 'Replace img' : 'Image'}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadImage(c, f); e.target.value = ''; }} />
              </label>
              <label className="h-7 px-2 rounded-lg bg-brand-50 text-brand-700 text-[10px] font-semibold flex items-center gap-1 cursor-pointer">
                <Video size={11} /> {c.video_url ? 'Replace vid' : 'Video'}
                <input type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadVideo(c, f); e.target.value = ''; }} />
              </label>
              {c.image_url && (
                <button onClick={() => removeImage(c)} className="h-7 px-2 rounded-lg bg-red-50 text-red-600 text-[10px] font-semibold flex items-center gap-1">
                  <Trash2 size={11} /> Remove img
                </button>
              )}
              {c.video_url && (
                <button onClick={() => removeVideo(c)} className="h-7 px-2 rounded-lg bg-red-50 text-red-600 text-[10px] font-semibold flex items-center gap-1">
                  <Trash2 size={11} /> Remove vid
                </button>
              )}
              {hasBoth && (
                <button onClick={() => toggleCover(c)} className="h-7 px-2 rounded-lg bg-amber-100 text-amber-700 text-[10px] font-semibold flex items-center gap-1">
                  Use {cover.type === 'video' ? 'image' : 'video'}
                </button>
              )}
              <button onClick={() => toggleMode(c)} className={`h-7 px-2 rounded-lg text-[10px] font-semibold flex items-center gap-1 ${c.display_mode === 'carousel' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                {c.display_mode === 'carousel' ? <GalleryHorizontalEnd size={11} /> : <LayoutGrid size={11} />}
                {c.display_mode === 'carousel' ? 'Carousel' : 'Grid'}
              </button>
              <button onClick={() => setProductsModalCat(c)} className="h-7 px-2 rounded-lg bg-emerald-100 text-emerald-700 text-[10px] font-semibold flex items-center gap-1">
                <Package size={11} /> Products
              </button>
            </div>
          </div>

          {/* Reorder & Toggle Buttons */}
          <div className="flex flex-col gap-1.5 shrink-0">
            <div className="flex gap-1 justify-end">
              <button onClick={() => move(c, -1)} className="p-1.5 rounded-lg bg-ink-900/5"><ArrowUp size={12} /></button>
              <button onClick={() => move(c, 1)} className="p-1.5 rounded-lg bg-ink-900/5"><ArrowDown size={12} /></button>
            </div>
            <div className="flex flex-col gap-1.5 mt-1">
              <button onClick={() => toggle(c)} className="h-7 px-2 rounded-lg bg-ink-900/5 text-[10px] font-semibold flex items-center gap-1 justify-center">
                {c.is_active ? <><EyeOff size={12} /> Hide</> : <><Eye size={12} /> Show</>}
              </button>
              <button onClick={() => del(c)} className="h-7 px-2 rounded-lg bg-red-50 text-red-600 text-[10px] font-semibold flex items-center gap-1 justify-center hover:bg-red-100 transition">
                <Trash2 size={12} /> Delete
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const topLevel = rows.filter(r => !r.parent_id);

  return (
    <div>
      <h2 className="font-bold">Categories & Folders</h2>
      <p className="text-[11px] text-ink-500 mt-1">Manage main categories (e.g. Games) and the folders inside them (e.g. eFootball).</p>

      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card space-y-3">
        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">Add New</span>
          <select value={parentId} onChange={(e) => setParentId(e.target.value)} className="w-full h-10 px-3 mb-2 rounded-xl border border-ink-900/10 text-sm bg-white outline-none">
            <option value="">Create as Main Category</option>
            {topLevel.map(c => <option key={c.id} value={c.id}>Create inside: {c.name}</option>)}
          </select>
        </label>
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (e.g. Games or eFootball)" className="flex-1 h-10 px-3 rounded-xl border border-ink-900/10 text-sm" onKeyDown={(e) => e.key === 'Enter' && add()} />
          <button onClick={add} className="h-10 px-4 rounded-xl bg-brand-600 text-white text-sm font-semibold">Add</button>
        </div>
      </div>

      <div className="mt-4 space-y-4">
        {topLevel.map(parent => {
          const children = rows.filter(r => r.parent_id === parent.id);
          return (
            <div key={parent.id} className="bg-ink-900/[0.02] rounded-3xl p-3 border border-ink-900/[0.05]">
              {renderCategoryCard(parent)}
              
              {children.length > 0 && (
                <div className="mt-2 space-y-2">
                  {children.map(child => renderCategoryCard(child, true))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {productsModalCat && (
        <ProductsModal category={productsModalCat} onClose={() => setProductsModalCat(null)} onSaved={() => { setProductsModalCat(null); load(); }} />
      )}
    </div>
  );
}

function ProductsModal({ category, onClose, onSaved }: { category: CategoryFull; onClose: () => void; onSaved: () => void; }) {
  const { push } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [initial, setInitial] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data } = await supabase.from('products').select('*').order('created_at', { ascending: false }).limit(500);
      const list = (data as Product[]) ?? [];
      setProducts(list);
      const inCat = new Set<string>(list.filter((p) => p.category_id === category.id).map((p) => p.id));
      setSelected(new Set(inCat));
      setInitial(new Set(inCat));
      setLoading(false);
    })();
  }, [category.id]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const save = async () => {
    setSaving(true);
    const toAdd: string[] = [];
    const toRemove: string[] = [];
    for (const id of selected) if (!initial.has(id)) toAdd.push(id);
    for (const id of initial) if (!selected.has(id)) toRemove.push(id);

    if (toAdd.length > 0) {
      const { error } = await supabase.from('products').update({ category_id: category.id }).in('id', toAdd);
      if (error) { setSaving(false); return push(error.message, 'error'); }
    }
    if (toRemove.length > 0) {
      const { error } = await supabase.from('products').update({ category_id: null }).in('id', toRemove);
      if (error) { setSaving(false); return push(error.message, 'error'); }
    }
    setSaving(false);
    push(`Updated ${category.name}`, 'success');
    onSaved();
  };

  const filtered = products.filter((p) => !search.trim() || p.name.toLowerCase().includes(search.toLowerCase()) || (p.brand ?? '').toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-ink-900/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-ink-900/[0.06] flex items-center gap-3">
          <Package size={16} className="text-emerald-600" />
          <div className="flex-1 min-w-0">
            <h3 className="font-bold text-sm truncate">Products in {category.name}</h3>
            <p className="text-[11px] text-ink-500">{selected.size} selected</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-ink-900/5 flex items-center justify-center"><X size={14} /></button>
        </div>
        <div className="px-4 py-3 border-b border-ink-900/[0.06]">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products…" className="w-full h-10 pl-9 pr-3 rounded-xl bg-ink-900/5 text-sm outline-none" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-2">
          {loading ? (
            <div className="py-8 text-center text-xs text-ink-500">Loading…</div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-500">No products found.</div>
          ) : (
            filtered.map((p) => {
              const isSelected = selected.has(p.id);
              return (
                <button key={p.id} onClick={() => toggle(p.id)} className={`w-full flex items-center gap-3 p-2.5 rounded-xl mb-1 text-left transition ${isSelected ? 'bg-brand-50' : 'active:bg-ink-900/[0.03]'}`}>
                  <div className={`w-5 h-5 rounded-md border-2 shrink-0 flex items-center justify-center ${isSelected ? 'bg-brand-500 border-brand-500' : 'border-ink-900/20'}`}>
                    {isSelected && <Check size={12} className="text-white" strokeWidth={3} />}
                  </div>
                  <div className="w-10 h-10 rounded-lg bg-ink-900/5 overflow-hidden shrink-0">
                    {p.thumbnail && <img src={p.thumbnail} alt="" className="w-full h-full object-cover" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold truncate">{p.name}</p>
                    <p className="text-[11px] text-ink-500 truncate">{p.category_id === category.id ? 'In this category' : p.category_id ? 'In another category' : 'Uncategorized'}</p>
                  </div>
                </button>
              );
            })
          )}
        </div>
        <div className="px-4 py-3 border-t border-ink-900/[0.06] flex gap-2">
          <button onClick={onClose} className="flex-1 h-11 rounded-xl bg-ink-900/5 text-ink-900 font-semibold text-sm">Cancel</button>
          <button disabled={saving} onClick={save} className="flex-1 h-11 rounded-xl bg-brand-600 text-white font-semibold text-sm flex items-center justify-center gap-1.5 disabled:opacity-60">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
