import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import Header from '@/components/Header';
import TrustStrip from '@/components/TrustStrip';
import Skeleton from '@/components/Skeleton';
import { supabase } from '@/lib/supabase';
import type { Category } from '@/lib/types';

const TOPS = ['lg:border-t-green-500', 'lg:border-t-blue-500', 'lg:border-t-purple-500', 'lg:border-t-amber-500', 'lg:border-t-rose-500', 'lg:border-t-teal-500'];

export default function Categories() {
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Only fetch top-level categories for the grid
    supabase
      .from('categories')
      .select('*')
      .eq('is_active', true)
      .is('parent_id', null) 
      .order('position')
      .then(({ data }) => {
        setCats((data as Category[]) ?? []);
        setLoading(false);
      });
  }, []);

  return (
    <>
      <Header />
      <div className="px-4 pb-24 pt-4">
        <h1 className="text-xl font-bold lg:text-[28px]">Categories</h1>
        <p className="text-xs text-ink-500 mt-1">Browse by what you need</p>

        {loading ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid mt-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-white rounded-2xl overflow-hidden shadow-card">
                <div className="skeleton aspect-square w-full" />
                <div className="p-3"><div className="skeleton h-3.5 w-2/3 rounded" /></div>
              </div>
            ))}
          </div>
        ) : cats.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-16 h-16 rounded-2xl bg-white border border-ink-900/[0.06] flex items-center justify-center mx-auto">
              <LayoutGrid size={22} className="text-ink-400" />
            </div>
            <p className="mt-4 font-semibold text-sm">No categories yet</p>
            <p className="text-xs text-ink-500 mt-1">Check back soon.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 product-grid mt-4">
            {cats.map((c, i) => (
              <Link
                key={c.id}
                to={`/search?cat=${c.id}`}
                className={`block bg-white rounded-2xl overflow-hidden shadow-card active:scale-[0.98] transition lg:border lg:border-ink-900/[0.06] lg:border-t-4 ${TOPS[i % TOPS.length]} lg:hover:-translate-y-1 lg:hover:shadow-apple-lg`}
              >
                <div className="relative aspect-square lg:aspect-[4/3] bg-ink-100">
                  {c.image_url ? (
                    <img src={c.image_url} alt={c.name} loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <LayoutGrid size={28} className="text-ink-300" />
                    </div>
                  )}
                </div>
                <div className="p-3 flex items-center justify-between">
                  <h3 className="text-[13px] lg:text-[15px] font-semibold text-ink-900 line-clamp-1">{c.name}</h3>
                </div>
              </Link>
            ))}
          </div>
        )}
        <TrustStrip />
      </div>
    </>
  );
}
