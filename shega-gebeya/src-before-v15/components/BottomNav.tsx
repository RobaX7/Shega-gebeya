import { NavLink, useLocation } from 'react-router-dom';
import { Home, LayoutGrid, ShoppingBag, Package, User } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { cn } from '@/lib/utils';

const tabs = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/categories', label: 'Categories', icon: LayoutGrid },
  { to: '/cart', label: 'Cart', icon: ShoppingBag },
  { to: '/my-products', label: 'My Products', icon: Package },
  { to: '/profile', label: 'Profile', icon: User }
];

export default function BottomNav() {
  const { count } = useCart();
  const location = useLocation();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-xl border-t border-ink-900/[0.08] shadow-[0_-8px_24px_rgba(15,23,42,0.04)] safe-bottom lg:hidden">
      <ul className="grid grid-cols-5 max-w-md mx-auto pt-1.5 pb-1">
        {tabs.map((t) => {
          const isActive = t.to === '/' ? location.pathname === '/' : location.pathname.startsWith(t.to);
          return (
            <li key={t.to}>
              <NavLink to={t.to} className="flex flex-col items-center justify-center py-1 gap-0.5">
                <div className={`relative flex h-8 min-w-12 items-center justify-center rounded-xl transition-colors ${isActive ? 'bg-brand-50' : ''}`}>
                  <t.icon size={22} strokeWidth={isActive ? 2.4 : 2} className={cn('transition-colors', isActive ? 'text-brand-600' : 'text-ink-400')} />
                  {t.label === 'Cart' && count > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </div>
                <span className={cn('text-[10px] font-medium tracking-tight transition-colors', isActive ? 'text-brand-600' : 'text-ink-400')}>{t.label}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
