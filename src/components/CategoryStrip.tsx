import { Link } from 'react-router-dom';
import { ArrowUpRight, LayoutGrid } from 'lucide-react';
import HScroll from '@/components/HScroll';

export interface StripCat { key: string; name: string; image: string | null }

/** Desktop only. Drag, trackpad or the thin scrollbar. Always ONE horizontally scrolling row. */
export default function CategoryStrip({ cats }: { cats: StripCat[] }) {
  if (cats.length === 0) return null;
  return (
    <section className="mt-6 hidden px-4 lg:block">
      <div className="mb-3 flex items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-faint">Browse</p>
          <h2 className="mt-0.5 text-[20px] font-semibold tracking-tight text-fg">Shop by category</h2>
        </div>
        <Link
          to="/categories"
          className="press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-surface2 px-4 text-[12.5px] font-semibold text-fg"
        >
          All categories <ArrowUpRight size={14} />
        </Link>
      </div>

      <HScroll arrows={false}>
        {cats.map((c) => (
          <Link key={c.key} to={`/search?cat=${c.key}`} className="press flex w-[88px] shrink-0 flex-col items-center text-center">
            <span className="grid h-[72px] w-[72px] place-items-center overflow-hidden rounded-full bg-surface shadow-soft">
              {c.image ? (
                <img src={c.image} alt="" loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <span className="grid h-full w-full place-items-center bg-accent/10 text-accent">
                  <LayoutGrid size={22} />
                </span>
              )}
            </span>
            <span className="mt-2 line-clamp-2 text-[12px] font-medium leading-tight text-muted">{c.name}</span>
          </Link>
        ))}
      </HScroll>
    </section>
  );
}
