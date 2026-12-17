const ITEMS = [
  'Instant delivery',
  'Telebirr & CBE',
  'Verified sellers',
  'Secure credential vault',
  'Prices in Birr',
  '24/7 order support'
];

/** Desktop trust ticker: one hairline pill, sentence case, soft edge fade. */
export default function Marquee() {
  return (
    <div className="relative mt-4 overflow-hidden rounded-full border border-hairline/[0.06] bg-surface py-3.5 [-webkit-mask-image:linear-gradient(to_right,transparent,black_5%,black_95%,transparent)] [mask-image:linear-gradient(to_right,transparent,black_5%,black_95%,transparent)]">
      <div className="flex w-max animate-marquee items-center gap-8 pr-8 hover:[animation-play-state:paused]">
        {[0, 1].map((copy) => (
          <div key={copy} aria-hidden={copy === 1} className="flex shrink-0 items-center gap-8 pr-8">
            {ITEMS.map((item) => (
              <span
                key={item}
                className="flex items-center gap-3 whitespace-nowrap text-[12px] font-medium text-muted"
              >
                {item}
                <span className="h-1 w-1 rounded-full bg-accent/50" />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
