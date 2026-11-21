import { Link } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import HScroll from '@/components/HScroll';

export interface StripCat { key: string; name: string; image: string | null }

const RINGS = [
  'border-green-500 group-hover:shadow-[0_0_0_4px_rgba(34,197,94,0.2)]',
  'border-blue-500 group-hover:shadow-[0_0_0_4px_rgba(59,130,246,0.2)]',
  'border-purple-500 group-hover:shadow-[0_0_0_4px_rgba(168,85,247,0.2)]',
  'border-amber-500 group-hover:shadow-[0_0_0_4px_rgba(245,158,11,0.2)]',
  'border-rose-500 group-hover:shadow-[0_0_0_4px_rgba(244,63,94,0.2)]',
  'border-teal-500 group-hover:shadow-[0_0_0_4px_rgba(20,184,166,0.2)]'
];

/** Desktop only. No arrow buttons: drag, trackpad or the thin scrollbar. Always ONE horizontally scrolling row, never a grid, however many categories exist. */
export default function CategoryStrip({ cats }: { cats: StripCat[] }) {
  if (cats.length === 0) return null;
  return (
    <section className="hidden lg:block mt-6 bg-white rounded-3xl border border-ink-900/[0.06] px-6 py-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-[20px] font-bold tracking-tight flex items-center gap-2">
          <span className="w-1 h-5 rounded-full bg-green-500" /> Shop by category
          <span className="text-[12px] font-semibold text-ink-400 bg-ink-50 rounded-full px-2 py-0.5">{cats.length}</span>
        </h2>
        <Link to="/categories" className="text-[13px] font-semibold text-brand-600 hover:underline">All categories</Link>
      </div>
      <HScroll arrows={false}>
        {cats.map((c, i) => (
          <Link key={c.key} to={`/search?cat=${c.key}`} className="group w-24 shrink-0 flex flex-col items-center text-center transition-transform duration-200 ease-out hover:-translate-y-1.5 active:scale-95">
            <div className={`w-[76px] h-[76px] rounded-full overflow-hidden bg-ink-900 border-2 transition-all duration-200 group-hover:scale-105 group-hover:shadow-lg flex items-center justify-center ${RINGS[i % RINGS.length]}`}>
              {c.image ? <img src={c.image} alt="" className="w-full h-full object-cover" /> : <LayoutGrid size={24} className="text-white/70" />}
            </div>
            <span className="mt-2 text-[13px] font-semibold text-ink-900 group-hover:text-brand-700 transition-colors leading-tight line-clamp-2">{c.name}</span>
          </Link>
        ))}
      </HScroll>
    </section>
  );
}
