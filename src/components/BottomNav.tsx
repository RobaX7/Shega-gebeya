import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Home, LayoutGrid, Package, User, MessageSquare } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';

const tabs = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/categories', label: 'Browse', icon: LayoutGrid },
  { to: '/my-products', label: 'Library', icon: Package },
  { to: '/profile', label: 'You', icon: User }
];

/**
 * Floating pill navigation + one separate circular action (Deals).
 * Sits above the home indicator, never touches the screen edges.
 */
export default function BottomNav() {
  const { user } = useAuth();
  const location = useLocation();
  const nav = useNavigate();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user) return;

    const fetchUnread = async () => {
      const { data } = await supabase.rpc('get_my_conversations');
      if (data) {
        const total = data.reduce((sum: number, c: any) => sum + c.unread_count, 0);
        setUnreadCount(total);
      }
    };

    fetchUnread();

    const channel = supabase.channel('nav-unread-badge')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, fetchUnread)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, fetchUnread)
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const dealsActive = location.pathname.startsWith('/deals') || location.pathname.startsWith('/chat');

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 lg:hidden">
      {/* Blur scrim so content dissolves under the nav instead of ending flat */}
      <div className="pointer-events-none h-16 bg-gradient-to-t from-canvas via-canvas/80 to-transparent" />
      <div className="pb-safe pointer-events-none px-4 pb-3">
        <div className="mx-auto flex max-w-md items-center gap-2.5">
          <nav className="glass-strong pointer-events-auto flex flex-1 items-center justify-between rounded-full px-1.5 py-1.5 shadow-[0_18px_40px_-20px_rgb(0_0_0/0.45),inset_0_0_0_1px_rgb(var(--line)/0.06)]">
            {tabs.map((t) => {
              const isActive = t.to === '/' ? location.pathname === '/' : location.pathname.startsWith(t.to);
              return (
                <NavLink
                  key={t.to}
                  to={t.to}
                  aria-label={t.label}
                  className={cn(
                    'press flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1',
                    isActive ? 'bg-surface2 text-accent' : 'text-faint'
                  )}
                >
                  <t.icon size={21} strokeWidth={isActive ? 2.5 : 2} />
                  <span className={cn('text-[10px] leading-none', isActive ? 'font-semibold' : 'font-medium')}>
                    {t.label}
                  </span>
                </NavLink>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => nav('/deals')}
            aria-label="Deals and messages"
            className={cn(
              'press pointer-events-auto relative grid h-[60px] w-[60px] shrink-0 place-items-center rounded-full shadow-float',
              dealsActive ? 'bg-accent text-white' : 'bg-fg text-canvas'
            )}
          >
            <MessageSquare size={22} strokeWidth={2.2} />
            {unreadCount > 0 && (
              <span className="tnum absolute -right-0.5 -top-0.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white ring-2 ring-canvas">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
