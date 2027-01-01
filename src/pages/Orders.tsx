import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Receipt, ChevronRight, Clock, CheckCircle2, Hourglass, CreditCard } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { cn, orderCode } from '@/lib/utils';
import type { Order } from '@/lib/types';
import { Screen, PageTitle } from '@/components/ui/Screen';
import Segmented from '@/components/ui/Segmented';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonRow } from '@/components/ui/Skeleton';
import { Price } from '@/components/ui/Price';
import ProductImage from '@/components/ui/ProductImage';
import DesktopPage from '@/components/DesktopPage';

type Filter = 'all' | 'pending' | 'paid' | 'delivered';

const STATUS: Record<string, { label: string; tone: string; icon: typeof Clock }> = {
  pending: { label: 'Pending', tone: 'text-warn bg-warn/10', icon: Clock },
  payment_pending: { label: 'Awaiting payment', tone: 'text-warn bg-warn/10', icon: CreditCard },
  paid: { label: 'Paid', tone: 'text-ok bg-ok/10', icon: CheckCircle2 },
  processing: { label: 'Processing', tone: 'text-muted bg-surface2', icon: Hourglass },
  completed: { label: 'Completed', tone: 'text-ok bg-ok/10', icon: CheckCircle2 },
  cancelled: { label: 'Cancelled', tone: 'text-danger bg-danger/10', icon: Clock },
  refunded: { label: 'Refunded', tone: 'text-muted bg-surface2', icon: Clock }
};

function StatusChip({ status }: { status: string }) {
  const meta = STATUS[status] ?? { label: status.replace('_', ' '), tone: 'text-muted bg-surface2', icon: Clock };
  const Icon = meta.icon;
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold', meta.tone)}>
      <Icon size={11} strokeWidth={2.6} />
      {meta.label}
    </span>
  );
}

