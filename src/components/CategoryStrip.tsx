import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { categoryIcon, categoryTint } from '@/lib/categoryIcons';

export interface StripCat { key: string; name: string; image: string | null }

/**
 * "Browse categories": one horizontal icon row, each category on its own
 * soft pastel circle with a distinct Lucide glyph. No grey placeholders.
 */
export default function CategoryStrip({ cats }: { cats: StripCat[] }) {
  if (cats.length === 0) return null;

  return (
    <section className="mt-5 px-4" aria-label="Browse categories">
      <div className="mb-3 flex items-end justify-between gap-4">
        <h2 className="text-[17px] font-semibold tracking-tight text-fg">Browse categories</h2>
        <Link
          to="/categories"
          className="press inline-flex shrink-0 items-center gap-1 text-[12.5px] font-semibold text-accent"
        >
          See all <ArrowUpRight size={13} />
        </Link>
      </div>

      <div className="-mx-4 overflow-x-auto px-4 no-scrollbar">
        <div className="flex gap-2.5">
          {cats.map((c, i) => {
            const Icon = categoryIcon(c.name, c.key);
            const tint = categoryTint(c.key, i);
            return (
              <Link
                key={c.key}
                to={`/search?cat=${c.key}`}
                className="press flex w-[76px] shrink-0 flex-col items-center text-center"
              >
                <span
                  className="grid h-16 w-16 place-items-center rounded-full ring-1 ring-inset ring-hairline/[0.05]"
                  style={{ background: tint.bg, color: tint.fg }}
                >
                  <Icon size={26} strokeWidth={1.8} />
                </span>
                <span className="mt-1.5 line-clamp-2 text-[11.5px] font-medium leading-tight text-muted">
                  {c.name}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
