import { useEffect, useState } from 'react';
import { ImageOff, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import Skeleton from './Skeleton';

/**
 * THE product image box.
 *
 * Every list (home rails, grids, favourites, search, deal of the day) and the
 * product hero use this exact component, so the same file looks identical
 * everywhere.
 *
 * The artwork fills the square edge to edge, flush with the card's top, left
 * and right sides: no padding, no inner panel, no inner radius.
 *
 * Squares (every new upload is square) are simply contained, which fills the
 * box exactly. Old non-square files are contained too, and the empty space is
 * filled with a blurred, slightly scaled copy of the same image — never a
 * beige or grey bar, and never a stretched picture.
 */
export default function ProductImage({
  src,
  alt = '',
  icon: Icon,
  className,
  imageClassName,
  rounded = 'rounded-[20px]'
}: {
  src?: string | null;
  alt?: string;
  icon?: LucideIcon;
  className?: string;
  imageClassName?: string;
  rounded?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setBroken(false);
  }, [src]);

  const showImage = !!src && !broken;
  const Placeholder = Icon ?? ImageOff;

  return (
    <div className={cn('relative aspect-square w-full overflow-hidden bg-surface', rounded, className)}>
      {showImage && (
        /* The blurred copy of the same file: fills whatever the contained
           artwork leaves empty, so there is only ever one image on screen. */
        <div
          aria-hidden
          className="pointer-events-none absolute -inset-4 scale-[1.2] bg-cover bg-center blur-[24px]"
          style={{ backgroundImage: `url(${src as string})` }}
        />
      )}

      {showImage && !loaded && <Skeleton className="absolute inset-0 rounded-none" />}

      {showImage ? (
        <img
          src={src as string}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => { setBroken(true); setLoaded(true); }}
          className={cn(
            'relative h-full w-full object-contain transition-opacity duration-300',
            loaded ? 'opacity-100' : 'opacity-0',
            imageClassName
          )}
        />
      ) : (
        <div className="relative grid h-full w-full place-items-center text-faint" aria-hidden>
          <Placeholder size={26} strokeWidth={1.6} />
        </div>
      )}
    </div>
  );
}