export default function Orders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<Filter>('all');

  useEffect(() => {
    (async () => {
      if (!user) return;
      const { data } = await supabase
        .from('orders')
        .select(`
          *,
          order_items (
            products (
              thumbnail,
              images
            )
          )
        `)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (data) setOrders(data);
      setLoading(false);
    })();
  }, [user]);

  const filteredOrders = orders.filter((o) => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'pending') return o.status.includes('pending') || o.status.includes('processing');
    if (activeFilter === 'paid') return o.status === 'paid' || o.status === 'completed';
    if (activeFilter === 'delivered') return o.status === 'delivered' || o.status === 'completed';
    return true;
  });

  const filterItems: { key: Filter; label: string; n?: number }[] = [
    { key: 'all', label: 'All', n: orders.length },
    { key: 'pending', label: 'Pending' },
    { key: 'paid', label: 'Paid' },
    { key: 'delivered', label: 'Delivered' }
  ];

  return (
    <>
    {/* ================= DESKTOP VIEW (>=1024px) ================= */}
    <DesktopPage
      title="Your orders"
      subtitle="Track and manage every purchase."
      actions={
        <div className="flex items-center gap-1 rounded-full bg-surface2 p-1" role="tablist" aria-label="Order filters">
          {filterItems.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={activeFilter === f.key}
              onClick={() => setActiveFilter(f.key)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[14px] font-medium transition-colors',
                activeFilter === f.key ? 'bg-surface font-semibold text-fg shadow-soft' : 'text-muted hover:text-fg'
              )}
            >
              {f.label}
              {typeof f.n === 'number' && f.key === 'all' && (
                <span className="tnum text-[12px] text-faint">{f.n}</span>
              )}
            </button>
          ))}
        </div>
      }
    >
      {loading ? (
        <div className="grid grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="d-card p-4">
              <div className="flex items-center gap-4">
                <div className="h-16 w-16 shrink-0 rounded-[16px] bg-surface2" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-20 rounded bg-surface2" />
                  <div className="h-5 w-28 rounded bg-surface2" />
                  <div className="h-3 w-24 rounded bg-surface2" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="d-card">
          <EmptyState
            icon={<Receipt size={24} />}
            title="No orders here yet"
            body="When you buy something it shows up in this list with its delivery status."
            action={
              <Link to="/categories" className="d-btn d-btn-primary h-11 px-6 text-[14px]">
                Browse products
              </Link>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 wide:grid-cols-3">
          {filteredOrders.map((o) => {
            const firstItem = o.order_items?.[0];
            const gallery: string[] = Array.isArray(firstItem?.products?.images) ? firstItem.products.images : [];
            const productImage = firstItem?.products?.thumbnail || gallery[0] || null;
            const fallbackImage = gallery[0] && gallery[0] !== productImage ? gallery[0] : null;
            const name = firstItem?.product_name || firstItem?.products?.name || null;
            return (
              <Link key={o.id} to={`/orders/${o.id}`} className="d-card d-lift group flex items-center gap-4 p-4">
                <ProductImage
                  src={productImage}
                  fallbackSrc={fallbackImage}
                  icon={Receipt}
                  rounded="rounded-[16px]"
                  className="h-[72px] w-[72px] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="tnum text-[12px] font-medium text-faint">{orderCode(o.id)}</p>
                  {name && <p className="mt-0.5 truncate text-[15px] font-semibold text-fg">{name}</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Price amount={Number(o.total)} size="sm" />
                    <StatusChip status={o.status} />
                  </div>
                  <p className="mt-1 text-[12.5px] text-muted">
                    {new Date(o.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                </div>
                <ChevronRight size={18} className="shrink-0 text-faint transition-transform group-hover:translate-x-0.5" />
              </Link>
            );
          })}
        </div>
      )}
    </DesktopPage>

    {/* ================= MOBILE + TABLET VIEW (unchanged) ================= */}
    <div className="desk:hidden">
    <Screen>
      <PageTitle
        eyebrow="Account"
        title="Your orders"
        muted="Track and manage"
        className="lg:px-0 lg:pt-6"
      />

      <div className="mt-4">
        <Segmented<Filter>
          className="lg:mx-0 lg:px-0"
          items={[
            { key: 'all', label: 'All', count: orders.length },
            { key: 'pending', label: 'Pending' },
            { key: 'paid', label: 'Paid' },
            { key: 'delivered', label: 'Delivered' }
          ]}
          value={activeFilter}
          onChange={setActiveFilter}
        />
      </div>

      <div className="mt-4 px-5 lg:mx-0 lg:max-w-none lg:px-0">
        {loading ? (
          <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0 xl:grid-cols-3">
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : filteredOrders.length === 0 ? (
          <EmptyState
            icon={<Receipt size={24} />}
            title="No orders here yet"
            body="When you buy something it shows up in this list with its delivery status."
            action={
              <Link to="/categories" className="press inline-flex h-12 items-center rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand">
                Browse products
              </Link>
            }
          />
        ) : (
          <div className="space-y-2.5 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0 xl:grid-cols-3">
            {filteredOrders.map((o) => {
              const firstItem = o.order_items?.[0];
              // Stored files are often bare R2 keys; ProductImage signs them
              // (and falls back to the original file) instead of using them raw.
              const gallery: string[] = firstItem?.products?.images ?? [];
              const productImage = firstItem?.products?.thumbnail || gallery[0] || null;
              const fallbackImage = gallery[0] && gallery[0] !== productImage ? gallery[0] : null;
              return (
                <Link
                  key={o.id}
                  to={`/orders/${o.id}`}
                  className="press card flex items-center gap-3 p-3"
                >
                  <ProductImage
                    src={productImage}
                    fallbackSrc={fallbackImage}
                    icon={Receipt}
                    rounded="rounded-tile"
                    className="h-14 w-14 shrink-0"
                  />

                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-faint">
                      {orderCode(o.id)}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <Price amount={Number(o.total)} size="sm" />
                      <StatusChip status={o.status} />
                    </div>
                    <p className="mt-0.5 truncate text-[11.5px] text-muted">
                      {new Date(o.created_at).toLocaleDateString(undefined, {
                        day: 'numeric', month: 'short', year: 'numeric'
                      })}
                    </p>
                  </div>

                  <ChevronRight size={18} className="shrink-0 text-faint" />
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </Screen>
    </div>
    </>
  );
}
