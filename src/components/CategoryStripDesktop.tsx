import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { categoryIcon } from '@/lib/categoryIcons';

export interface StripCat { key: string; name: string; image: string | null }

/**
 * Desktop only: one row of neutral green-tint category circles, the same
 * treatment as the mobile category strip and the Browse page. One glyph per
 * category, matched by name — never a rainbow of rings.
 */
export default function CategoryStripDesktop({ cats }: { cats: StripCat[] }) {
  if (cats.length === 0) return null;
  return (
    <section className="mt-5" aria-label="Browse categories">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-[22px] font-semibold tracking-tight text-fg">Browse categories</h2>
        <Link
          to="/categories"
          className="press inline-flex items-center gap-1 text-[13px] font-semibold text-accent hover:opacity-80"
        >
          See all <ArrowUpRight size={14} />
        </Link>
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-3 gap-y-4">
        {cats.map((c) => {
          const Icon = categoryIcon(c.name, c.key);
          return (
            <Link
              key={c.key}
              to={`/search?cat=${c.key}`}
              className="group flex flex-col items-center text-center"
            >
              <span className="cat-circle grid h-[68px] w-[68px] shrink-0 place-items-center rounded-full bg-accent/10 text-accent transition-transform duration-300 group-hover:-translate-y-1">
                <Icon size={25} strokeWidth={1.8} />
              </span>
              <span className="mt-2 line-clamp-2 text-[12px] font-medium leading-tight text-muted transition-colors group-hover:text-fg">
                {c.name}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
