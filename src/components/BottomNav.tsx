import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Home, LayoutGrid, Package, User, MessageSquare } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';
import { hapticTap } from '@/lib/haptics';

const tabs = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/categories', label: 'Browse', icon: LayoutGrid },
  { to: '/my-products', label: 'Library', icon: Package },
  { to: '/deals', label: 'Messages', icon: MessageSquare },
  { to: '/profile', label: 'You', icon: User }
];

/**
 * Floating pill navigation. Messages lives in the pill with an unread badge.
 * Sits above the home indicator, never touches the screen edges.
 *
 * One selection capsule slides behind the active tab. It is a single element
 * that only animates transform and width, so the tab labels never reflow.
 */
export default function BottomNav() {
  const { user } = useAuth();
  const location = useLocation();
  const [unreadCount, setUnreadCount] = useState(0);

  const itemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [capsule, setCapsule] = useState<{ x: number; w: number } | null>(null);

  const isTabActive = (t: (typeof tabs)[number]) =>
    t.to === '/'
      ? location.pathname === '/'
      : t.to === '/deals'
        ? location.pathname.startsWith('/deals') || location.pathname.startsWith('/chat')
        : location.pathname.startsWith(t.to);

  const activeTo = tabs.find(isTabActive)?.to;

  const measure = useCallback(() => {
    const el = activeTo ? itemRefs.current[activeTo] : null;
    if (!el) { setCapsule(null); return; }
    setCapsule({ x: el.offsetLeft, w: el.offsetWidth });
  }, [activeTo]);

  useLayoutEffect(() => { measure(); }, [measure]);

  useEffect(() => {
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => measure())
      : null;
    ro?.observe(document.body);
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [measure]);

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

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 lg:hidden">
      <div className="pb-safe pointer-events-none px-5 pb-3">
        <div className="mx-auto flex max-w-md items-center">
          <nav className="nav-glass pointer-events-auto relative flex flex-1 items-center justify-between rounded-full px-1.5 py-1.5 shadow-[0_18px_40px_-22px_rgb(var(--line)/0.5),inset_0_0_0_1px_rgb(var(--line)/0.07)]">
            {capsule && (
              <span
                aria-hidden
                className="nav-capsule pointer-events-none absolute left-0 top-1/2 h-[52px] -translate-y-1/2 rounded-full"
                style={{
                  width: capsule.w,
                  transform: `translate3d(${capsule.x}px, -50%, 0)`
                }}
              />
            )}
            {tabs.map((t) => {
              const isActive = t.to === activeTo;
              const showBadge = t.to === '/deals' && unreadCount > 0;
              return (
                <NavLink
                  key={t.to}
                  to={t.to}
                  ref={(el) => { itemRefs.current[t.to] = el; }}
                  aria-label={
                    t.to === '/deals'
                      ? showBadge ? `Messages, ${unreadCount} unread` : 'Messages'
                      : t.label
                  }
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => hapticTap()}
                  className={cn(
                    'press relative z-10 flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1.5 transition-[transform,color] duration-200 active:scale-[0.96]',
                    isActive ? 'text-accent' : 'text-muted'
                  )}
                >
                  <span className="relative">
                    <t.icon size={21} strokeWidth={isActive ? 2.5 : 2} />
                    {showBadge && (
                      <span className="tnum absolute -right-3 -top-2 grid h-4 min-w-[16px] place-items-center rounded-full bg-danger-solid px-1 text-[9px] font-bold leading-none text-onink ring-2 ring-canvas">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </span>
                  <span className={cn('text-[10px] leading-none', isActive ? 'font-semibold' : 'font-medium')}>
                    {t.label}
                  </span>
                </NavLink>
              );
            })}
          </nav>
        </div>
      </div>
    </div>
  );
}
