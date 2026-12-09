import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import ProductCard from '@/components/ProductCard';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import type { Product } from '@/lib/types';
import { Screen, PageTitle } from '@/components/ui/Screen';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { publicProducts } from '@/lib/productVisibility';

export default function Favorites() {
  const { user } = useAuth();
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!user) return;
    setLoading(true);
    const { data } = await supabase
      .from('favorites')
      .select('product:products(*)')
      .eq('user_id', user.id);
    setItems(publicProducts(((data ?? []) as any).map((r: any) => r.product).filter(Boolean)));
    setLoading(false);
  };

  useEffect(() => { load(); }, [user]);

  return (
    <Screen>
      <PageTitle eyebrow="Saved" title="Your favourites" muted={`${items.length || 0} saved`} className="lg:pt-6" />

      <div className="px-5 pt-4">
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Heart size={24} />}
            title="Nothing saved yet"
            body="Tap the heart on any product and it waits for you here."
            action={
              <Link to="/categories" className="press inline-flex h-12 items-center rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand">
                Find something
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {items.map((p) => (
              <ProductCard key={p.id} product={p} initialFav onFavChange={load} />
            ))}
          </div>
        )}
      </div>
    </Screen>
  );
}
