import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown, ArrowUp, Check, Eye, EyeOff, Image as ImageIcon, Info,
  Loader2, RotateCcw, Trash2, Upload
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { uploadBlobToR2 } from '@/lib/imageUpload';
import { resolveMediaUrl } from '@/lib/media';
import {
  DEFAULT_DESKTOP_IMAGE, DEFAULT_MOBILE_SLIDES, clearHeroSlidesCache, heroTableMissing,
  type HeroPlacement, type HeroSlideRow
} from '@/lib/heroes';
import { cn } from '@/lib/utils';

const SETUP_SQL = `-- Run this once in Supabase → SQL Editor
create table if not exists hero_slides (
  id uuid primary key default gen_random_uuid(),
  placement text not null default 'mobile' check (placement in ('mobile','desktop')),
  image text not null,
  link text not null default '/',
  label text not null default '',
  position int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_hero_slides_placement on hero_slides(placement, position);
alter table hero_slides enable row level security;
drop policy if exists hero_slides_read on hero_slides;
create policy hero_slides_read on hero_slides for select using (is_active = true or is_admin(auth.uid()));
drop policy if exists hero_slides_admin on hero_slides;
create policy hero_slides_admin on hero_slides for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));
drop trigger if exists trg_hero_slides_updated on hero_slides;
create trigger trg_hero_slides_updated before update on hero_slides for each row execute function set_updated_at();`;

/** A stored R2 key or https URL, resolved to a picture. Local paths pass straight through. */
function HeroPreview({ src, className }: { src: string | null | undefined; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (!src) return;
    if (src.startsWith('/')) {
      setUrl(src);
      return;
    }
    resolveMediaUrl(src).then((u) => {
      if (alive) setUrl(u);
    });
    return () => { alive = false; };
  }, [src]);

  return (
    <div className={cn('overflow-hidden bg-ink-900/5', className)}>
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        <div className="h-full w-full animate-pulse bg-ink-900/5" />
      )}
    </div>
  );
}

