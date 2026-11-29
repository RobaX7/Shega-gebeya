import { Link } from 'react-router-dom';
import { ArrowRight, Laptop, Gem, Gamepad2, Crown, MoreHorizontal, LayoutGrid } from 'lucide-react';
import type { ReactNode } from 'react';

export interface MobileCat { key: string; name: string; image: string | null }

type Look = { bg: string; icon: ReactNode };
const ic = 'w-[52%] h-[52%]';

// Pastel tile + icon per category, matched by name (only used as a fallback if no admin image)
function look(name: string, i: number): Look {
  const n = name.toLowerCase();
  if (/\bai\b|gpt|chat|assistant/.test(n)) return { bg: '#cddefc', icon: <span className="text-[#1d5ee0] font-black text-[18px] leading-none rounded-[7px] bg-[#cddefc] ring-[3px] ring-[#1d5ee0] px-1.5 py-1">AI</span> };
  if (/soft|app|tool|windows|office/.test(n)) return { bg: '#e3cdfe', icon: <Laptop className={`${ic} text-[#7c3aed]`} strokeWidth={2} /> };
  if (/account|netflix|spotify|stream/.test(n)) return { bg: '#fcded3', icon: <Gem className={`${ic} text-[#ea7a1c]`} strokeWidth={2} /> };
  if (/gam|top.?up|uc|pubg|free ?fire/.test(n)) return { bg: '#cff1d8', icon: <Gamepad2 className={`${ic} text-[#168042]`} strokeWidth={2} /> };
  if (/premium|vip|subscri|pro\b/.test(n)) return { bg: '#fdebc3', icon: <Crown className={`${ic} text-[#e0a31a]`} strokeWidth={2} /> };
  if (/other|misc|more/.test(n)) return { bg: '#e3e6ed', icon: <MoreHorizontal className={`${ic} text-[#5b6475]`} strokeWidth={2.6} /> };
  const cycle = ['#cddefc', '#e3cdfe', '#fcded3', '#cff1d8', '#fdebc3', '#e3e6ed'];
  const col = ['#1d5ee0', '#7c3aed', '#ea7a1c', '#168042', '#e0a31a', '#5b6475'];
  return { bg: cycle[i % 6], icon: <LayoutGrid className={ic} style={{ color: col[i % 6] }} strokeWidth={2} /> };
}

/** Phone-only "Browse Categories" row (desktop uses CategoryStrip). */
export default function MobileCategories({ cats, loading }: { cats: MobileCat[]; loading?: boolean }) {
  if (!loading && cats.length === 0) return null;
  const item = 'shrink-0 w-[min(72px,calc((100vw-72px)/6))]';
  return (
    <section className="mt-7 lg:hidden">
      <div className="mb-3 flex items-end justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-600/70">Browse</p>
          <h2 className="mt-0.5 text-[19px] font-extrabold tracking-tight text-ink-900">Shop by category</h2>
        </div>
        <Link
          to="/categories"
          className="-mr-1 flex min-h-[40px] items-center gap-1 pl-2 text-[12.5px] font-semibold text-brand-700 active:opacity-70"
        >
          See all <ArrowRight size={14} strokeWidth={2.6} />
        </Link>
      </div>

      <div className="-mx-4 px-4 overflow-x-auto no-scrollbar">
        <div className="flex gap-2.5 pb-1">
          {loading
            ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className={item}>
                  <div className="skeleton aspect-square w-full rounded-[20px]" />
                  <div className="skeleton mx-auto mt-2 h-3 w-10 rounded" />
                </div>
              ))
            : cats.map((c, i) => {
                const l = look(c.name, i);
                return (
                  <Link key={c.key} to={`/search?cat=${c.key}`} className={`${item} flex flex-col items-center text-center transition-transform active:scale-95`}>
                    {/* Background is white if there's an image, or pastel if it's a fallback */}
                    <div
                      className="aspect-square w-full overflow-hidden rounded-[20px] border border-ink-900/[0.05] shadow-sm"
                      style={{ background: c.image ? '#ffffff' : l.bg }}
                    >
                      {c.image ? (
                        <img src={c.image} alt={c.name} loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">{l.icon}</div>
                      )}
                    </div>
                    <span className="mt-2 line-clamp-1 w-full text-[11.5px] font-semibold leading-tight text-ink-600">{c.name}</span>
                  </Link>
                );
              })}
        </div>
      </div>
    </section>
  );
}
