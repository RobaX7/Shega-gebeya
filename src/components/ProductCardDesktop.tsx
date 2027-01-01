import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { useEffect, useState, memo } from 'react';
import { Product } from '@/lib/types';
import { discountPct, cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import ProductImage from '@/components/ui/ProductImage';
import { categoryIcon } from '@/lib/categoryIcons';
import { favoriteIds, rememberFavorite } from '@/lib/favorites';
import { displayTitle } from '@/lib/displayTitle';

/** Desktop price: 20px bold whole number, decimals at the same size, old price grey struck. */
function DesktopPrice({ amount, compareAt }: { amount: number; compareAt?: number | null }) {
  const value = Number(amount) || 0;
  const [whole, cents] = value.toFixed(2).split('.');
  const grouped = Number(whole).toLocaleString('en-US');
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className="tnum whitespace-nowrap text-[20px] font-bold leading-none tracking-tight text-fg">
        <span className="mr-1 text-[13px] font-semibold text-muted">ETB</span>
        {grouped}
        <span className="text-[20px] font-semibold">.{cents}</span>
      </span>
      {compareAt && compareAt > value ? (
        <span className="tnum whitespace-nowrap text-[13px] font-normal text-muted line-through">
          ETB {Number(compareAt).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Desktop product tile: white card, 20px radius, square artwork, title exactly
 * two lines, seller, 20px price. Discount badge top left, heart top right.
 * Favourite logic is unchanged from the mobile card.
 */
function ProductCardDesktop({
  product,
  onFavChange,
  initialFav,
  eager = false
}: {
  product: Product;
  onFavChange?: () => void;
  initialFav?: boolean;
  eager?: boolean;
}) {
  const { user } = useAuth();
  const [fav, setFav] = useState(!!initialFav);
  const [popping, setPopping] = useState(false);
  const CategoryIcon = categoryIcon(product.name || '');

  const isSmm = !!product.smm_service_id;
  const cleanName = displayTitle(product.name);
  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);
  const seller = product.brand || (isSmm ? 'Service provider' : 'MelaSeek');

  useEffect(() => {
    if (initialFav !== undefined) return;
    if (!user) return;
    let alive = true;
    favoriteIds(user.id)
      .then((ids) => { if (alive) setFav(ids.has(product.id)); })
      .catch(() => {});
    return () => { alive = false; };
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
      rememberFavorite(user.id, product.id, false);
    } else {
      await supabase.from('favorites').insert({ user_id: user.id, product_id: product.id });
      setFav(true);
      rememberFavorite(user.id, product.id, true);
    }
    onFavChange?.();
  };

  return (
    <Link
      to={`/product/${product.id}`}
      aria-label={cleanName}
      className="d-lift group relative flex h-full flex-col overflow-hidden rounded-[20px] border border-edge bg-surface [contain:layout_paint] cv-auto"
    >
      <div className="relative aspect-square overflow-hidden">
        <ProductImage
          src={product.thumbnail || product.images?.[0] || null}
          fallbackSrc={product.images?.[0] || null}
          alt={cleanName}
          icon={CategoryIcon}
          rounded="rounded-none"
          eager={eager}
          imageClassName="transition-transform duration-500 group-hover:scale-[1.03]"
        />

        {product.stock <= 0 && (
          <span aria-hidden className="pointer-events-none absolute inset-0 bg-scrim/[0.12]" />
        )}

        {product.stock <= 0 ? (
          <span className="absolute left-3 top-3 rounded-full bg-surface/90 px-2.5 py-1 text-[12px] font-semibold text-fg backdrop-blur-sm">
            Sold out
          </span>
        ) : off > 0 ? (
          <span className="absolute left-3 top-3 rounded-full bg-accent px-2.5 py-1 text-[12px] font-semibold text-onbrand">
            −{off}%
          </span>
        ) : null}

        <button
          onClick={toggleFav}
          aria-label={fav ? 'Remove from favourites' : 'Save to favourites'}
          className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-chip/90 shadow-[0_1px_3px_rgba(0,0,0,0.12)] backdrop-blur-[12px] transition-transform duration-200 hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Heart
            size={16}
            strokeWidth={2}
            className={cn(
              fav ? 'fill-danger-solid text-danger-solid' : 'text-onchip',
              popping && 'heart-pop'
            )}
          />
        </button>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h3 className="line-clamp-2 min-h-[2.7em] break-words text-[15px] font-semibold leading-[1.35] tracking-tight text-fg">
          {cleanName}
        </h3>
        <p className="mt-1 truncate text-[13px] text-muted">{seller}</p>
        <div className="mt-auto pt-3">
          <DesktopPrice amount={Number(product.price)} compareAt={product.compare_at_price} />
        </div>
      </div>
    </Link>
  );
}

export default memo(ProductCardDesktop);
