import { useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import Header from '@/components/Header';
import ProductCard from '@/components/ProductCard';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import type { Product } from '@/lib/types';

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
    setItems(((data ?? []) as any).map((r: any) => r.product).filter(Boolean));
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [user]);

  return (
    <>
      <Header />
      <div className="px-4 pb-24">
        <h1 className="text-xl font-bold pt-2 lg:text-[28px]">Favorites</h1>
        {loading ? (
          <p className="mt-6 text-sm text-ink-500">Loading…</p>
        ) : items.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto">
              <Heart size={24} className="text-ink-500" />
            </div>
            <p className="mt-4 font-semibold">No favorites yet</p>
            <p className="text-xs text-ink-500 mt-1">
              Tap the heart on any product to save it here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 mt-4 product-grid">
            {items.map((p) => (
              <ProductCard key={p.id} product={p} initialFav onFavChange={load} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
