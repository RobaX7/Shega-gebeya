import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import HScroll from '@/components/HScroll';
import { categoryIcon } from '@/lib/categoryIcons';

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
        {cats.map((c) => {
          const Icon = categoryIcon(c.name, c.key);
          return (
            <Link key={c.key} to={`/search?cat=${c.key}`} className="press flex w-[88px] shrink-0 flex-col items-center text-center">
              <span className="grid h-[68px] w-[68px] place-items-center rounded-full bg-accent/10 text-accent ring-1 ring-inset ring-hairline/[0.05]">
                <Icon size={24} strokeWidth={2} />
              </span>
              <span className="mt-2 line-clamp-2 text-[12px] font-medium leading-tight text-muted">{c.name}</span>
            </Link>
          );
        })}
      </HScroll>
    </section>
  );
}
