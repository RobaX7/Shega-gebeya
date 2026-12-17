import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, LayoutGrid } from 'lucide-react';
import { assignCategoryIcons } from '@/lib/categoryIcons';
import { supabase } from '@/lib/supabase';
import type { Category } from '@/lib/types';
import { Screen, PageTitle } from '@/components/ui/Screen';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import DesktopFooter from '@/components/DesktopFooter';
import { categoryIcon } from '@/lib/categoryIcons';
import { useDesktopLang } from '@/lib/desktopLang';

export default function Categories() {
  const { t } = useDesktopLang();
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});

  const load = () => {
    setLoading(true);
    setError(false);
    supabase
      .from('categories')
      .select('*')
      .eq('is_active', true)
      .is('parent_id', null)
      .order('position')
      .then(({ data, error: err }) => {
        if (err) setError(true);
        setCats((data as Category[]) ?? []);
        setLoading(false);
      });
  };

  useEffect(() => { load(); }, []);

  // Item counts for the desktop category cards, rolled up from subcategories.
  useEffect(() => {
    Promise.all([
      supabase
        .from('products')
        .select('category_id')
        .eq('is_active', true)
        .eq('is_listed', true)
        .limit(5000),
      supabase.from('categories').select('id, parent_id')
    ]).then(([{ data: prods }, { data: allCats }]) => {
      const direct: Record<string, number> = {};
      for (const row of (prods ?? []) as { category_id: string | null }[]) {
        if (row.category_id) direct[row.category_id] = (direct[row.category_id] || 0) + 1;
      }
      const parent = new Map<string, string | null>();
      for (const c of (allCats ?? []) as { id: string; parent_id: string | null }[]) {
        parent.set(c.id, c.parent_id ?? null);
      }
      const totals: Record<string, number> = {};
      for (const [id, n] of Object.entries(direct)) {
        let cur: string | null | undefined = id;
        const seen = new Set<string>();
        while (cur && !seen.has(cur)) {
          seen.add(cur);
          totals[cur] = (totals[cur] || 0) + n;
          cur = parent.get(cur) ?? null;
        }
      }
      setCounts(totals);
    });
  }, []);

  // One glyph per category, resolved by name/slug — never by list position.
  const icons = useMemo(
    () => assignCategoryIcons(cats.map((c) => ({ id: c.id, name: c.name }))),
    [cats]
  );

  return (
    <>
      {/* ================= DESKTOP VIEW ================= */}
      <div className="hidden pb-6 pt-8 lg:block">
        <div className="flex items-end justify-between gap-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">{t('browse')}</p>
            <h1 className="mt-2 text-[40px] font-extrabold leading-none tracking-[-0.035em] text-fg">
              {t('topCategories')}
            </h1>
            <p className="mt-3 max-w-[52ch] text-[15px] leading-relaxed text-muted">
              {t('step1Sub')}
            </p>
          </div>
          <Link
            to="/search"
            className="press inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-solid px-5 text-[13.5px] font-semibold text-onbrand shadow-soft transition hover:-translate-y-0.5 hover:opacity-95"
          >
            {t('heroStart')} <ArrowRight size={15} />
          </Link>
        </div>

        {loading ? (
          <div className="mt-10 grid grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3.5 rounded-2xl border border-hairline/[0.07] bg-surface p-4">
                <Skeleton className="h-12 w-12 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-3/4 rounded" />
                  <Skeleton className="h-3 w-1/2 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="mt-10">
            <EmptyState
              tone="danger"
              icon={<LayoutGrid size={24} />}
              title="Could not load categories"
              body="Check your connection and try again."
              action={
                <button onClick={load} className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand">
                  Try again
                </button>
              }
            />
          </div>
        ) : cats.length === 0 ? (
          <div className="mt-10">
            <EmptyState
              icon={<LayoutGrid size={24} />}
              title="No categories yet"
              body="The shop is being set up. Check back soon."
            />
          </div>
        ) : (
          <div className="mt-10 grid grid-cols-4 gap-4">
            {cats.map((c) => {
              const Icon = icons[c.id] ?? categoryIcon(c.name, c.id);
              const count = counts[c.id] ?? 0;
              return (
                <Link
                  key={c.id}
                  to={`/search?cat=${c.id}`}
                  className="group flex items-center gap-4 rounded-2xl border border-hairline/[0.07] bg-surface p-5 shadow-soft transition duration-300 hover:-translate-y-1 hover:border-hairline/[0.12] hover:shadow-lift"
                >
                  <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent/10 text-accent transition-transform duration-300 group-hover:scale-105">
                    {c.image_url ? (
                      <img src={c.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <Icon size={24} strokeWidth={1.8} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold tracking-tight text-fg">{c.name}</span>
                    <span className="mt-1 block text-[12px] text-muted">
                      {count.toLocaleString('en-US')} {count === 1 ? 'item' : t('items')}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}

        <DesktopFooter />
      </div>

      {/* ================= MOBILE VIEW (unchanged) ================= */}
      <div className="lg:hidden">
        <Screen navSpace>
          <div className="page-glow" aria-hidden />
          <PageTitle title="Browse" className="relative pt-4 lg:pt-6" />

          <div className="relative px-5 pt-5">
            {loading ? (
              <div className="grid grid-cols-4 gap-x-3 gap-y-6 sm:grid-cols-5 lg:grid-cols-6">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="flex flex-col items-center gap-2">
                    <Skeleton className="h-16 w-16 rounded-full" />
                    <Skeleton className="h-2.5 w-12" />
                  </div>
                ))}
              </div>
            ) : error ? (
              <EmptyState
                tone="danger"
                icon={<LayoutGrid size={24} />}
                title="Could not load categories"
                body="Check your connection and try again."
                action={
                  <button onClick={load} className="press h-12 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand">
                    Try again
                  </button>
                }
              />
            ) : cats.length === 0 ? (
              <EmptyState
                icon={<LayoutGrid size={24} />}
                title="No categories yet"
                body="The shop is being set up. Check back soon."
              />
            ) : (
              <div className="grid grid-cols-4 gap-x-2 gap-y-6 sm:grid-cols-5 lg:grid-cols-6">
                {cats.map((c) => {
                  const Icon = icons[c.id] ?? LayoutGrid;
                  return (
                    <Link key={c.id} to={`/search?cat=${c.id}`} className="press flex flex-col items-center gap-2 text-center">
                      <span className="grid h-16 w-16 place-items-center rounded-full bg-accent/10 text-accent">
                        <Icon size={24} strokeWidth={1.8} />
                      </span>
                      <span className="line-clamp-2 text-[11.5px] font-medium leading-tight text-fg">{c.name}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </Screen>
      </div>
    </>
  );
}
