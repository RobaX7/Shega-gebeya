import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { useEffect, useState, memo } from 'react';
import { Product } from '@/lib/types';
import { discountPct, cn, productSlug } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import { Price } from '@/components/ui/Price';
import ProductImage from '@/components/ui/ProductImage';
import { categoryIcon } from '@/lib/categoryIcons';
import { favoriteIds, rememberFavorite } from '@/lib/favorites';

/**
 * Product tile: square artwork, title, seller line, price pinned to the bottom.
 * The whole card is the tap target that opens the product page — there is no
 * Buy button here. Favourite / SMM logic is unchanged.
 */
function ProductCard({
  product,
  onFavChange,
  initialFav,
  eager = false
}: {
  product: Product;
  onFavChange?: () => void;
  initialFav?: boolean;
  /** First screen / carousels: load immediately, never lazy. */
  eager?: boolean;
}) {
  const { user } = useAuth();
  const [fav, setFav] = useState(!!initialFav);
  const [popping, setPopping] = useState(false);
  const CategoryIcon = categoryIcon(product.name || '');

  const isSmm = !!product.smm_service_id;
  const cleanName = (product.name || '').replace(/\s+/g, ' ').trim();
  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);
  const seller = product.brand || (isSmm ? 'Service provider' : 'MelaSeek');

  // One shared read for every card on the screen, not one request per card.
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
      to={`/product/${productSlug(product)}`}
      aria-label={cleanName}
      className="press product-card relative flex h-full flex-col overflow-hidden rounded-[24px] border border-edge bg-surface [contain:layout_paint] cv-auto"
    >
      <div className="relative">
        {/* Full-bleed artwork: flush to the card's top, left and right edges.
            The card's own radius does the clipping. */}
        <ProductImage
          src={product.thumbnail || product.images?.[0] || null}
          fallbackSrc={product.images?.[0] || null}
          alt={cleanName}
          icon={CategoryIcon}
          rounded="rounded-none"
          eager={eager}
        />

        {/* Sold out never shrinks or moves the picture: a 12% dim and a pill. */}
        {product.stock <= 0 && (
          <span aria-hidden className="pointer-events-none absolute inset-0 bg-scrim/[0.12]" />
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
          className="press absolute right-2.5 top-2.5 grid h-9 w-9 place-items-center rounded-full bg-chip/85 shadow-soft backdrop-blur-[12px] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/70"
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

      <div className="flex flex-1 flex-col p-3">
        <h3 className="line-clamp-2 min-h-[2.6em] break-words text-[14px] font-medium leading-[1.3] tracking-tight text-fg">
          {cleanName}
        </h3>
        <p className="mt-1 truncate text-[11px] text-muted">{seller}</p>
        <div className="mt-auto pt-2">
          <Price amount={Number(product.price)} compareAt={product.compare_at_price} size="sm" />
        </div>
      </div>
    </Link>
  );
}

export default memo(ProductCard);
