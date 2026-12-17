import { Link } from 'react-router-dom';
import { Heart, Minus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Product } from '@/lib/types';
import { discountPct, cn, birr } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { requireLogin } from '@/lib/requireLogin';
import { Price } from '@/components/ui/Price';
import ProductImage from '@/components/ui/ProductImage';
import { categoryIcon } from '@/lib/categoryIcons';

const NEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Desktop storefront card: rounded 16px surface, soft shadow, subtle border.
 * Brand mark + name, NEW (or discount) badge, stock status line, bold price.
 * With `showQty`, a quantity stepper and the live total sit under the card.
 * Favourite logic is unchanged.
 */
export default function ProductCardDesktop({
  product,
  onFavChange,
  initialFav,
  eager = false,
  showQty = false
}: {
  product: Product;
  onFavChange?: () => void;
  initialFav?: boolean;
  eager?: boolean;
  showQty?: boolean;
}) {
  const { user } = useAuth();
  const [fav, setFav] = useState(!!initialFav);
  const [popping, setPopping] = useState(false);
  const [qty, setQty] = useState(1);
  const CategoryIcon = categoryIcon(product.name || '');

  const isSmm = !!product.smm_service_id;
  const cleanName = (product.name || '').replace(/\s+/g, ' ').trim();
  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);
  const brand = product.brand || (isSmm ? 'Service provider' : 'Shega Gebeya');
  const inStock = product.stock > 0;
  const isNew = !!product.created_at && Date.now() - new Date(product.created_at).getTime() < NEW_WINDOW_MS;
  const status = !inStock ? 'Sold out' : isSmm ? 'Instant delivery' : 'In stock';
  const maxQty = Math.max(1, isSmm && product.smm_max ? product.smm_max : product.stock || 1);
  const unit = Number(product.price);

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
    <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-hairline/[0.07] bg-surface shadow-soft transition duration-300 ease-out hover:-translate-y-1 hover:border-hairline/[0.12] hover:shadow-lift">
      <Link to={`/product/${product.id}`} aria-label={cleanName} className="flex flex-1 flex-col focus:outline-none">
        <div className="relative">
          <ProductImage
            src={product.thumbnail || product.images?.[0] || null}
            fallbackSrc={product.images?.[0] || null}
            alt={cleanName}
            icon={CategoryIcon}
            rounded="rounded-none"
            eager={eager}
            imageClassName="transition-transform duration-500 group-hover:scale-[1.04]"
          />

          {!inStock && (
            <span aria-hidden className="pointer-events-none absolute inset-0 bg-scrim/[0.16]" />
          )}

          {!inStock ? (
            <span className="absolute left-3 top-3 rounded-full bg-surface/95 px-2.5 py-1 text-[11px] font-semibold text-fg shadow-soft backdrop-blur-sm">
              Sold out
            </span>
          ) : isNew ? (
            <span className="absolute left-3 top-3 rounded-full bg-solid px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-onbrand shadow-soft">
              New
            </span>
          ) : off > 0 ? (
            <span className="absolute left-3 top-3 rounded-full bg-accent/12 px-2.5 py-1 text-[10.5px] font-bold text-accent ring-1 ring-inset ring-accent/25 backdrop-blur-sm">
              Save {off}%
            </span>
          ) : null}
        </div>

        <div className="flex flex-1 flex-col p-4">
          <div className="flex items-center gap-2">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-accent/10 text-[11px] font-bold leading-none text-accent">
              {brand.trim().charAt(0).toUpperCase() || 'S'}
            </span>
            <span className="truncate text-[11.5px] font-medium text-muted">{brand}</span>
          </div>

          <h3 className="mt-2 line-clamp-2 min-h-[2.7em] break-words text-[14.5px] font-semibold leading-[1.35] tracking-tight text-fg">
            {cleanName}
          </h3>

          <p className={cn('mt-2 flex items-center gap-1.5 text-[11.5px] font-medium', inStock ? 'text-accent' : 'text-faint')}>
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', inStock ? 'bg-accent' : 'bg-faint')} />
            {status}
            {inStock && product.stock > 0 && product.stock < 50 && !isSmm ? (
              <span className="text-faint">· {product.stock} left</span>
            ) : null}
          </p>

          <div className="mt-auto pt-3">
            <Price amount={unit} compareAt={product.compare_at_price} size="sm" />
          </div>
        </div>
      </Link>

      <button
        onClick={toggleFav}
        aria-label={fav ? 'Remove from favourites' : 'Save to favourites'}
        className="press absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-chip/85 shadow-soft backdrop-blur-[12px] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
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

      {showQty && inStock && (
        <div className="relative z-10 flex items-center justify-between gap-2 border-t border-hairline/[0.07] px-4 py-3">
          <div className="inline-flex shrink-0 items-center rounded-full bg-surface2 p-0.5">
            <button
              type="button"
              aria-label="Decrease quantity"
              onClick={() => setQty((q) => Math.max(1, q - (isSmm ? 100 : 1)))}
              disabled={qty <= 1}
              className="press grid h-7 w-7 place-items-center rounded-full bg-surface text-fg shadow-soft disabled:opacity-40"
            >
              <Minus size={13} strokeWidth={2.4} />
            </button>
            <span className="tnum w-9 text-center text-[13px] font-semibold text-fg">{qty}</span>
            <button
              type="button"
              aria-label="Increase quantity"
              onClick={() => setQty((q) => Math.min(maxQty, q + (isSmm ? 100 : 1)))}
              disabled={qty >= maxQty}
              className="press grid h-7 w-7 place-items-center rounded-full bg-surface text-fg shadow-soft disabled:opacity-40"
            >
              <Plus size={13} strokeWidth={2.4} />
            </button>
          </div>
          <div className="min-w-0 text-right leading-tight">
            <p className="text-[9.5px] font-semibold uppercase tracking-wide text-faint">Total</p>
            <p className="tnum whitespace-nowrap text-[13px] font-bold tracking-tight text-fg">{birr(unit * qty)}</p>
          </div>
        </div>
      )}
    </article>
  );
}
