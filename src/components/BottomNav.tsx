import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Home, LayoutGrid, Package, User, MessageSquare } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';
import { hapticTap } from '@/lib/haptics';

const tabs = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/categories', label: 'Browse', icon: LayoutGrid },
  { to: '/my-products', label: 'Library', icon: Package },
  { to: '/profile', label: 'You', icon: User }
];

/**
 * Floating pill navigation + one separate circular action (Deals).
 * Sits above the home indicator, never touches the screen edges.
 *
 * One selection capsule slides behind the active tab. It is a single element
 * that only animates transform and width, so the tab labels never reflow.
 */
export default function BottomNav() {
  const { user } = useAuth();
  const location = useLocation();
  const nav = useNavigate();
  const [unreadCount, setUnreadCount] = useState(0);

  const itemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [capsule, setCapsule] = useState<{ x: number; w: number } | null>(null);

  const activeTo = tabs.find((t) =>
    t.to === '/' ? location.pathname === '/' : location.pathname.startsWith(t.to)
  )?.to;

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
      try {
        // Direct 1:1 chats: count the counter that belongs to the other party's
        // unread bucket (buyer_unread for sellers, seller_unread for buyers).
        const { data: direct } = await supabase
          .from('conversations')
          .select('buyer_id, seller_id, buyer_unread, seller_unread')
          .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`);
        let total = 0;
        if (direct) {
          for (const c of direct as any[]) {
            if (c.buyer_id === user.id) total += Number(c.seller_unread) || 0;
            else if (c.seller_id === user.id) total += Number(c.buyer_unread) || 0;
          }
        }
        // Group / channel rooms: each membership row carries its own counter.
        const { data: rooms } = await supabase
          .from('conversation_members')
          .select('unread_count')
          .eq('user_id', user.id);
        if (rooms) {
          for (const r of rooms as any[]) total += Number(r.unread_count) || 0;
        }
        setUnreadCount(total);
      } catch {
        // Best effort: leave the badge as-is rather than crashing the nav.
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
      <div className="pb-safe pointer-events-none px-5 pb-3">
        <div className="mx-auto flex max-w-md items-center gap-2.5">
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
              return (
                <NavLink
                  key={t.to}
                  to={t.to}
                  ref={(el) => { itemRefs.current[t.to] = el; }}
                  aria-label={t.label}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => hapticTap()}
                  className={cn(
                    'press relative z-10 flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-3 transition-[transform,color] duration-200 active:scale-[0.96]',
                    isActive ? 'text-accent' : 'text-muted'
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

          {/* On the Deals screen that screen owns the compose action, so the
              circular shortcut steps aside. */}
          {!dealsActive && (
            <button
              type="button"
              onClick={() => { hapticTap(); nav('/deals'); }}
              aria-label={unreadCount > 0 ? `Deals, ${unreadCount} unread` : 'Deals and messages'}
              className="press pointer-events-auto relative grid h-[60px] w-[60px] shrink-0 place-items-center rounded-full bg-solid text-onbrand shadow-float"
            >
              <MessageSquare size={22} strokeWidth={2.2} />
              {unreadCount > 0 && (
                <span className="tnum absolute -right-0.5 -top-0.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-danger-solid px-1 text-[10px] font-bold text-onink ring-2 ring-canvas">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