export default function AdminHeroes() {
  const { push } = useToast();
  const [rows, setRows] = useState<HeroSlideRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    // The admin just viewed or changed the rows: the home page must not reuse
    // the old set on its next visit.
    clearHeroSlidesCache();
    setLoading(true);
    const { data, error } = await supabase
      .from('hero_slides')
      .select('id, placement, image, link, label, position, is_active')
      .order('position', { ascending: true });
    if (heroTableMissing(error)) {
      setMissing(true);
      setRows([]);
      setLoading(false);
      return;
    }
    if (error) push(error.message, 'error');
    setMissing(false);
    setRows((data as HeroSlideRow[]) ?? []);
    setLoading(false);
  }, [push]);

  useEffect(() => {
    load();
  }, [load]);

  const mobileRows = rows.filter((r) => r.placement === 'mobile');
  const activeMobile = mobileRows.filter((r) => r.is_active);
  const desktopRow = rows.find((r) => r.placement === 'desktop');

  const upload = async (
    file: File,
    target: { placement: HeroPlacement; rowId?: string }
  ) => {
    if (!file.type.startsWith('image/')) {
      push('Choose an image file (JPG, PNG or WebP).', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      push('That image is larger than 10 MB. Choose a smaller one.', 'error');
      return;
    }

    const key = target.rowId ?? target.placement;
    setBusy(key);
    try {
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
      const res = await uploadBlobToR2(
        file,
        `heroes/${target.placement}-${crypto.randomUUID()}.${ext}`,
        file.type
      );
      const ref = res.publicUrl ?? res.fileKey;

      if (target.placement === 'desktop') {
        const { error } = desktopRow
          ? await supabase.from('hero_slides').update({ image: ref, is_active: true }).eq('id', desktopRow.id)
          : await supabase.from('hero_slides').insert({
              placement: 'desktop', image: ref, link: '', label: '', position: 0, is_active: true
            });
        if (error) throw error;
        push(desktopRow ? 'Desktop hero image updated' : 'Desktop hero image added', 'success');
      } else if (target.rowId) {
        const { error } = await supabase
          .from('hero_slides')
          .update({ image: ref, is_active: true })
          .eq('id', target.rowId);
        if (error) throw error;
        push('Slide image updated', 'success');
      } else {
        const nextPos = Math.max(-1, ...mobileRows.map((r) => r.position)) + 1;
        const { error } = await supabase.from('hero_slides').insert({
          placement: 'mobile',
          image: ref,
          link: '/categories',
          label: 'Hero slide',
          position: nextPos,
          is_active: true
        });
        if (error) throw error;
        push('Slide added', 'success');
      }
      await load();
    } catch (e) {
      push((e as { message?: string })?.message || 'Upload failed. Try again.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const setField = (id: string, field: 'label' | 'link', value: string) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  const saveText = async (row: HeroSlideRow) => {
    setBusy(`save-${row.id}`);
    const { error } = await supabase
      .from('hero_slides')
      .update({ label: (row.label ?? '').trim(), link: (row.link ?? '').trim() || '/' })
      .eq('id', row.id);
    setBusy(null);
    if (error) return push(error.message, 'error');
    push('Slide saved', 'success');
    load();
  };

  const toggleActive = async (row: HeroSlideRow) => {
    setBusy(`active-${row.id}`);
    const { error } = await supabase
      .from('hero_slides')
      .update({ is_active: !row.is_active })
      .eq('id', row.id);
    setBusy(null);
    if (error) return push(error.message, 'error');
    load();
  };

  const move = async (row: HeroSlideRow, dir: -1 | 1) => {
    const list = [...mobileRows].sort((a, b) => a.position - b.position);
    const i = list.findIndex((r) => r.id === row.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setBusy('order');
    for (let idx = 0; idx < list.length; idx++) {
      const { error } = await supabase.from('hero_slides').update({ position: idx }).eq('id', list[idx].id);
      if (error) {
        setBusy(null);
        return push(error.message, 'error');
      }
    }
    setBusy(null);
    load();
  };

  const remove = async (row: HeroSlideRow, what: string) => {
    if (!confirm(`Delete the ${what}?`)) return;
    setBusy(`del-${row.id}`);
    const { error } = await supabase.from('hero_slides').delete().eq('id', row.id);
    setBusy(null);
    if (error) return push(error.message, 'error');
    push('Deleted', 'success');
    load();
  };

  const addDefaults = async () => {
    setBusy('defaults');
    const start = Math.max(-1, ...mobileRows.map((r) => r.position)) + 1;
    const { error } = await supabase.from('hero_slides').insert(
      DEFAULT_MOBILE_SLIDES.map((s, i) => ({
        placement: 'mobile',
        image: s.src,
        link: s.to,
        label: s.label,
        position: start + i,
        is_active: true
      }))
    );
    setBusy(null);
    if (error) return push(error.message, 'error');
    push('Built-in slides added', 'success');
    load();
  };

  if (loading && rows.length === 0 && !missing) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 size={20} className="animate-spin text-brand-600" />
      </div>
    );
  }

  if (missing) {
    return (
      <div>
        <h2 className="font-bold">Hero images</h2>
        <p className="text-[11px] text-ink-500 mt-1">
          Change the home page hero images without a new build.
        </p>
        <div className="mt-4 p-4 rounded-2xl bg-amber-50 border border-amber-200">
          <p className="text-[12px] font-bold text-amber-900">One setup step is missing</p>
          <p className="text-[11.5px] text-amber-900 mt-1 leading-relaxed">
            The <span className="font-mono">hero_slides</span> table does not exist yet.
            Run this SQL once in Supabase → SQL Editor, then press Retry.
          </p>
          <pre className="mt-3 max-h-72 overflow-auto rounded-xl bg-white/70 p-3 text-[10.5px] leading-relaxed text-ink-800 whitespace-pre-wrap">
{SETUP_SQL}
          </pre>
          <button
            onClick={load}
            className="mt-3 h-10 px-4 rounded-xl bg-brand-600 text-white text-sm font-semibold flex items-center gap-2"
          >
            <RotateCcw size={14} /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h2 className="font-bold">Hero images</h2>
      <p className="text-[11px] text-ink-500 mt-1">
        Change the home page hero images. They show in both light and dark mode, on phones and on desktop.
      </p>

      {/* ---------- Mobile carousel ---------- */}
      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card">
        <div className="flex items-center gap-2">
          <ImageIcon size={14} className="text-brand-600" />
          <p className="text-[12px] font-bold uppercase tracking-wide text-ink-600">Phone hero carousel</p>
        </div>
        <p className="text-[11px] text-ink-500 mt-1">
          Wide image, about 2.5 : 1 (for example 1200 × 480). Each slide has its own tap link.
        </p>

        {mobileRows.length === 0 && (
          <div className="mt-3 rounded-xl bg-ink-900/[0.03] p-3">
            <p className="text-[11px] text-ink-600 font-semibold">No phone slides. The phone hero is hidden.</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {DEFAULT_MOBILE_SLIDES.map((s, i) => (
                <div key={s.src}>
                  <HeroPreview src={s.src} className="h-16 rounded-lg" />
                  <p className="mt-1 text-[10px] text-ink-500 truncate">Default {i + 1}</p>
                </div>
              ))}
            </div>
            <button
              onClick={addDefaults}
              disabled={busy === 'defaults'}
              className="mt-2 h-8 px-3 rounded-lg bg-brand-600 text-white text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-60"
            >
              {busy === 'defaults' ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
              Add the built-in slides back
            </button>
          </div>
        )}

        {mobileRows.length > 0 && activeMobile.length === 0 && (
          <p className="mt-3 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
            All phone slides are hidden. The phone hero is hidden on the home page.
          </p>
        )}

        <div className="mt-3 space-y-3">
          {mobileRows.map((row, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === mobileRows.length - 1;
            const uploading = busy === row.id;
            return (
              <div key={row.id} className="rounded-xl border border-ink-900/[0.06] p-3">
                <div className="flex items-start gap-3">
                  <HeroPreview src={row.image} className="h-20 w-40 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={cn(
                        'text-[10px] px-1.5 py-0.5 rounded-full font-bold',
                        row.is_active ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-700'
                      )}>
                        {row.is_active ? 'live' : 'hidden'}
                      </span>
                      <span className="text-[10px] text-ink-400">position {idx + 1}</span>
                    </div>
                    <input
                      value={row.label ?? ''}
                      onChange={(e) => setField(row.id, 'label', e.target.value)}
                      placeholder="Label (for screen readers)"
                      className="w-full h-8 px-2 rounded-lg border border-ink-900/10 text-[12px] bg-white outline-none"
                    />
                    <input
                      value={row.link ?? ''}
                      onChange={(e) => setField(row.id, 'link', e.target.value)}
                      placeholder="/categories"
                      className="w-full h-8 px-2 rounded-lg border border-ink-900/10 text-[12px] bg-white outline-none font-mono"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        onClick={() => saveText(row)}
                        disabled={busy === `save-${row.id}`}
                        className="h-7 px-2 rounded-lg bg-brand-600 text-white text-[10px] font-semibold flex items-center gap-1 disabled:opacity-60"
                      >
                        {busy === `save-${row.id}` ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
                        Save text
                      </button>
                      <label className="h-7 px-2 rounded-lg bg-ink-900/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer">
                        {uploading ? <Loader2 size={11} className="animate-spin" /> : <Upload size={11} />}
                        {uploading ? 'Uploading…' : 'Replace image'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={uploading}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) upload(f, { placement: 'mobile', rowId: row.id });
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        onClick={() => toggleActive(row)}
                        className="h-7 px-2 rounded-lg bg-ink-900/5 text-[10px] font-semibold flex items-center gap-1"
                      >
                        {row.is_active ? <><EyeOff size={11} /> Hide</> : <><Eye size={11} /> Show</>}
                      </button>
                      <button
                        onClick={() => move(row, -1)}
                        disabled={isFirst || busy === 'order'}
                        className="h-7 w-7 rounded-lg bg-ink-900/5 flex items-center justify-center disabled:opacity-40"
                        aria-label="Move up"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        onClick={() => move(row, 1)}
                        disabled={isLast || busy === 'order'}
                        className="h-7 w-7 rounded-lg bg-ink-900/5 flex items-center justify-center disabled:opacity-40"
                        aria-label="Move down"
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        onClick={() => remove(row, 'slide')}
                        className="h-7 px-2 rounded-lg bg-red-50 text-red-600 text-[10px] font-semibold flex items-center gap-1"
                      >
                        <Trash2 size={11} /> Delete
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <label className="mt-3 h-11 rounded-xl border border-dashed border-brand-500/40 bg-brand-50 text-brand-700 text-[12.5px] font-semibold flex items-center justify-center gap-2 cursor-pointer">
          {busy === 'mobile' ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
          {busy === 'mobile' ? 'Uploading…' : 'Add a new slide'}
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={busy === 'mobile'}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f, { placement: 'mobile' });
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {/* ---------- Desktop hero ---------- */}
      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card">
        <div className="flex items-center gap-2">
          <ImageIcon size={14} className="text-brand-600" />
          <p className="text-[12px] font-bold uppercase tracking-wide text-ink-600">Desktop hero image</p>
        </div>
        <p className="text-[11px] text-ink-500 mt-1">
          The photo on the right of the desktop hero. A wide, tall image works best (at least 1600 px wide).
          The headline text stays as it is.
        </p>

        <div className="mt-3 flex items-start gap-3">
          <HeroPreview src={desktopRow?.image ?? DEFAULT_DESKTOP_IMAGE} className="h-28 w-48 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-semibold text-ink-700">
              {desktopRow ? 'Custom image' : 'Built-in image'}
            </p>
            <p className="text-[10.5px] text-ink-500 mt-0.5">
              {desktopRow
                ? 'This image is live on desktop.'
                : 'The built-in image is live now. Upload one to replace it.'}
            </p>
            <div className="mt-2 flex items-center gap-1.5 flex-wrap">
              <label className="h-8 px-3 rounded-lg bg-brand-600 text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer">
                {busy === 'desktop' ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                {busy === 'desktop' ? 'Uploading…' : desktopRow ? 'Replace image' : 'Upload image'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={busy === 'desktop'}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) upload(f, { placement: 'desktop' });
                    e.target.value = '';
                  }}
                />
              </label>
              {desktopRow && (
                <button
                  onClick={() => remove(desktopRow, 'custom desktop image')}
                  className="h-8 px-3 rounded-lg bg-red-50 text-red-600 text-[11px] font-semibold flex items-center gap-1.5"
                >
                  <Trash2 size={12} /> Use built-in
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 p-3 rounded-2xl bg-ink-900/[0.03] flex items-start gap-2">
        <Info size={14} className="text-ink-500 shrink-0 mt-0.5" />
        <p className="text-[10.5px] text-ink-500 leading-relaxed">
          Images upload to R2 storage. Changes are live on the home page as soon as the page reloads.
          Use the arrows to change the slide order. If you hide or delete every phone slide, the
          phone hero is hidden until you add slides again.
        </p>
      </div>
    </div>
  );
}
