/**
 * The gallery of one product, with each photo shown once.
 *
 * Uploads store one picture in two places: the 1024 master in `images` (the
 * product page) and a 512 copy in `thumbnail` (cards). Appending both to the
 * gallery is why a single cover appeared twice when swiping. A photo is
 * identified here by its file name without the size suffix and extension, so
 * `abc-1024.webp`, `abc-512.webp` and `abc.webp` count as one picture.
 */

export interface GalleryProduct {
  images?: string[] | null;
  thumbnail?: string | null;
  image_url?: string | null;
}

const refsOf = (value?: string | null): string => (typeof value === 'string' ? value.trim() : '');

/** Same photo, whatever size it was written at. */
export function photoIdentity(ref: string): string {
  let path = refsOf(ref);
  if (!path) return '';
  try {
    if (/^https?:\/\//i.test(path)) path = decodeURIComponent(new URL(path).pathname);
  } catch {
    // keep the raw value
  }
  path = path.split('?')[0].split('#')[0].toLowerCase();
  const file = path.split('/').pop() ?? path;
  return file.replace(/-(?:thumb|thumb\d*|\d{2,4})(?=\.[a-z0-9]+$)/, '').replace(/\.[a-z0-9]+$/, '');
}

/**
 * Gallery references in display order: master photos first, the thumbnail only
 * when there is no master, and never two entries for one photo.
 */
export function galleryRefs(product: GalleryProduct | null | undefined): string[] {
  if (!product) return [];
  const seen = new Set<string>();
  const out: string[] = [];

  const add = (ref?: string | null) => {
    const value = refsOf(ref);
    if (!value) return;
    const id = photoIdentity(value) || value;
    if (seen.has(id)) return;
    seen.add(id);
    out.push(value);
  };

  const list = Array.isArray(product.images) ? product.images : [];
  for (const image of list) add(image);
  add(product.thumbnail);
  // Only when both lists are empty: older rows keep the master in image_url.
  if (out.length === 0) add(product.image_url);

  return out;
}
