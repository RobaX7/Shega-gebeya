import { Link, useNavigate } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Product } from '@/lib/types';
import { birr, discountPct, cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import { Price } from '@/components/ui/Price';
import Skeleton from '@/components/ui/Skeleton';
import { categoryIcon } from '@/lib/categoryIcons';

/**
 * Product tile: soft card, immersive image, two-line title, price, one action.
 * All favourite / buy / SMM logic is unchanged.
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
  const nav = useNavigate();
  const [fav, setFav] = useState(!!initialFav);
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  const [popping, setPopping] = useState(false);
  const CategoryIcon = categoryIcon(product.name || '');

  const isSmm = !!product.smm_service_id;
  // Seller titles are user content: show them as written, but let the two-line
  // clamp do the truncating so an emoji can never push the layout around.
  const cleanName = (product.name || '').replace(/\s+/g, ' ').trim();
  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);
  const lowStock = product.stock > 0 && product.stock <= 5;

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

  const handleAction = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (product.stock <= 0) return;
    if (isSmm) { nav(`/product/${product.id}`); return; }
    if (!user) { requireLogin(); return; }
    nav(`/checkout?product=${product.id}`);
  };

  return (
    <div className="press relative flex h-full flex-col overflow-hidden rounded-bento bg-surface shadow-soft">
      <Link to={`/product/${product.id}`} className="block shrink-0" aria-label={cleanName}>
        {/* Neutral bed: a soft wash in light, a plain elevated card in dark, so
            cut-out and white-background artwork stays visible in both themes. */}
        <div className="img-bed relative m-2 mb-0 aspect-[4/5] overflow-hidden rounded-tile ring-1 ring-inset ring-hairline/[0.06]">
          {product.thumbnail && !broken && !loaded && <Skeleton className="absolute inset-0 rounded-tile" />}
          {product.thumbnail && !broken ? (
            <img
              src={product.thumbnail}
              alt={cleanName}
              loading="lazy"
              decoding="async"
              onLoad={() => setLoaded(true)}
              onError={() => { setBroken(true); setLoaded(true); }}
              className={cn(
                'h-full w-full object-cover transition-opacity duration-500',
                loaded ? 'opacity-100' : 'opacity-0'
              )}
            />
          ) : (
            <div className="grid h-full w-full place-items-center text-faint" aria-hidden>
              <CategoryIcon size={26} strokeWidth={1.6} />
            </div>
          )}

          {off > 0 && (
            <span className="absolute left-2 top-2 rounded-full bg-deal px-2 py-0.5 text-[10px] font-semibold text-ondeal shadow-soft">
              −{off}%
            </span>
          )}

          <button
            onClick={toggleFav}
            aria-label={fav ? 'Remove from favourites' : 'Save to favourites'}
            className="press absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-surface/60 text-fg shadow-soft ring-1 ring-inset ring-hairline/10 backdrop-blur-md"
          >
            <Heart
              size={16}
              className={cn(fav ? 'fill-danger text-danger' : 'text-muted', popping && 'heart-pop')}
            />
          </button>

          {product.stock <= 0 && (
            <div className="absolute inset-0 grid place-items-center bg-canvas/55">
              <span className="rounded-full bg-surface px-3 py-1.5 text-[11px] font-semibold text-fg shadow-soft">
                Sold out
              </span>
            </div>
          )}
        </div>
      </Link>

      <div className="flex flex-1 flex-col p-3 pt-2.5">
        <Link to={`/product/${product.id}`} className="flex-1">
          <h3 className="line-clamp-2 min-h-[34px] break-words text-[13.5px] font-medium leading-[1.25] tracking-tight text-fg">
            {cleanName}
          </h3>
          <p className="mt-1 truncate text-[11px] text-muted">
            {lowStock ? <span className="font-medium text-warn">Only {product.stock} left</span>
              : product.brand || (isSmm ? 'Instant delivery' : 'Digital delivery')}
          </p>
          <div className="mt-1.5">
            <Price amount={Number(product.price)} compareAt={product.compare_at_price} size="sm" />
          </div>
        </Link>

        <button
          disabled={product.stock <= 0}
          onClick={handleAction}
          className="press mt-2.5 h-9 w-full rounded-full bg-solid text-[12px] font-semibold text-onbrand disabled:bg-surface2 disabled:text-muted"
        >
          {product.stock <= 0 ? 'Sold out' : 'Buy now'}
        </button>
      </div>
    </div>
  );
}
