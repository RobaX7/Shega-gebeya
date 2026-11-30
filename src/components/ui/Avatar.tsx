import { useEffect, useState } from 'react';
import { initials, cn } from '@/lib/utils';

/**
 * Avatar with a guaranteed fallback.
 *
 * A broken or missing image URL must never render the browser's broken-image
 * icon: we fall back to the person's initials on a tinted token background,
 * which reads correctly in both themes.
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
  const [broken, setBroken] = useState(false);

  // A new URL deserves a fresh attempt.
  useEffect(() => { setBroken(false); }, [src]);

  const showImage = !!src && !broken;
  const label = initials(name, email) || '?';

  return (
    <span
      className={cn(
        'relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-accent/12 text-accent',
        ring && 'ring-1 ring-inset ring-hairline/10',
        className
      )}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {showImage ? (
        <img
          src={src as string}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          className="font-semibold leading-none tracking-tight"
          style={{ fontSize: Math.max(10, Math.round(size * 0.36)) }}
        >
          {label}
        </span>
      )}
    </span>
  );
}
