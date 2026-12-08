import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';

type Task = { key: string; label: string; count: number; to: string };

export default function AdminDashboard() {
  const [stats, setStats] = useState({ users: 0, products: 0, categories: 0, orders: 0, revenue: 0, pending: 0, completed: 0, lowStock: 0 });
  const [tasks, setTasks] = useState<Task[] | null>(null);

  useEffect(() => {
    (async () => {
      const count = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true });

      const [u, p, c, o, paidOrders, pend, comp, low, apps, prodApprovals, wd, refunds, wallet, disputes] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('products').select('id', { count: 'exact', head: true }),
        supabase.from('categories').select('id', { count: 'exact', head: true }),
        supabase.from('orders').select('id', { count: 'exact', head: true }),
        supabase.from('orders').select('total').in('status', ['paid', 'completed', 'processing']),
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'payment_pending'),
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
        supabase.from('products').select('id', { count: 'exact', head: true }).lt('stock', 5),
        count('seller_applications').eq('status', 'pending'),
        count('products').eq('is_seller_product', true).eq('approval_status', 'pending'),
        count('withdrawals').eq('status', 'pending'),
        count('refund_requests').eq('status', 'pending'),
        count('wallet_requests').eq('status', 'pending'),
        count('deals').eq('status', 'disputed')
      ]);

      const revenue = (paidOrders.data ?? []).reduce((s, r: any) => s + Number(r.total ?? 0), 0);
      setStats({
        users: u.count ?? 0,
        products: p.count ?? 0,
        categories: c.count ?? 0,
        orders: o.count ?? 0,
        revenue,
        pending: pend.count ?? 0,
        completed: comp.count ?? 0,
        lowStock: low.count ?? 0
      });

      // Every table can come back empty or missing; a missing one simply shows 0.
      setTasks([
        { key: 'payments', label: 'Payments to confirm', count: pend.count ?? 0, to: '/admin/orders' },
        { key: 'apps', label: 'Seller applications', count: apps.count ?? 0, to: '/admin/sellers?tab=applications' },
        { key: 'approvals', label: 'Products awaiting approval', count: prodApprovals.count ?? 0, to: '/admin/sellers?tab=products' },
        { key: 'withdrawals', label: 'Payouts to send', count: wd.count ?? 0, to: '/admin/wallet' },
        { key: 'refunds', label: 'Refund requests', count: refunds.count ?? 0, to: '/admin/sellers?tab=refunds' },
        { key: 'wallet', label: 'Old top-up requests', count: wallet.count ?? 0, to: '/admin/wallet' },
        { key: 'disputes', label: 'Open disputes', count: disputes.count ?? 0, to: '/admin/disputes' }
      ]);
    })();
  }, []);

  const waiting = (tasks ?? []).filter((t) => t.count > 0);
  const totalWaiting = waiting.reduce((n, t) => n + t.count, 0);

  const cards = [
    { label: 'Revenue', value: birr(stats.revenue) },
    { label: 'Orders', value: stats.orders },
    { label: 'Users', value: stats.users },
    { label: 'Products', value: stats.products },
    { label: 'Completed', value: stats.completed },
    { label: 'Low stock', value: stats.lowStock }
  ];

  return (
    <div className="space-y-4">
      <section>
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-[13px] font-bold text-ink-900">Needs you</h2>
          {tasks && <p className="text-[11px] text-ink-500">{totalWaiting} item{totalWaiting === 1 ? '' : 's'}</p>}
        </div>

        {!tasks ? (
          <div className="mt-2 space-y-2">
            <div className="h-12 rounded-xl bg-white shadow-sm" />
            <div className="h-12 rounded-xl bg-white shadow-sm" />
          </div>
        ) : waiting.length === 0 ? (
          <div className="mt-2 flex items-center gap-2 rounded-2xl bg-white p-4 shadow-sm">
            <CheckCircle2 size={18} className="text-brand-600" />
            <p className="text-[13px] font-semibold text-ink-800">All clear — nothing is waiting on you.</p>
          </div>
        ) : (
          <div className="mt-2 divide-y divide-ink-900/[0.06] overflow-hidden rounded-2xl bg-white shadow-sm">
            {waiting.map((t) => (
              <Link key={t.key} to={t.to} className="flex items-center gap-3 px-4 py-3 active:bg-ink-900/[0.03]">
                <span className="grid h-7 min-w-7 place-items-center rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">
                  {t.count}
                </span>
                <span className="flex-1 text-[13px] font-semibold text-ink-800">{t.label}</span>
                <ArrowRight size={14} className="text-ink-400" />
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="px-1 text-[13px] font-bold text-ink-900">At a glance</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {cards.map((c) => (
            <div key={c.label} className="rounded-2xl bg-white p-3.5 shadow-card">
              <p className="text-[11px] text-ink-500">{c.label}</p>
              <p className="mt-2 text-[19px] font-bold leading-none text-ink-900">{c.value}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
