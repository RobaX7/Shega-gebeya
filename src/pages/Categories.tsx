import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import { assignCategoryIcons, categoryTint } from '@/lib/categoryIcons';
import Header from '@/components/Header';
import { supabase } from '@/lib/supabase';
import type { Category } from '@/lib/types';
import { Screen, PageTitle } from '@/components/ui/Screen';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';

export default function Categories() {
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

  // One consistent Lucide glyph per category, never repeated on this screen.
  const icons = useMemo(
    () => assignCategoryIcons(cats.map((c) => ({ id: c.id, name: c.name }))),
    [cats]
  );

  return (
    <Screen>
      <Header />
      <div className="page-glow" aria-hidden />
      <PageTitle eyebrow="Browse" title="Everything" muted="in one place" className="relative lg:pt-6" />

      <div className="relative px-4 pt-4">
        {loading ? (
          <div className="grid grid-cols-4 gap-x-3 gap-y-5 sm:grid-cols-5 lg:grid-cols-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex flex-col items-center gap-2">
                <Skeleton className="h-[70px] w-[70px] rounded-full" />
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
              <button onClick={load} className="press h-12 rounded-full bg-accent px-6 text-[14px] font-semibold text-onbrand">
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
          <div className="grid grid-cols-4 gap-x-3 gap-y-5 sm:grid-cols-5 lg:grid-cols-6">
            {cats.map((c, i) => {
              const Icon = icons[c.id] ?? LayoutGrid;
              const tint = categoryTint(c.id, i);
              return (
                <Link key={c.id} to={`/search?cat=${c.id}`} className="press flex flex-col items-center gap-2 text-center">
                  <span
                    className="grid h-[68px] w-[68px] place-items-center rounded-full ring-1 ring-inset ring-hairline/[0.05]"
                    style={{ background: tint.bg, color: tint.fg }}
                  >
                    <Icon size={25} strokeWidth={1.8} />
                  </span>
                  <span className="line-clamp-2 text-[11.5px] font-medium leading-tight text-fg">{c.name}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </Screen>
  );
}
