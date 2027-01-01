import { useEffect, useState } from 'react';
import { Flame } from 'lucide-react';
import ProductCard from '@/components/ProductCard';
import ProductCardDesktop from '@/components/ProductCardDesktop';
import DesktopPage from '@/components/DesktopPage';
import { supabase } from '@/lib/supabase';
import { publicProducts } from '@/lib/productVisibility';
import type { Product } from '@/lib/types';
import { Screen, PageTitle } from '@/components/ui/Screen';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { HotDealsTitle } from '@/components/ui/HotFlame';
import { usePageMeta } from '@/hooks/usePageMeta';

/** Every product an admin marked as a hot deal, in one place. */
export default function HotDeals() {
  usePageMeta({
    title: 'Hot Deals | MelaSeek',
    description: 'Hot deals and discounted digital products on MelaSeek, the global digital marketplace.',
    canonical: 'https://melaseek.com/hot-deals',
    robots: 'index, follow',
  });
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    supabase
      .from('products')
      .select('*')
      .eq('is_active', true)
      .eq('is_featured', true)
      .order('created_at', { ascending: false })
      .limit(60)
      .then(({ data }) => {
        if (!alive) return;
        setItems(publicProducts(data as Product[]));
        setLoading(false);
      });
    return () => { alive = false; };
  }, []);

  return (
    <>
    <DesktopPage title={<HotDealsTitle size="lg" />} subtitle={`${items.length || 0} products`}>
      {loading ? (
        <div className="grid grid-cols-4 gap-5 wide:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-[20px] border border-edge bg-surface">
              <div className="aspect-square w-full bg-surface2" />
              <div className="space-y-2 p-4"><div className="h-4 w-4/5 rounded bg-surface2" /><div className="h-3 w-1/2 rounded bg-surface2" /></div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="d-card">
          <EmptyState icon={<Flame size={24} />} title="No hot deals right now" body="Deals land here every week. Check back in a moment." />
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-5 wide:grid-cols-5">
          {items.map((p) => <ProductCardDesktop key={p.id} product={p} />)}
        </div>
      )}
    </DesktopPage>
    <div className="desk:hidden">
    <Screen>
      <PageTitle
        eyebrow="Picked for you"
        title={<HotDealsTitle size="lg" />}
        muted={`${items.length || 0} products`}
        className="lg:pt-6"
      />

      <div className="px-5 pt-4">
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Flame size={24} />}
            title="No hot deals right now"
            body="Deals land here every week. Check back in a moment."
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {items.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        )}
      </div>
    </Screen>
    </div>
    </>
  );
}
