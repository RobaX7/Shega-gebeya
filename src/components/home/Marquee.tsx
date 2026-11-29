const ITEMS = [
  'Instant delivery',
  'Telebirr & CBE',
  'Verified sellers',
  'Secure credential vault',
  'Prices in Birr',
  '24/7 order support'
];

export default function Marquee() {
  return (
    <div className="relative mt-3 overflow-hidden rounded-2xl border border-ink-900/[0.06] bg-white/80 py-3 lg:mt-4 lg:rounded-full lg:py-3.5">
      <div className="flex w-max animate-marquee items-center gap-8 pr-8 hover:[animation-play-state:paused]">
        {[0, 1].map((copy) => (
          <div key={copy} aria-hidden={copy === 1} className="flex shrink-0 items-center gap-8 pr-8">
            {ITEMS.map((item) => (
              <span
                key={item}
                className="flex items-center gap-3 whitespace-nowrap text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-500 lg:text-[11px]"
              >
                {item}
                <span className="h-1 w-1 rounded-full bg-[#f5b400]" />
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-white to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-white to-transparent" />
    </div>
  );
}
