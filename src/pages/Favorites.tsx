import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import ProductCard from '@/components/ProductCard';
import ProductCardDesktop from '@/components/ProductCardDesktop';
import DesktopPage from '@/components/DesktopPage';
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
    <>
    {/* ================= DESKTOP VIEW (>=1024px) ================= */}
    <DesktopPage title="Your favourites" subtitle={`${items.length || 0} saved`}>
      {loading ? (
        <div className="grid grid-cols-4 gap-5 wide:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-[20px] border border-edge bg-surface">
              <div className="aspect-square w-full bg-surface2" />
              <div className="space-y-2 p-4">
                <div className="h-4 w-4/5 rounded bg-surface2" />
                <div className="h-3 w-1/2 rounded bg-surface2" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="d-card">
          <EmptyState
            icon={<Heart size={24} />}
            title="Nothing saved yet"
            body="Tap the heart on any product and it waits for you here."
            action={
              <Link to="/categories" className="d-btn d-btn-primary h-11 px-6 text-[14px]">
                Browse products
              </Link>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-5 wide:grid-cols-5">
          {items.map((p) => (
            <ProductCardDesktop key={p.id} product={p} initialFav onFavChange={load} />
          ))}
        </div>
      )}
    </DesktopPage>

    {/* ================= MOBILE + TABLET VIEW (unchanged) ================= */}
    <div className="desk:hidden">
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
    </div>
    </>
  );
}
