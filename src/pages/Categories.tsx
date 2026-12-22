import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import { assignCategoryIcons } from '@/lib/categoryIcons';
import { supabase } from '@/lib/supabase';
import type { Category } from '@/lib/types';
import { Screen, PageTitle } from '@/components/ui/Screen';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import { usePageMeta } from '@/hooks/usePageMeta';

export default function Categories() {
  usePageMeta({
    title: 'Browse Categories | MelaSeek',
    description: 'Browse all product categories on MelaSeek, the global digital marketplace.',
    canonical: 'https://melaseek.com/categories',
    robots: 'index, follow',
  });
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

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

  // One glyph per category, resolved by name/slug — never by list position.
  const icons = useMemo(
    () => assignCategoryIcons(cats.map((c) => ({ id: c.id, name: c.name }))),
    [cats]
  );

  return (
    <Screen navSpace>
      <div className="page-glow" aria-hidden />
      <PageTitle title="Browse" className="relative pt-4 lg:px-0 lg:pt-6" />

      <div className="relative px-5 pt-5 lg:px-0 lg:pt-6">
        {loading ? (
          <div className="grid grid-cols-4 gap-x-3 gap-y-6 sm:grid-cols-5 lg:grid-cols-[repeat(auto-fill,minmax(148px,1fr))] lg:gap-4">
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
          <div className="grid grid-cols-4 gap-x-2 gap-y-6 sm:grid-cols-5 lg:grid-cols-[repeat(auto-fill,minmax(148px,1fr))] lg:gap-4">
            {cats.map((c) => {
              const Icon = icons[c.id] ?? LayoutGrid;
              return (
                <Link
                  key={c.id}
                  to={`/search?cat=${c.id}`}
                  className="press flex flex-col items-center gap-2 text-center lg:gap-3 lg:rounded-[20px] lg:border lg:border-edge lg:bg-surface lg:px-3 lg:py-5"
                >
                  <span className="cat-circle grid h-16 w-16 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                    <Icon size={24} strokeWidth={1.8} />
                  </span>
                  <span className="line-clamp-2 text-[11.5px] font-medium leading-tight text-fg lg:text-[13px]">{c.name}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </Screen>
  );
}
