import { useEffect, useState } from 'react';
import { initials, cn } from '@/lib/utils';

/**
 * URLs that have already decoded at least once. The cache lives outside the
 * component, so unmounting the header or navigating between tabs can never
 * reset an avatar back to its initials.
 */
const loadedSources = new Set<string>();

/** Warm the browser + module cache as soon as the signed-in user is known. */
export function preloadAvatar(url?: string | null) {
  if (!url || typeof Image === 'undefined' || loadedSources.has(url)) return;
  const img = new Image();
  img.onload = () => loadedSources.add(url);
  img.src = url;
}

/**
 * The one avatar in the app.
 *
 * A cached URL paints the photo immediately with no initials underneath and no
 * fade. Initials are only a placeholder while a URL has never loaded, is empty,
 * or failed.
 */
export default function Avatar({
  src,
  fallbackSrc,
  name,
  email,
  size = 40,
  className,
  ring = false
}: {
  src?: string | null;
  /** Full-size picture used when the thumbnail fails to decode. */
  fallbackSrc?: string | null;
  name?: string | null;
  email?: string | null;
  size?: number;
  className?: string;
  ring?: boolean;
}) {
  const [loaded, setLoaded] = useState(() => !!src && loadedSources.has(src));
  const [broken, setBroken] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);

  // A new URL starts from its cache state, never from a blank reset.
  useEffect(() => {
    setLoaded(!!src && loadedSources.has(src));
    setBroken(false);
    setUsingFallback(false);
  }, [src, fallbackSrc]);

  const activeSrc =
    usingFallback && fallbackSrc && fallbackSrc !== src ? fallbackSrc : src;
  const showImage = !!activeSrc && !broken;
  const label = initials(name, email) || '?';
  const showInitials = !showImage || !loaded;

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
      {showInitials && (
        <span
          className="font-semibold leading-none tracking-tight"
          style={{ fontSize: Math.max(10, Math.round(size * 0.36)) }}
        >
          {label}
        </span>
      )}
      {showImage && (
        <img
          src={activeSrc as string}
          alt=""
          decoding="async"
          fetchPriority="high"
          onLoad={() => {
            loadedSources.add(activeSrc as string);
            setLoaded(true);
          }}
          onError={() => {
            // Thumbnail missing for an older picture: fall back to the
            // original once, then to initials. Never stays blank forever.
            if (!usingFallback && fallbackSrc && fallbackSrc !== src) {
              setUsingFallback(true);
              setLoaded(false);
              return;
            }
            setBroken(true);
          }}
          className={cn(
            'absolute inset-0 h-full w-full object-cover',
            loaded ? 'opacity-100' : 'opacity-0 transition-opacity duration-300'
          )}
        />
      )}
    </span>
  );
}
