/**
 * Image normalisation, shared by every upload (product covers, avatars, group
 * and channel photos).
 *
 * Product pictures always end up square: trim uniform borders, centre the
 * subject and pad to a square with the picture's own sampled background — so a
 * supplier's screenshot with white margins stops looking broken next to a
 * clean packshot. The original file is never touched; callers upload new
 * derivatives alongside it.
 */

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_LABEL = '10 MB';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Rgba { r: number; g: number; b: number; a: number }

export function validateImageFile(file: File): string | null {
  if (!file.type.startsWith('image/')) return 'That file is not an image. Choose a JPG, PNG or WebP.';
  if (file.size > MAX_IMAGE_BYTES) return `That image is larger than ${MAX_IMAGE_LABEL}. Choose a smaller one.`;
  return null;
}

/**
 * Resolve true only when the browser can actually decode the URL as an image.
 * This is the final gate before an avatar URL is written to the profile: a
 * signed/private storage endpoint can exist but still return 403 to <img>.
 */
export function verifyImageUrl(url: string, timeoutMs = 10_000): Promise<boolean> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    img.onload = () => finish(img.naturalWidth > 0 && img.naturalHeight > 0);
    img.onerror = () => finish(false);
    img.src = url;
  });
}

export function decodeImage(file: File | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That image could not be read.')); };
    img.src = url;
  });
}

/** Average of the four corner patches — the picture's own background colour. */
export function sampleBackground(img: HTMLImageElement): Rgba {
  const s = 24;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  if (!ctx) return { r: 255, g: 255, b: 255, a: 255 };
  let r = 0, g = 0, b = 0, a = 0, n = 0;
  const patches: Array<[number, number]> = [
    [0, 0],
    [Math.max(0, img.width - s), 0],
    [0, Math.max(0, img.height - s)],
    [Math.max(0, img.width - s), Math.max(0, img.height - s)]
  ];
  for (const [x, y] of patches) {
    ctx.clearRect(0, 0, s, s);
    ctx.drawImage(img, x, y, s, s, 0, 0, s, s);
    const data = ctx.getImageData(0, 0, s, s).data;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i]; g += data[i + 1]; b += data[i + 2]; a += data[i + 3]; n += 1;
    }
  }
  if (!n) return { r: 255, g: 255, b: 255, a: 255 };
  return {
    r: Math.round(r / n),
    g: Math.round(g / n),
    b: Math.round(b / n),
    a: Math.round(a / n)
  };
}

/**
 * Bounding box of everything that is not the uniform border. Falls back to the
 * whole picture when there is no clean margin to trim.
 */
export function autoCropRect(img: HTMLImageElement): Rect {
  const full: Rect = { x: 0, y: 0, w: img.width, h: img.height };
  try {
    const max = 220;
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * k));
    const h = Math.max(1, Math.round(img.height * k));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return full;
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);

    const at = (x: number, y: number) => {
      const i = (y * w + x) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]] as const;
    };
    // Background from the corners of the scaled copy.
    const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
    const bg = corners.reduce(
      (acc, p) => [acc[0] + p[0] / 4, acc[1] + p[1] / 4, acc[2] + p[2] / 4, acc[3] + p[3] / 4],
      [0, 0, 0, 0]
    );
    const transparentBg = bg[3] < 24;
    const differs = (p: readonly number[]) => {
      if (transparentBg) return p[3] > 24;
      if (p[3] < 24) return false;
      return Math.max(Math.abs(p[0] - bg[0]), Math.abs(p[1] - bg[1]), Math.abs(p[2] - bg[2])) > 26;
    };

    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!differs(at(x, y))) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX || maxY < minY) return full;

    const coversAll = minX <= 1 && minY <= 1 && maxX >= w - 2 && maxY >= h - 2;
    if (coversAll) return full;

    const padX = (maxX - minX + 1) * 0.015;
    const padY = (maxY - minY + 1) * 0.015;
    const inv = 1 / k;
    const x0 = Math.max(0, (minX - padX) * inv);
    const y0 = Math.max(0, (minY - padY) * inv);
    const x1 = Math.min(img.width, (maxX + 1 + padX) * inv);
    const y1 = Math.min(img.height, (maxY + 1 + padY) * inv);
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  } catch {
    return full;
  }
}

