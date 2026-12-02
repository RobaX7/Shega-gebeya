import { useEffect, useState } from 'react';
import { ImageOff, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import Skeleton from './Skeleton';

/**
 * THE product image box.
 *
 * Every list (home rails, grids, favourites, search, deal of the day) uses this
 * exact component: a 1:1 square, `object-contain` on the neutral image bed, so
 * artwork is never stretched or squashed and looks identical everywhere.
 * While the file loads a shimmer fills the square; if there is no image at all
 * we show a neutral placeholder with the category glyph, never "No image".
 */
export default function ProductImage({
  src,
  alt = '',
  icon: Icon,
  className,
  imageClassName,
  rounded = 'rounded-[20px]',
  padding = 'p-2'
}: {
  src?: string | null;
  alt?: string;
  icon?: LucideIcon;
  className?: string;
  imageClassName?: string;
  rounded?: string;
  padding?: string;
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
    <div className={cn('img-bed relative aspect-square w-full overflow-hidden', rounded, className)}>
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
            'h-full w-full object-contain transition-opacity duration-300',
            padding,
            loaded ? 'opacity-100' : 'opacity-0',
            imageClassName
          )}
        />
      ) : (
        <div className="grid h-full w-full place-items-center text-faint" aria-hidden>
          <Placeholder size={26} strokeWidth={1.6} />
        </div>
      )}
    </div>
  );
}
