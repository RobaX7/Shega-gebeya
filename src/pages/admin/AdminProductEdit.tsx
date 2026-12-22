import { useEffect, useState, ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import type { Category, DigitalProduct } from '@/lib/types';
import ImageCropper from '@/components/ui/ImageCropper';
import { validateImageFile } from '@/lib/image';

export default function AdminProductEdit() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const nav = useNavigate();
  const { push } = useToast();
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    name: '',
    description: '',
    price: 0,
    compare_at_price: '' as number | '',
    category_id: '',
    stock: 0,
    validity_days: '' as number | '',
    brand: '',
    sku: '',
    thumbnail: '',
    image: '',
    is_active: true,
    is_featured: false,
    requires_email: false,
    requires_phone: false,
    requires_telegram: false,
    requires_account_id: false,
    account_id_label: ''
  });
  const [digital, setDigital] = useState<DigitalProduct[]>([]);
  const [saving, setSaving] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);

  useEffect(() => {
    supabase.from('categories').select('*').order('position').then(({ data }) => setCategories(data ?? []));
    if (!isNew && id) {
      supabase.from('products').select('*').eq('id', id).maybeSingle().then(({ data }) => {
        if (data) {
          setForm({
            name: data.name,
            description: data.description,
            price: Number(data.price),
            compare_at_price: data.compare_at_price ?? '',
            category_id: data.category_id ?? '',
            stock: data.stock,
            validity_days: data.validity_days ?? '',
            brand: data.brand ?? '',
            sku: data.sku ?? '',
            thumbnail: data.thumbnail ?? '',
            image: Array.isArray(data.images) && data.images[0] ? String(data.images[0]) : (data.thumbnail ?? ''),
            is_active: data.is_active,
            is_featured: data.is_featured,
            requires_email: !!data.requires_email,
            requires_phone: !!data.requires_phone,
            requires_telegram: !!data.requires_telegram,
            requires_account_id: !!data.requires_account_id,
            account_id_label: data.account_id_label ?? ''
          });
        }
      });
      supabase.from('digital_products').select('*').eq('product_id', id).then(({ data }) => setDigital(data ?? []));
    }
  }, [id, isNew]);

  /**
   * Product covers always leave here square: the crop screen has already
   * emitted a 1024 master and its 512 thumbnail, so the cards and the product
   * page show the same framing everywhere.
   */
  const uploadSquare = async (full: Blob, thumb: Blob) => {
    const id = crypto.randomUUID();
    const fullPath = `products/${id}.webp`;
    const thumbPath = `products/${id}-512.webp`;

    const [a, b] = await Promise.all([
      supabase.storage.from('product-images').upload(fullPath, full, { upsert: false, contentType: 'image/webp' }),
      supabase.storage.from('product-images').upload(thumbPath, thumb, { upsert: false, contentType: 'image/webp' })
    ]);
    if (a.error || b.error) {
      push(a.error?.message || b.error?.message || 'Upload failed', 'error');
      return null;
    }

    return {
      full: supabase.storage.from('product-images').getPublicUrl(fullPath).data.publicUrl,
      thumb: supabase.storage.from('product-images').getPublicUrl(thumbPath).data.publicUrl
    };
  };

  /** Clears the cover everywhere it is stored, including the bucket. */
  const removeCover = async () => {
    if (!form.thumbnail && !form.image) return;
    if (!confirm('Delete this product image? Save afterwards to apply.')) return;
    const paths = [form.image, form.thumbnail]
      .map((u) => u?.split('/product-images/')[1]?.split('?')[0])
      .filter((p): p is string => !!p);
    if (paths.length) await supabase.storage.from('product-images').remove(paths);
    setForm((f) => ({ ...f, thumbnail: '', image: '' }));
    push('Image deleted — remember to save', 'success');
  };

  const save = async () => {
    setSaving(true);
    const payload = {
      name: form.name,
      description: form.description,
      price: Number(form.price),
      compare_at_price: form.compare_at_price === '' ? null : Number(form.compare_at_price),
      category_id: form.category_id || null,
      stock: Number(form.stock),
      validity_days: form.validity_days === '' ? null : Number(form.validity_days),
      brand: form.brand || null,
      sku: form.sku || null,
      thumbnail: form.thumbnail || null,
      images: form.image ? [form.image] : (form.thumbnail ? [form.thumbnail] : []),
      is_active: form.is_active,
      is_featured: form.is_featured,
      requires_email: form.requires_email,
      requires_phone: form.requires_phone,
      requires_telegram: form.requires_telegram,
      requires_account_id: form.requires_account_id,
      account_id_label: form.requires_account_id ? (form.account_id_label || 'Account ID') : null
    };
    // Home lists a product only when is_listed is true. Admin-made products
    // were saved with is_listed = null and never showed in the store.
    const insertPayload = { ...payload, is_listed: true };

    let pid = id;
    if (isNew) {
      const { data, error } = await supabase.from('products').insert(insertPayload).select('*').single();
      if (error) { push(error.message, 'error'); setSaving(false); return; }
      pid = data.id;
    } else {
      const { error } = await supabase.from('products').update(payload).eq('id', id);
      if (error) { push(error.message, 'error'); setSaving(false); return; }
    }

    push('Saved', 'success');
    setSaving(false);
    if (isNew && pid) nav(`/admin/products/${pid}`, { replace: true });
  };

  const addDigital = async (type: DigitalProduct['content_type']) => {
    if (!id || isNew) { push('Save the product first', 'error'); return; }
    await supabase.from('digital_products').insert({ product_id: id, content_type: type, content: '' });
    const { data } = await supabase.from('digital_products').select('*').eq('product_id', id);
    setDigital(data ?? []);
  };

  const updateDigitalContent = async (dpId: string, content: string) => {
    await supabase.from('digital_products').update({ content }).eq('id', dpId);
  };

  const uploadDigitalFile = async (dpId: string, file: File) => {
    const path = `${id}/${crypto.randomUUID()}-${file.name}`;
    const { error } = await supabase.storage.from('digital-files').upload(path, file);
    if (error) { push(error.message, 'error'); return; }
    await supabase.from('digital_products').update({ storage_path: path }).eq('id', dpId);
    push('File uploaded', 'success');
  };

  return (
    <div className="space-y-3">
      <h2 className="font-bold">{isNew ? 'New product' : 'Edit product'}</h2>

      <div className="bg-white rounded-2xl p-4 shadow-card space-y-3">
        <Field label="Name">
          <input className="inp" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Description">
          <textarea rows={4} className="inp" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Price (ETB)">
            <input type="number" className="inp" value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} />
          </Field>
          <Field label="Compare at">
            <input type="number" className="inp" value={form.compare_at_price} onChange={(e) => setForm({ ...form, compare_at_price: e.target.value === '' ? '' : Number(e.target.value) })} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Stock">
            <input type="number" className="inp" value={form.stock} onChange={(e) => setForm({ ...form, stock: Number(e.target.value) })} />
          </Field>
          <Field label="Category">
            <select className="inp" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
              <option value="">—</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>

        <Field label="Validity (days)">
          <input
            type="number"
            className="inp"
            placeholder="Leave empty for lifetime access"
            value={form.validity_days}
            onChange={(e) => setForm({ ...form, validity_days: e.target.value === '' ? '' : Number(e.target.value) })}
          />
          <p className="text-[11px] text-ink-500 mt-1">
            e.g. 30 for a 1-month subscription, 365 for a year. Empty = never expires.
          </p>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Brand">
            <input className="inp" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
          </Field>
          <Field label="SKU">
            <input className="inp" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
          </Field>
        </div>

        <Field label="Cover image">
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.currentTarget.value = '';
              if (!f) return;
              const invalid = validateImageFile(f);
              if (invalid) { push(invalid, 'error'); return; }
              setCropFile(f);
            }}
          />
          <p className="text-[11px] text-ink-500 mt-1">
            You will crop it to a square (1024 + 512). The original file is kept.
          </p>
          {form.thumbnail && (
            <div className="mt-2 flex items-center gap-2">
              <img src={form.thumbnail} className="h-24 w-24 rounded-xl bg-ink-100 object-contain" alt="" />
              <button
                type="button"
                onClick={removeCover}
                className="h-8 px-2.5 rounded-lg bg-red-50 text-red-600 text-[11px] font-semibold"
              >
                Delete image
              </button>
            </div>
          )}
        </Field>

        {cropFile && (
          <ImageCropper
            file={cropFile}
            title="Crop cover"
            outputSize={1024}
            onCancel={() => setCropFile(null)}
            onSave={async ({ full, thumb }) => {
              const urls = await uploadSquare(full, thumb);
              if (urls) setForm((f) => ({ ...f, thumbnail: urls.thumb, image: urls.full }));
              setCropFile(null);
            }}
          />
        )}

        <div className="flex items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.is_featured} onChange={(e) => setForm({ ...form, is_featured: e.target.checked })} /> Hot deals
          </label>
        </div>
      </div>

      {/* Delivery info requirements */}
      <div className="bg-white rounded-2xl p-4 shadow-card">
        <p className="font-bold text-sm">Delivery info to collect at checkout</p>
        <p className="text-[11px] text-ink-500 mt-1">
          Buyers will be asked for these before paying. Only check what's needed.
        </p>
        <div className="mt-3 space-y-2">
          <Check label="Email" value={form.requires_email} onChange={(v) => setForm({ ...form, requires_email: v })} />
          <Check label="Phone number" value={form.requires_phone} onChange={(v) => setForm({ ...form, requires_phone: v })} />
          <Check label="Telegram username" value={form.requires_telegram} onChange={(v) => setForm({ ...form, requires_telegram: v })} />
          <Check label="Custom account ID" value={form.requires_account_id} onChange={(v) => setForm({ ...form, requires_account_id: v })} />
          {form.requires_account_id && (
            <div className="pl-6">
              <input
                placeholder="What to call it, e.g. Game UID / Netflix email"
                className="inp"
                value={form.account_id_label}
                onChange={(e) => setForm({ ...form, account_id_label: e.target.value })}
              />
            </div>
          )}
        </div>
      </div>

      {/* Digital content */}
      {!isNew && (
        <div className="bg-white rounded-2xl p-4 shadow-card">
          <p className="font-bold text-sm">Digital content</p>
          <p className="text-[11px] text-ink-500 mt-1">
            What buyers receive after payment. Add a license key, download link, or file.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(['license_key', 'activation_code', 'text', 'link', 'credentials', 'file'] as const).map((t) => (
              <button
                key={t}
                onClick={() => addDigital(t)}
                className="px-2 py-1 rounded-full bg-ink-900/5 text-[11px] font-medium"
              >
                + {t.replace('_', ' ')}
              </button>
            ))}
          </div>
          <div className="mt-3 space-y-2">
            {digital.map((d) => (
              <div key={d.id} className="bg-ink-900/5 rounded-xl p-3">
                <p className="text-[11px] font-bold uppercase">{d.content_type.replace('_', ' ')}</p>
                {d.content_type === 'file' ? (
                  <>
                    <input
                      type="file"
                      className="mt-2 text-xs"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadDigitalFile(d.id, f);
                      }}
                    />
                    {d.storage_path && (
                      <p className="text-[11px] text-ink-500 mt-1">📎 {d.storage_path.split('/').pop()}</p>
                    )}
                  </>
                ) : (
                  <textarea
                    defaultValue={d.content ?? ''}
                    placeholder="Payload — license key, URL, text, credentials…"
                    rows={2}
                    className="mt-2 w-full p-2 rounded-lg bg-white text-xs font-mono"
                    onBlur={(e) => updateDigitalContent(d.id, e.target.value)}
                  />
                )}
              </div>
            ))}
            {digital.length === 0 && (
              <p className="text-[11px] text-ink-500 text-center py-2">
                No digital content yet. Add one above.
              </p>
            )}
          </div>
        </div>
      )}

      <button
        disabled={saving}
        onClick={save}
        className="w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold disabled:opacity-60"
      >
        {saving ? 'Saving…' : 'Save product'}
      </button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-ink-700">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
