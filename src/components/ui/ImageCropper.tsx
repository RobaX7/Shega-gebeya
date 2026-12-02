import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Move, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  autoCropRect, decodeImage, drawCrop, renderCropBlob, sampleBackground, validateImageFile,
  type CropMode, type CropTransform, type Rect, type Rgba
} from '@/lib/image';

/**
 * Square (or circular) crop screen used by every photo upload.
 *
 * On open it applies an automatic first guess — uniform borders trimmed, the
 * subject centred, padded with the picture's sampled background — then lets the
 * admin drag and pinch before saving. Fit / Fill switch the framing; Save emits
 * a normalised WebP (1024 for products, smaller for avatars) plus its thumbnail.
 */
export default function ImageCropper({
  file,
  title = 'Crop photo',
  outputSize = 1024,
  round = false,
  busy = false,
  onCancel,
  onSave
}: {
  file: File;
  title?: string;
  outputSize?: number;
  round?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onSave: (blobs: { full: Blob; thumb: Blob }) => void | Promise<void>;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, w: 1, h: 1 });
  const [bg, setBg] = useState<Rgba>({ r: 255, g: 255, b: 255, a: 255 });
  const [mode, setMode] = useState<CropMode>('auto');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(320);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; zoom: number; x: number; y: number; panX: number; panY: number } | null>(null);

  // Load + first guess.
  useEffect(() => {
    let alive = true;
    const invalid = validateImageFile(file);
    if (invalid) { setError(invalid); return; }
    decodeImage(file)
      .then((decoded) => {
        if (!alive) return;
        setImg(decoded);
        setRect(autoCropRect(decoded));
        setBg(sampleBackground(decoded));
      })
      .catch((e) => { if (alive) setError(e.message || 'That image could not be read.'); });
    return () => { alive = false; };
  }, [file]);

  // Square canvas is as wide as the available column (never taller than 60vh).
  useEffect(() => {
    const measure = () => {
      const w = boxRef.current?.clientWidth ?? 320;
      setSize(Math.max(220, Math.min(w, Math.round(window.innerHeight * 0.52))));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const transform: CropTransform = { mode, zoom, panX: pan.x, panY: pan.y };

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    if (canvas.width !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawCrop(ctx, img, transform, size, rect, bg, round);
  }, [img, mode, zoom, pan.x, pan.y, size, rect, bg, round]);

  useEffect(() => { paint(); }, [paint]);

  const clampPan = (next: { x: number; y: number }) => {
    const limit = size * 1.6;
    return { x: Math.max(-limit, Math.min(limit, next.x)), y: Math.max(-limit, Math.min(limit, next.y)) };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      gesture.current = { dist: 0, zoom, x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        zoom,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        panX: pan.x,
        panY: pan.y
      };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;

    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (g.dist > 0) setZoom(Math.max(1, Math.min(5, g.zoom * (dist / g.dist))));
    } else {
      setPan(clampPan({ x: g.panX + (e.clientX - g.x), y: g.panY + (e.clientY - g.y) }));
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) gesture.current = null;
    else if (pointers.current.size === 1) {
      const p = [...pointers.current.values()][0];
      gesture.current = { dist: 0, zoom, x: p.x, y: p.y, panX: pan.x, panY: pan.y };
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((z) => Math.max(1, Math.min(5, z - e.deltaY * 0.002)));
  };

  const save = async () => {
    if (!img || saving) return;
    setSaving(true);
    try {
      const full = await renderCropBlob(img, transform, outputSize, rect, bg, 0.85, round);
      const thumb = outputSize >= 512
        ? await renderCropBlob(img, transform, 512, rect, bg, 0.85, round)
        : full;
      await onSave({ full, thumb });
    } catch (e: any) {
      setError(e?.message || 'Could not save that crop.');
    } finally {
      setSaving(false);
    }
  };

  const switchMode = (next: CropMode) => {
    setMode(next);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-canvas text-fg" role="dialog" aria-modal="true" aria-label={title}>
      <div className="safe-top flex shrink-0 items-center justify-between px-4 py-3">
        <button
          type="button"
          onClick={onCancel}
          className="press grid h-10 w-10 place-items-center rounded-full bg-surface2 text-fg"
          aria-label="Cancel"
        >
          <X size={19} />
        </button>
        <p className="text-[16px] font-semibold tracking-tight">{title}</p>
        <button
          type="button"
          onClick={save}
          disabled={!img || saving || busy}
          className="press inline-flex h-10 items-center gap-1.5 rounded-full bg-solid px-4 text-[13.5px] font-semibold text-onbrand disabled:opacity-50"
        >
          <Check size={16} />
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center px-5">
        {error ? (
          <p className="max-w-[34ch] text-center text-[14px] text-danger">{error}</p>
        ) : (
          <div ref={boxRef} className="w-full max-w-[420px]">
            <div
              className={cn(
                'relative overflow-hidden bg-surface2 ring-1 ring-hairline/[0.08]',
                round ? 'rounded-full' : 'rounded-[20px]'
              )}
              style={{ width: size, height: size, margin: '0 auto', touchAction: 'none' }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endPointer}
              onPointerCancel={endPointer}
              onWheel={onWheel}
            >
              <canvas ref={canvasRef} style={{ width: size, height: size }} className="block h-full w-full cursor-grab active:cursor-grabbing" />
              {!img && <div className="absolute inset-0 skeleton" aria-hidden />}
              {/* Third-line guides; never over the artwork's own detail. */}
              <div className="pointer-events-none absolute inset-0">
                <span className="absolute left-1/3 top-0 h-full w-px bg-onink/15" />
                <span className="absolute left-2/3 top-0 h-full w-px bg-onink/15" />
                <span className="absolute left-0 top-1/3 h-px w-full bg-onink/15" />
                <span className="absolute left-0 top-2/3 h-px w-full bg-onink/15" />
              </div>
            </div>

            <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[11.5px] text-muted">
              <Move size={12} /> Drag to move · pinch or scroll to zoom
            </p>

            <div className="mt-4 flex flex-col items-center gap-3">
              <div className="flex items-center gap-1 rounded-full bg-surface2 p-1">
                {(['auto', 'fit', 'fill'] as CropMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => switchMode(m)}
                    className={cn(
                      'press h-8 rounded-full px-4 text-[12.5px] font-medium capitalize transition-colors',
                      mode === m ? 'bg-raised text-fg shadow-soft' : 'text-muted'
                    )}
                  >
                    {m === 'auto' ? 'Auto' : m === 'fit' ? 'Fit' : 'Fill'}
                  </button>
                ))}
              </div>

              <label className="flex w-full max-w-[280px] items-center gap-3">
                <span className="w-10 shrink-0 text-[11px] font-medium text-muted">Zoom</span>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={0.01}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="h-1.5 w-full accent-[rgb(var(--brand))]"
                  aria-label="Zoom"
                />
              </label>
            </div>
          </div>
        )}
      </div>

      <div className="safe-bottom shrink-0 px-5 pb-4 text-center">
        <p className="text-[11.5px] text-faint">
          {round ? 'Your photo is cropped to a circle.' : 'Saved as a square WebP. The original stays untouched.'}
        </p>
      </div>
    </div>
  );
}
