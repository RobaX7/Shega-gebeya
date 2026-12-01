import { Link } from 'react-router-dom';
import { categoryIcon } from '@/lib/categoryIcons';

export interface StripCat { key: string; name: string; image: string | null }

/**
 * "Browse categories": one horizontal icon row. Every circle uses the same
 * neutral treatment — soft green tint fill, green icon, no border — with one
 * glyph per category matched by name.
 */
export default function CategoryStrip({ cats }: { cats: StripCat[] }) {
  if (cats.length === 0) return null;

  return (
    <section className="mt-5" aria-label="Browse categories">
      <div className="mb-3 flex items-center justify-between gap-4 px-5">
        <h2 className="text-[19px] font-semibold tracking-tight text-fg">Browse categories</h2>
        <Link to="/categories" className="press shrink-0 text-[12.5px] font-semibold text-accent">
          See all
        </Link>
      </div>

      <div className="-mx-5 overflow-x-auto scroll-pl-5 px-5 no-scrollbar">
        <div className="flex gap-3 pr-5">
          {cats.map((c) => {
            const Icon = categoryIcon(c.name, c.key);
            return (
              <Link
                key={c.key}
                to={`/search?cat=${c.key}`}
                className="press flex w-[70px] shrink-0 flex-col items-center text-center"
              >
                <span className="grid h-14 w-14 place-items-center rounded-full bg-accent/10 text-accent">
                  <Icon size={23} strokeWidth={1.8} />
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
