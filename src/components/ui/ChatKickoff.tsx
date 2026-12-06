/**
 * The mark on an empty conversation. Two chat bubbles — one brand, one
 * outlined — with a small spark, built from design tokens instead of a
 * generic sparkles icon.
 */
export default function ChatKickoff({
  size = 84,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={`relative grid shrink-0 place-items-center rounded-[26px] ring-1 ring-hairline/10 ${className}`}
      style={{
        width: size,
        height: size,
        background:
          'linear-gradient(140deg, rgb(var(--brand) / 0.18) 0%, rgb(var(--surface) / 0.92) 46%, rgb(var(--info) / 0.16) 100%)',
        boxShadow: '0 18px 38px -24px rgb(var(--brand) / 0.5)',
      }}
    >
      <svg width={size} height={size} viewBox="0 0 84 84" fill="none">
        <defs>
          <linearGradient id="kickoff-bubble" x1="18" y1="22" x2="60" y2="52" gradientUnits="userSpaceOnUse">
            <stop stopColor="rgb(var(--brand))" />
            <stop offset="1" stopColor="rgb(var(--info))" />
          </linearGradient>
        </defs>

        {/* back bubble */}
        <rect x="17" y="22" width="40" height="24" rx="9" fill="url(#kickoff-bubble)" />
        <path d="M27 44.5 21 53l12-5.2Z" fill="rgb(var(--brand))" />

        {/* three dots */}
        <circle cx="26" cy="34" r="2.1" fill="rgb(var(--on-brand))" fillOpacity="0.92" />
        <circle cx="34" cy="34" r="2.1" fill="rgb(var(--on-brand))" fillOpacity="0.92" />
        <circle cx="42" cy="34" r="2.1" fill="rgb(var(--on-brand))" fillOpacity="0.92" />

        {/* front bubble */}
        <rect
          x="36"
          y="38"
          width="31"
          height="21"
          rx="8"
          fill="rgb(var(--surface))"
          stroke="rgb(var(--brand))"
          strokeWidth="2"
        />
        <path d="M55 59v6l7.5-6Z" fill="rgb(var(--surface))" stroke="rgb(var(--brand))" strokeWidth="2" strokeLinejoin="round" />
        <path d="M45 48.5h13" stroke="rgb(var(--brand))" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M45 52.5h8" stroke="rgb(var(--brand))" strokeWidth="2.1" strokeLinecap="round" opacity="0.55" />

        {/* spark */}
        <path
          d="M64 19.5c.6 2.6 1.6 3.6 4.2 4.2-2.6.6-3.6 1.6-4.2 4.2-.6-2.6-1.6-3.6-4.2-4.2 2.6-.6 3.6-1.6 4.2-4.2Z"
          fill="rgb(var(--accent))"
        />
      </svg>
    </div>
  );
}
