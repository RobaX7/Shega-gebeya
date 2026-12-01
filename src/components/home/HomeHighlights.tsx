const items = ['Instant delivery', 'Escrow protected', 'Telebirr · CBE', '24h support'];

/**
 * A single slim trust strip: plain text chips in one scrollable row.
 * No icons, no tinted circles, no shadows.
 */
export default function HomeHighlights() {
  return (
    <section aria-label="Why shop here" className="mt-5">
      <div className="-mx-5 overflow-x-auto scroll-pl-5 px-5 no-scrollbar">
        <div className="flex items-center gap-2 pr-5">
          {items.map((label) => (
            <span
              key={label}
              className="inline-flex h-8 shrink-0 items-center rounded-full border border-hairline/[0.06] bg-surface px-3.5 text-[11.5px] font-medium text-muted"
            >
              {label}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
