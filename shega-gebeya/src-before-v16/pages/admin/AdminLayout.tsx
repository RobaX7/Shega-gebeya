import { useEffect, useState } from 'react';
import { NavLink, Outlet, Navigate, Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import {
  LayoutDashboard, Package, Tag, Users, Receipt,
  ArrowLeft, CreditCard, Search, Wallet, Lock, Megaphone, Settings, ShoppingCart, Zap, Gamepad2, ShieldAlert
} from 'lucide-react';
import { isUnlocked, lockAdmin } from '@/lib/adminLock';

const items = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/lookup', label: 'Lookup', icon: Search },
  { to: '/admin/smm', label: 'SMM', icon: ShoppingCart },
  { to: '/admin/toolverio', label: 'Toolverio', icon: Zap },
  { to: '/admin/nexus', label: 'Nexus', icon: Gamepad2 },
  { to: '/admin/vendoria', label: 'Vendoria', icon: ShieldAlert },
  { to: '/admin/broadcast', label: 'Broadcast', icon: Megaphone },
  { to: '/admin/app-config', label: 'App', icon: Settings },
  { to: '/admin/wallet', label: 'Wallet', icon: Wallet },
  { to: '/admin/orders', label: 'Orders', icon: Receipt },
  { to: '/admin/products', label: 'Products', icon: Package },
  { to: '/admin/categories', label: 'Categories', icon: Tag },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/payments', label: 'Payments', icon: CreditCard }
];

export default function AdminLayout() {
  const { isAdmin, user } = useAuth();
  const nav = useNavigate();
  const [unlocked, setUnlocked] = useState<boolean | null>(null);

  useEffect(() => {
    if (!user) return;
    setUnlocked(isUnlocked(user.id));
  }, [user]);

  if (!isAdmin) return <Navigate to="/" replace />;
  if (unlocked === null) return null;
  if (!unlocked) return <Navigate to="/admin/lock" replace />;

  const handleLock = () => {
    if (!user) return;
    lockAdmin(user.id);
    nav('/admin/lock', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#f3f6f3]">
      <header className="bg-white/95 backdrop-blur-xl border-b border-ink-900/[0.06] safe-top">
        <div className="max-w-[1440px] mx-auto px-4 py-3 flex items-center justify-between lg:px-8">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              aria-label="Back to storefront"
              className="w-9 h-9 rounded-xl bg-ink-50 border border-ink-900/[0.06] flex items-center justify-center active:scale-95 transition"
            >
              <ArrowLeft size={16} className="text-ink-700" />
            </Link>
            <div className="w-9 h-9 rounded-xl bg-brand-700 text-white flex items-center justify-center">
              <Lock size={16} />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand-700">Shega Gebeya</p>
              <h1 className="font-bold text-[16px] tracking-tight text-ink-900 leading-tight">Admin workspace</h1>
            </div>
          </div>
          <button
            onClick={handleLock}
            className="h-9 px-3 rounded-full bg-ink-50 border border-ink-900/[0.06] text-ink-700 text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition hover:bg-white"
          >
            <Lock size={13} />
            Lock
          </button>
        </div>
      </header>

      <div className="max-w-[1440px] mx-auto p-4 pb-24 space-y-4 lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-8 lg:space-y-0 lg:px-8 lg:py-8">
        <nav className="grid grid-cols-3 gap-2 lg:grid-cols-1 lg:gap-1 lg:self-start lg:sticky lg:top-6 lg:bg-white lg:rounded-3xl lg:border lg:border-ink-900/[0.06] lg:p-3 lg:shadow-card">
          {items.map((i) => (
            <NavLink
              key={i.to}
              to={i.to}
              end={i.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl transition active:scale-95 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-3 ${
                  isActive
                    ? 'bg-brand-700 text-white shadow-sm'
                    : 'bg-white text-ink-600 hover:bg-brand-50 lg:bg-transparent'
                }`
              }
            >
              <i.icon size={18} />
              <span className="text-[10px] font-semibold lg:text-[13px]">{i.label}</span>
            </NavLink>
          ))}
        </nav>

        <main className="min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
