import { useEffect, useState } from 'react';
import { Flame } from 'lucide-react';
import ProductCard from '@/components/ProductCard';
import { supabase } from '@/lib/supabase';
import { publicProducts } from '@/lib/productVisibility';
import type { Product } from '@/lib/types';
import { Screen, PageTitle } from '@/components/ui/Screen';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { HotDealsTitle } from '@/components/ui/HotFlame';

/** Every product an admin marked as a hot deal, in one place. */
export default function HotDeals() {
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
  );
}
