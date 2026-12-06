/**
 * The one verified badge.
 *
 * A solid blue seal with a white check — the same idea as X's badge — instead
 * of an outline icon that let the page show through. It is a single SVG (not
 * `BadgeCheck` with a fill prop) so the fill can never be transparent and the
 * check can never be the same colour as the seal.
 */
export default function VerifiedBadge({
  size = 18,
  className = '',
  title = 'Verified account',
}: {
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
      {/* Scalloped seal, filled with the verified blue. */}
      <path
        d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"
        fill="rgb(var(--verified-solid))"
      />
      {/* White check on top of the fill. */}
      <path
        d="m9 12 2 2 4-4"
        fill="none"
        stroke="rgb(var(--on-brand))"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
