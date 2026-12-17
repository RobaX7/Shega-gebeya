import { Link, useNavigate } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { Product } from '@/lib/types';
import { birr, discountPct } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import { useEffect, useState } from 'react';
import { resolveMediaUrl } from '@/lib/media';

export default function ProductCard({
  product,
  onFavChange,
  initialFav
}: {
  product: Product;
  onFavChange?: () => void;
  initialFav?: boolean;
}) {
  const { user } = useAuth();
  const nav = useNavigate();
  const [fav, setFav] = useState(!!initialFav);
  const [thumb, setThumb] = useState<string | null>(null);

  // Thumbnails can be https URLs or R2 keys; resolve keys before painting.
  useEffect(() => {
    let alive = true;
    setThumb(null);
    resolveMediaUrl(product.thumbnail || product.images?.[0] || null).then((url) => {
      if (alive) setThumb(url);
    });
    return () => { alive = false; };
  }, [product.thumbnail, product.images]);

  const isSmm = !!product.smm_service_id;
  // Desktop only: titles without emoji (they render as empty boxes on Windows)
  const cleanName = product.name.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/\s+/g, ' ').trim();
  const tags: { t: string; c: string }[] = [];
  if (product.validity_days) tags.push({ t: `${product.validity_days} days`, c: 'bg-blue-50 text-blue-700' });
  if (product.brand) tags.push({ t: product.brand, c: 'bg-purple-50 text-purple-700' });
  if (isSmm) tags.push({ t: 'Boost', c: 'bg-amber-50 text-amber-700' });
  if (product.stock > 0 && product.stock <= 5) tags.push({ t: `${product.stock} left`, c: 'bg-rose-50 text-rose-700' });
  const off = discountPct(
    Number(product.price),
    product.compare_at_price ? Number(product.compare_at_price) : null
  );

  useEffect(() => {
    if (initialFav !== undefined) return;
    if (!user) return;
    supabase
      .from('favorites')
      .select('id')
      .eq('user_id', user.id)
      .eq('product_id', product.id)
      .maybeSingle()
      .then(({ data }) => setFav(!!data));
  }, [user, product.id, initialFav]);

  const toggleFav = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) { requireLogin(); return; }
    if (fav) {
      await supabase.from('favorites').delete().eq('user_id', user.id).eq('product_id', product.id);
      setFav(false);
    } else {
      await supabase.from('favorites').insert({ user_id: user.id, product_id: product.id });
      setFav(true);
    }
    onFavChange?.();
  };

  const handleAction = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (product.stock <= 0) return;
    // SMM needs a target link first, so those open the product page.
    if (isSmm) {
      nav(`/product/${product.id}`);
      return;
    }
    if (!user) { requireLogin(); return; }
    nav(`/checkout?product=${product.id}`);
  };

  return (
    // Added h-full and flex flex-col for uniform heights
    <div className="h-full flex flex-col bg-white rounded-3xl overflow-hidden shadow-apple transition-all duration-300 lg:rounded-2xl lg:border lg:border-ink-900/[0.06] lg:hover:-translate-y-1 lg:hover:shadow-apple-lg">
      <Link to={`/product/${product.id}`} className="block active:opacity-90 shrink-0">
        <div className="relative aspect-square lg:aspect-[5/4] bg-ink-50">
          {thumb ? (
            <img
              src={thumb}
              alt={product.name}
              loading="lazy"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-ink-300 text-xs">
              No image
            </div>
          )}

          {off > 0 && (
            <span className="absolute top-3 left-3 bg-ink-900 lg:bg-red-500 text-white text-[10px] font-bold px-2.5 py-1 rounded-full shadow-sm">
              {off}% OFF
            </span>
          )}

          <button
            onClick={toggleFav}
            className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/80 backdrop-blur-md flex items-center justify-center shadow-sm active:scale-90 transition"
            aria-label="Favorite"
          >
            <Heart
              size={15}
              className={fav ? 'fill-red-500 text-red-500' : 'text-ink-400'}
            />
          </button>

          {product.stock <= 0 && (
            <div className="absolute inset-0 bg-white/60 backdrop-blur-[2px] flex items-center justify-center">
              <span className="text-ink-900 bg-white px-3 py-1.5 rounded-full text-[11px] font-bold shadow-sm">
                Sold Out
              </span>
            </div>
          )}
        </div>
      </Link>

      {/* flex-1 pushes the button to the bottom */}
      <div className="p-3.5 flex flex-col flex-1">
        <Link to={`/product/${product.id}`} className="flex-1">
          <h3 className="text-[13px] font-semibold text-ink-900 line-clamp-2 leading-tight tracking-tight h-9 lg:text-[14px] lg:h-10 lg:leading-snug">
            <span className="lg:hidden">{product.name}</span>
            <span className="hidden lg:inline">{cleanName}</span>
          </h3>

          <div className="hidden lg:flex mt-2 gap-1.5 h-5 overflow-hidden">
            {tags.slice(0, 2).map((t) => (
              <span key={t.t} className={`px-2 h-5 rounded-md ${t.c} text-[11px] font-semibold flex items-center whitespace-nowrap`}>
                {t.t}
              </span>
            ))}
          </div>
          
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-[16px] lg:text-[19px] font-bold text-brand-600 tracking-tight">
              {birr(product.price)}
            </span>
            {product.compare_at_price && Number(product.compare_at_price) > Number(product.price) && (
              <span className="text-[11px] text-ink-300 line-through font-medium">
                {birr(product.compare_at_price)}
              </span>
            )}
          </div>
        </Link>

        <button
          disabled={product.stock <= 0}
          onClick={handleAction}
          className="mt-3 w-full h-9 lg:h-10 rounded-full bg-ink-900 lg:hover:bg-ink-500 text-white text-[12px] lg:text-[13px] font-semibold flex items-center justify-center gap-1 active:scale-[0.98] transition disabled:opacity-40"
        >
          Buy Now
        </button>
      </div>
    </div>
  );
}
