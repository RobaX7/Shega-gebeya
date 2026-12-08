import { useEffect, useState } from 'react';
import { NavLink, Outlet, Navigate, Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import {
  LayoutDashboard, Package, Tag, Users, Receipt, ArrowLeft, CreditCard, Search,
  Wallet, Lock, Megaphone, Settings, ShoppingCart, Zap, Store, Scale, Archive
} from 'lucide-react';
import { isUnlocked, lockAdmin } from '@/lib/adminLock';

// Grouped by the job you are doing, so the panel reads as five small toolbars
// instead of one wall of sixteen icons.
const groups: { title: string; items: { to: string; label: string; icon: typeof Package; end?: boolean }[] }[] = [
  {
    title: 'Overview',
    items: [
      { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/admin/lookup', label: 'Lookup', icon: Search }
    ]
  },
  {
    title: 'Sales',
    items: [
      { to: '/admin/orders', label: 'Orders', icon: Receipt },
      { to: '/admin/payments', label: 'Payments', icon: CreditCard },
      { to: '/admin/wallet', label: 'Wallet', icon: Wallet },
      { to: '/admin/disputes', label: 'Disputes', icon: Scale }
    ]
  },
  {
    title: 'Sellers',
    items: [{ to: '/admin/sellers', label: 'Sellers', icon: Store }]
  },
  {
    title: 'Catalogue',
    items: [
      { to: '/admin/products', label: 'Products', icon: Package },
      { to: '/admin/categories', label: 'Categories', icon: Tag },
      { to: '/admin/archive', label: 'Archive', icon: Archive }
    ]
  },
  {
    title: 'People',
    items: [{ to: '/admin/users', label: 'Users', icon: Users }]
  },
  {
    title: 'Tools',
    items: [
      { to: '/admin/smm', label: 'SMM', icon: ShoppingCart },
      { to: '/admin/toolverio', label: 'Toolverio', icon: Zap },
      { to: '/admin/broadcast', label: 'Broadcast', icon: Megaphone },
      { to: '/admin/app-config', label: 'App', icon: Settings }
    ]
  }
];

export default function AdminLayout() {
  const { isAdmin, user } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [unlocked, setUnlocked] = useState<boolean | null>(null);

  useEffect(() => {
    if (!user) return;
    setUnlocked(isUnlocked(user.id));
  }, [user]);

  if (!isAdmin) return <Navigate to="/" replace />;
  if (unlocked === null) return null;
  // The lock screen returns to this exact page afterwards, query included.
  if (!unlocked)
    return <Navigate to="/admin/lock" replace state={{ from: location.pathname + location.search }} />;

  const handleLock = () => {
    if (!user) return;
    lockAdmin(user.id);
    nav('/admin/lock', { replace: true, state: { from: location.pathname + location.search } });
  };

  return (
    // Admin is a deliberately light desktop tool: it pins the light token set
    // instead of following the phone app's theme.
    <div data-theme="light" className="theme-light min-h-screen bg-canvas text-fg">
      <header className="bg-cream-100 border-b border-ink-900/5 safe-top">
        <div className="px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="w-9 h-9 rounded-full bg-white flex items-center justify-center shadow-sm active:scale-95 transition"
            >
              <ArrowLeft size={16} className="text-ink-700" />
            </Link>
            <h1 className="font-bold text-[17px] tracking-tight text-ink-900">Admin Panel</h1>
          </div>
          <button
            onClick={handleLock}
            className="h-9 px-3 rounded-full bg-white text-ink-700 shadow-sm text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition"
          >
            <Lock size={13} />
            Lock
          </button>
        </div>
      </header>

      <div className="p-3 pb-24 space-y-4">
        <nav className="space-y-3">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="px-1 pb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-ink-400">
                {group.title}
              </p>
              <div
                className={`grid gap-2 ${group.items.length === 1 ? 'grid-cols-1' : 'grid-cols-3'}`}
              >
                {group.items.map((i) => (
                  <NavLink
                    key={i.to}
                    to={i.to}
                    end={i.end}
                    className={({ isActive }) =>
                      `flex items-center justify-center gap-1.5 rounded-xl py-2.5 transition active:scale-95 ${
                        group.items.length === 1 ? 'px-3' : 'flex-col gap-1'
                      } ${
                        isActive
                          ? 'bg-brand-600 text-white shadow-md'
                          : 'bg-white text-ink-700 shadow-sm hover:bg-ink-900/5'
                      }`
                    }
                  >
                    <i.icon size={18} />
                    <span className="text-[10px] font-bold">{i.label}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="bg-transparent">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
