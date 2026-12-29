import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Home, LayoutGrid, Package, User, MessageSquare } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';

const tabs = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/categories', label: 'Categories', icon: LayoutGrid },
  { to: '/deals', label: 'Deals', icon: MessageSquare },
  { to: '/my-products', label: 'My Products', icon: Package },
  { to: '/profile', label: 'Profile', icon: User }
];

export default function BottomNav() {
  const { user } = useAuth();
  const location = useLocation();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user) return;

    const fetchUnread = async () => {
      const { data } = await supabase.rpc('get_my_conversations');
      if (data) {
        // Sum up all unread messages across all conversations
        const total = data.reduce((sum: number, c: any) => sum + c.unread_count, 0);
        setUnreadCount(total);
      }
    };

    fetchUnread();

    // Listen for new messages in real-time to update the badge
    const channel = supabase.channel('nav-unread-badge')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, fetchUnread)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, fetchUnread)
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user]);

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/80 backdrop-blur-xl border-t border-black/5 safe-bottom lg:hidden">
      <ul className="grid grid-cols-5 max-w-md mx-auto pt-1.5 pb-1">
        {tabs.map((t) => {
          const isActive = t.to === '/' ? location.pathname === '/' : location.pathname.startsWith(t.to);
          return (
            <li key={t.to}>
              <NavLink to={t.to} className="flex flex-col items-center justify-center py-1 gap-0.5">
                <div className="relative">
                  <t.icon size={22} strokeWidth={isActive ? 2.4 : 2} className={cn('transition-colors', isActive ? 'text-brand-600' : 'text-ink-400')} />
                  
                  {t.label === 'Deals' && unreadCount > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                      {unreadCount > 99 ? '99+' : unreadCount}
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
