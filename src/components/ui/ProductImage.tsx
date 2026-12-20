import { useEffect, useRef, useState } from 'react';
import { ImageOff, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { resolveMediaUrl } from '@/lib/media';

/**
 * THE product image box.
 *
 * Every list (home rails, grids, favourites, search, deal of the day) and the
 * product hero use this exact component, so the same file looks identical
 * everywhere: a 1:1 square, flush to the card's top, left and right edges, with
 * `object-fit: cover` so the picture is zoomed until it touches all four
 * borders. There is no padding, no inner panel, no blurred backdrop and no
 * letterboxing — nothing can show a band under an image.
 *
 * Loading is deliberately defensive, because this is what used to leave grey
 * boxes:
 *
 * - `src` may be an https URL *or* a bare R2 key; keys are signed here, once,
 *   through `resolveMediaUrl`, instead of being dropped into `src` raw.
 * - an image that is already cached and complete on mount never fires `onLoad`,
 *   so `img.complete` is checked as well.
 * - the photo is never hidden while loading: a shimmer sits *behind* it and the
 *   photo simply paints over the shimmer when it decodes.
 * - a failed thumbnail falls back to the original file, then to the neutral
 *   placeholder with the category icon.
 * - `loading="lazy"` is opt-out (`eager`) for carousels and the first cards.
 */
export default function ProductImage({
  src,
  fallbackSrc,
  alt = '',
  icon: Icon,
  className,
  imageClassName,
  rounded = 'rounded-[20px]',
  eager = false
}: {
  src?: string | null;
  /** Original (full size) file, tried automatically when `src` fails. */
  fallbackSrc?: string | null;
  alt?: string;
  icon?: LucideIcon;
  className?: string;
  imageClassName?: string;
  rounded?: string;
  /** Load immediately (carousels, first screen). Never lazy there. */
  eager?: boolean;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [primary, setPrimary] = useState<string | null>(null);
  const [original, setOriginal] = useState<string | null>(null);
  const [usingOriginal, setUsingOriginal] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  // Resolve the primary reference (URL or R2 key).
  useEffect(() => {
    let alive = true;
    setPrimary(null);
    setOriginal(null);
    setUsingOriginal(false);
    setLoaded(false);
    setFailed(false);
    resolveMediaUrl(src).then((url) => {
      if (!alive) return;
      if (url) setPrimary(url);
      else if (fallbackSrc) setUsingOriginal(true);
      else setFailed(true);
    });
    return () => { alive = false; };
  }, [src, fallbackSrc]);

  // Resolve the original only when we actually need it.
  useEffect(() => {
    if (!usingOriginal || original) return;
    let alive = true;
    resolveMediaUrl(fallbackSrc).then((url) => {
      if (!alive) return;
      if (url) setOriginal(url);
      else setFailed(true);
    });
    return () => { alive = false; };
  }, [usingOriginal, fallbackSrc, original]);

  const current = usingOriginal ? original : primary;

  // Cached / already-decoded files finish before React can attach onLoad.
  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) setLoaded(true);
  }, [current]);

  const Placeholder = Icon ?? ImageOff;
  const showPlaceholder = failed || (!src && !fallbackSrc);

  const onError = () => {
    if (!usingOriginal && fallbackSrc && fallbackSrc !== src) {
      setLoaded(false);
      setUsingOriginal(true);
      return;
    }
    setFailed(true);
  };

  return (
    <div className={cn('product-image relative aspect-square w-full overflow-hidden bg-surface', rounded, className)}>
      {current && !failed ? (
        <>
          {/* Behind the photo, never instead of it: the artwork paints over
              the shimmer as soon as it decodes. */}
          {!loaded && <span aria-hidden className="skeleton absolute inset-0" />}
          <img
            key={current}
            ref={imgRef}
            src={current}
            alt={alt}
            width={400}
            height={400}
            decoding="async"
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : 'auto'}
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={onError}
            className={cn(
              'absolute inset-0 h-full w-full object-cover object-center',
              imageClassName
            )}
          />
        </>
      ) : showPlaceholder ? (
        <div className="relative grid h-full w-full place-items-center bg-surface2 text-faint" aria-hidden>
          <Placeholder size={26} strokeWidth={1.6} />
        </div>
      ) : (
        <span aria-hidden className="skeleton absolute inset-0" />
      )}
      {/* Dark mode: subtle inner ring so dark artwork still reads as a tile. */}
      <span aria-hidden className="product-image-ring pointer-events-none absolute inset-0" />
    </div>
  );
}