export type CropMode = 'auto' | 'fit' | 'fill';

export interface CropTransform {
  mode: CropMode;
  /** Extra zoom above the mode's base scale. */
  zoom: number;
  /** Pan in display pixels from the base position. */
  panX: number;
  panY: number;
}

export interface Geometry { scale: number; tx: number; ty: number }

/** Map the crop state to a draw rectangle for any output size. */
export function cropGeometry(
  img: HTMLImageElement,
  t: CropTransform,
  size: number,
  autoRect: Rect
): Geometry {
  const fit = Math.min(size / img.width, size / img.height);
  const fill = Math.max(size / img.width, size / img.height);
  let scale = t.mode === 'fit' ? fit : fill;
  let tx = (size - img.width * scale) / 2;
  let ty = (size - img.height * scale) / 2;

  if (t.mode === 'auto') {
    scale = size / Math.max(autoRect.w, autoRect.h);
    tx = size / 2 - (autoRect.x + autoRect.w / 2) * scale;
    ty = size / 2 - (autoRect.y + autoRect.h / 2) * scale;
  }

  // Zoom around the square's centre, then apply the user's pan.
  const cx = size / 2;
  const cy = size / 2;
  tx = cx - (cx - tx) * t.zoom + t.panX;
  ty = cy - (cy - ty) * t.zoom + t.panY;
  scale *= t.zoom;

  return { scale, tx, ty };
}

/** Draw the crop (used for both the preview canvas and the saved output). */
export function drawCrop(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  t: CropTransform,
  size: number,
  autoRect: Rect,
  bg: Rgba,
  round = false
) {
  ctx.save();
  ctx.clearRect(0, 0, size, size);
  if (round) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();
  }
  if (bg.a >= 24) {
    ctx.fillStyle = `rgb(${bg.r} ${bg.g} ${bg.b})`;
    ctx.fillRect(0, 0, size, size);
  }
  const g = cropGeometry(img, t, size, autoRect);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, g.tx, g.ty, img.width * g.scale, img.height * g.scale);
  ctx.restore();
}

export async function renderCropBlob(
  img: HTMLImageElement,
  t: CropTransform,
  size: number,
  autoRect: Rect,
  bg: Rgba,
  quality = 0.85,
  round = false
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not process that image.');
  drawCrop(ctx, img, t, size, autoRect, bg, round);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
  if (!blob) throw new Error('Your browser could not save that image.');
  return blob;
}

/** 1024 square + 512 thumbnail, both WebP. */
export async function buildSquareImages(img: HTMLImageElement) {
  const autoRect = autoCropRect(img);
  const bg = sampleBackground(img);
  const t: CropTransform = { mode: 'auto', zoom: 1, panX: 0, panY: 0 };
  const full = await renderCropBlob(img, t, 1024, autoRect, bg, 0.85);
  const thumb = await renderCropBlob(img, t, 512, autoRect, bg, 0.85);
  return { full, thumb, autoRect, bg };
}

/** Re-render an already-square blob at another size (avatar thumbnails). */
export async function resizeSquareBlob(source: Blob, size: number, quality = 0.85): Promise<Blob> {
  try {
    const img = await decodeImage(source);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return source;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, size, size);
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
    return out ?? source;
  } catch {
    return source;
  }
}

/** Tiny content hash, so the same picture always gets the same object name. */
export async function blobHash(blob: Blob): Promise<string> {
  try {
    const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(buf).slice(0, 6))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return Date.now().toString(36);
  }
}
