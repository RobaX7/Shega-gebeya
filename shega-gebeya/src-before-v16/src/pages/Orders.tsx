import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Receipt } from 'lucide-react';
import Header from '@/components/Header';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { birr } from '@/lib/utils';
import type { Order } from '@/lib/types';

const badge: Record<string, string> = {
  pending: 'bg-ink-900/10 text-ink-700',
  payment_pending: 'bg-amber-100 text-amber-800',
  paid: 'bg-brand-100 text-brand-800',
  completed: 'bg-brand-600 text-white',
  cancelled: 'bg-red-100 text-red-700',
  refunded: 'bg-blue-100 text-blue-700',
  processing: 'bg-amber-100 text-amber-800'
};

export default function Orders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (!user) return;
      const { data } = await supabase.from('orders').select('*').eq('user_id', user.id).order('created_at', { ascending: false });
      setOrders(data ?? []); setLoading(false);
    })();
  }, [user]);

  return (
    <>
      <Header />
      <div className="px-4 pb-24 lg:max-w-5xl lg:mx-auto">
        <h1 className="text-xl font-bold pt-2 lg:text-[28px]">Your orders</h1>
        {loading ? <p className="mt-6 text-sm text-ink-500">Loading…</p> : orders.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto"><Receipt size={24} className="text-ink-500" /></div>
            <p className="mt-4 font-semibold">No orders yet</p>
          </div>
        ) : (
          <div className="mt-4 space-y-2 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
            {orders.map((o) => (
              <Link key={o.id} to={`/orders/${o.id}`} className="block bg-white rounded-2xl p-4 shadow-card lg:border lg:border-ink-900/[0.06] lg:hover:shadow-apple-lg transition">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-ink-500">#{o.id.slice(0, 8)}</p>
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${badge[o.status]}`}>{o.status.replace('_', ' ')}</span>
                </div>
                <p className="mt-2 font-semibold">{birr(o.total)}</p>
                <p className="text-[11px] text-ink-500 mt-1">{new Date(o.created_at).toLocaleString()}</p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
