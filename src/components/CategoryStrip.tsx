import { Link } from 'react-router-dom';
import { ArrowUpRight, LayoutGrid } from 'lucide-react';
import HScroll from '@/components/HScroll';

export interface StripCat { key: string; name: string; image: string | null }

const RINGS = [
  'from-green-400 to-emerald-600',
  'from-blue-400 to-indigo-600',
  'from-purple-400 to-fuchsia-600',
  'from-amber-400 to-orange-600',
  'from-rose-400 to-red-600',
  'from-teal-400 to-cyan-600'
];

/** Desktop only. No arrow buttons: drag, trackpad or the thin scrollbar. Always ONE horizontally scrolling row. */
export default function CategoryStrip({ cats }: { cats: StripCat[] }) {
  if (cats.length === 0) return null;
  return (
    <section className="mt-4 hidden rounded-[28px] border border-ink-900/[0.06] bg-white px-6 py-5 lg:block">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-600/70">Browse</p>
          <h2 className="mt-1 flex items-center gap-2 text-[20px] font-extrabold tracking-tight text-ink-900">
            Shop by category
            <span className="rounded-full bg-ink-900/[0.05] px-2 py-0.5 text-[11px] font-bold text-ink-400">{cats.length}</span>
          </h2>
        </div>
        <Link
          to="/categories"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink-900/[0.04] px-4 text-[12.5px] font-semibold text-ink-600 transition hover:bg-ink-900/[0.08] hover:text-ink-900"
        >
          All categories <ArrowUpRight size={14} />
        </Link>
      </div>

      <HScroll arrows={false}>
        {cats.map((c, i) => (
          <Link
            key={c.key}
            to={`/search?cat=${c.key}`}
            className="group flex w-[92px] shrink-0 flex-col items-center text-center"
          >
            <div
              className={`h-[78px] w-[78px] rounded-full bg-gradient-to-br p-[2px] transition-transform duration-300 ease-out group-hover:-translate-y-1.5 ${RINGS[i % RINGS.length]}`}
            >
              <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-ink-900 ring-[3px] ring-white">
                {c.image ? (
                  <img
                    src={c.image}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                  />
                ) : (
                  <LayoutGrid size={24} className="text-white/70" />
                )}
              </div>
            </div>
            <span className="mt-2 line-clamp-2 text-[12.5px] font-semibold leading-tight text-ink-600 transition-colors group-hover:text-brand-700">
              {c.name}
            </span>
          </Link>
        ))}
      </HScroll>
    </section>
  );
}
