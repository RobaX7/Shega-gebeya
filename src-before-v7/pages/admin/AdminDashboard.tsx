import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';

export default function AdminDashboard() {
  const [stats, setStats] = useState({ users: 0, products: 0, categories: 0, orders: 0, revenue: 0, pending: 0, completed: 0, lowStock: 0 });

  useEffect(() => {
    (async () => {
      const [u, p, c, o, paidOrders, pend, comp, low] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('products').select('id', { count: 'exact', head: true }),
        supabase.from('categories').select('id', { count: 'exact', head: true }),
        supabase.from('orders').select('id', { count: 'exact', head: true }),
        supabase.from('orders').select('total').in('status', ['paid', 'completed', 'processing']),
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'payment_pending'),
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
        supabase.from('products').select('id', { count: 'exact', head: true }).lt('stock', 5)
      ]);
      const revenue = (paidOrders.data ?? []).reduce((s, r: any) => s + Number(r.total ?? 0), 0);
      setStats({ users: u.count ?? 0, products: p.count ?? 0, categories: c.count ?? 0, orders: o.count ?? 0, revenue, pending: pend.count ?? 0, completed: comp.count ?? 0, lowStock: low.count ?? 0 });
    })();
  }, []);

  const cards = [
    { label: 'Users', value: stats.users },
    { label: 'Products', value: stats.products },
    { label: 'Categories', value: stats.categories },
    { label: 'Orders', value: stats.orders },
    { label: 'Revenue', value: birr(stats.revenue) },
    { label: 'Pending payments', value: stats.pending },
    { label: 'Completed', value: stats.completed },
    { label: 'Low stock', value: stats.lowStock }
  ];

  return <div className="grid grid-cols-2 gap-3">{cards.map((c) => (
    <div key={c.label} className="bg-white rounded-2xl p-4 shadow-card">
      <p className="text-xs text-ink-500">{c.label}</p>
      <p className="text-xl font-bold mt-1">{c.value}</p>
    </div>
  ))}</div>;
}
