import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { categoryIcon } from '@/lib/categoryIcons';

export interface StripCat { key: string; name: string; image: string | null }

/**
 * Desktop only: ONE horizontal row of category tiles (88px), with arrow buttons
 * to scroll the row. No second row, no orphan tile.
 */
export default function CategoryStripDesktop({ cats }: { cats: StripCat[] }) {
  const railRef = useRef<HTMLDivElement>(null);

  if (cats.length === 0) return null;

  const scroll = (dir: 1 | -1) => {
    const el = railRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.7), behavior: 'smooth' });
  };

  return (
    <section aria-label="Browse categories">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="d-h2">Browse categories</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => scroll(-1)}
            aria-label="Scroll categories left"
            className="grid h-9 w-9 place-items-center rounded-full border border-edge bg-surface text-fg transition-colors hover:bg-surface2"
          >
            <ChevronLeft size={17} />
          </button>
          <button
            type="button"
            onClick={() => scroll(1)}
            aria-label="Scroll categories right"
            className="grid h-9 w-9 place-items-center rounded-full border border-edge bg-surface text-fg transition-colors hover:bg-surface2"
          >
            <ChevronRight size={17} />
          </button>
          <Link
            to="/categories"
            className="ml-2 inline-flex items-center gap-1 text-[15px] font-semibold text-accent hover:opacity-80"
          >
            See all <ArrowUpRight size={15} />
          </Link>
        </div>
      </div>

      <div
        ref={railRef}
        className="flex gap-4 overflow-x-auto pb-2 no-scrollbar"
      >
        {cats.map((c) => {
          const Icon = categoryIcon(c.name, c.key);
          return (
            <Link
              key={c.key}
              to={`/search?cat=${c.key}`}
              className="d-lift group flex h-[88px] w-[128px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-[20px] border border-edge bg-surface text-center"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                <Icon size={19} strokeWidth={2} />
              </span>
              <span className="line-clamp-1 max-w-full px-2 text-[13px] font-medium leading-tight text-muted transition-colors group-hover:text-fg">
                {c.name}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
