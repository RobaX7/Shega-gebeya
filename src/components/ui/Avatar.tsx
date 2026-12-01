import { useEffect, useState } from 'react';
import { initials, cn } from '@/lib/utils';

/**
 * The one avatar in the app.
 *
 * Initials paint immediately on a soft green circle; the photo layers on top
 * and fades in once it has actually decoded, so a slow R2 URL never shows an
 * empty hole. A broken or empty URL simply never reveals the image.
 */
export default function Avatar({
  src,
  name,
  email,
  size = 40,
  className,
  ring = false
}: {
  src?: string | null;
  name?: string | null;
  email?: string | null;
  size?: number;
  className?: string;
  ring?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);

  // A new URL deserves a fresh attempt (and starts hidden again).
  useEffect(() => {
    setLoaded(false);
    setBroken(false);
  }, [src]);

  const showImage = !!src && !broken;
  const label = initials(name, email) || '?';

  return (
    <span
      className={cn(
        'relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-accent/10 text-accent',
        ring && 'ring-1 ring-inset ring-hairline/10',
        className
      )}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span
        className="font-semibold leading-none tracking-tight"
        style={{ fontSize: Math.max(10, Math.round(size * 0.36)) }}
      >
        {label}
      </span>
      {showImage && (
        <img
          src={src as string}
          alt=""
          decoding="async"
          fetchPriority="high"
          onLoad={() => setLoaded(true)}
          onError={() => setBroken(true)}
          className={cn(
            'absolute inset-0 h-full w-full object-cover transition-opacity duration-300',
            loaded ? 'opacity-100' : 'opacity-0'
          )}
        />
      )}
    </span>
  );
}
