import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Product } from '@/lib/types';
import { discountPct, cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import { Price } from '@/components/ui/Price';
import Skeleton from '@/components/ui/Skeleton';
import { categoryIcon } from '@/lib/categoryIcons';

/**
 * Product tile: square artwork, title, seller line, price. The whole card is
 * the tap target that opens the product page — there is no Buy button here.
 * Favourite / SMM logic is unchanged.
 */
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
  const [fav, setFav] = useState(!!initialFav);
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  const [popping, setPopping] = useState(false);
  const CategoryIcon = categoryIcon(product.name || '');

  const isSmm = !!product.smm_service_id;
  const cleanName = (product.name || '').replace(/\s+/g, ' ').trim();
  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);
  const seller = product.brand || (isSmm ? 'Service provider' : 'Shega Gebeya');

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
    setPopping(true);
    setTimeout(() => setPopping(false), 340);
    if (fav) {
      await supabase.from('favorites').delete().eq('user_id', user.id).eq('product_id', product.id);
      setFav(false);
    } else {
      await supabase.from('favorites').insert({ user_id: user.id, product_id: product.id });
      setFav(true);
    }
    onFavChange?.();
  };

  return (
    <Link
      to={`/product/${product.id}`}
      aria-label={cleanName}
      className="press relative flex h-full flex-col overflow-hidden rounded-[20px] border border-hairline/[0.06] bg-surface"
    >
      <div className="img-bed relative aspect-square overflow-hidden">
        {product.thumbnail && !broken && !loaded && <Skeleton className="absolute inset-0 rounded-none" />}
        {product.thumbnail && !broken ? (
          <img
            src={product.thumbnail}
            alt={cleanName}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => { setBroken(true); setLoaded(true); }}
            className={cn(
              'h-full w-full object-contain transition-opacity duration-500',
              loaded ? 'opacity-100' : 'opacity-0'
            )}
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-faint" aria-hidden>
            <CategoryIcon size={28} strokeWidth={1.6} />
          </div>
        )}

        {product.stock <= 0 ? (
          <span className="absolute left-2.5 top-2.5 rounded-full bg-surface/90 px-2 py-0.5 text-[10px] font-semibold text-fg backdrop-blur-sm">
            Sold out
          </span>
        ) : off > 0 ? (
          <span className="absolute left-2.5 top-2.5 rounded-full bg-deal px-2 py-0.5 text-[10px] font-semibold text-ondeal">
            −{off}%
          </span>
        ) : null}

        <button
          onClick={toggleFav}
          aria-label={fav ? 'Remove from favourites' : 'Save to favourites'}
          className="press absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center rounded-full bg-white/85 shadow-soft backdrop-blur-md"
        >
          <Heart
            size={15}
            className={cn(fav ? 'fill-danger text-danger' : 'text-inkcard', popping && 'heart-pop')}
          />
        </button>
      </div>

      <div className="flex flex-1 flex-col p-3">
        <h3 className="line-clamp-2 min-h-[2.6em] break-words text-[14px] font-medium leading-[1.3] tracking-tight text-fg">
          {cleanName}
        </h3>
        <p className="mt-1 truncate text-[11px] text-muted">{seller}</p>
        <div className="mt-auto pt-1.5">
          <Price amount={Number(product.price)} compareAt={product.compare_at_price} size="sm" />
        </div>
      </div>
    </Link>
  );
}
