import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Wallet, Search, Bell, Home as HomeIcon, LayoutGrid, Package, User as UserIcon } from 'lucide-react';
import { requireLogin } from '@/lib/requireLogin';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { useScrolled } from '@/components/ui/Screen';
import Avatar from '@/components/ui/Avatar';

const DESKTOP_LINKS = [
  { to: '/', label: 'Home', icon: HomeIcon },
  { to: '/categories', label: 'Browse', icon: LayoutGrid },
  { to: '/my-products', label: 'Library', icon: Package },
  { to: '/profile', label: 'You', icon: UserIcon }
];

const HIDE_KEY = 'shega_balance_hidden';
function readHidden(): boolean {
  try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; }
}

/**
 * Frosted app header. At the top of a screen it is transparent and shows the
 * brand; once you scroll it turns into a blurred bar with a compact search.
 * No expand/collapse of its own height, so scrolling never reflows the page.
 */
export default function Header({
  showSearch = false, desktopOnly = false
}: { showSearch?: boolean; desktopOnly?: boolean }) {
  const { profile, user } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [hidden, setHidden] = useState<boolean>(readHidden);
  const [unread, setUnread] = useState(0);
  const scrolled = useScrolled(20);

  // Apple-style sliding indicator for the desktop nav
  const navRef = useRef<HTMLElement>(null);
  const [ind, setInd] = useState<{ left: number; width: number } | null>(null);
  const activeTo = DESKTOP_LINKS.find((l) =>
    l.to === '/' ? location.pathname === '/' : location.pathname.startsWith(l.to)
  )?.to;

  const measure = useCallback(() => {
    const el = activeTo ? navRef.current?.querySelector<HTMLElement>(`[data-to="${activeTo}"]`) : null;
    if (!el || el.offsetWidth === 0) { setInd(null); return; }
    setInd({ left: el.offsetLeft, width: el.offsetWidth });
  }, [activeTo]);

  useLayoutEffect(() => { measure(); }, [measure]);
  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  useEffect(() => {
    const read = () => setHidden(readHidden());
    window.addEventListener('balance-visibility-change', read);
    return () => window.removeEventListener('balance-visibility-change', read);
  }, []);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      const { count } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('read', false);
      setUnread(count ?? 0);
    };
    load();
    window.addEventListener('notifications-change', load);
    return () => window.removeEventListener('notifications-change', load);
  }, [user]);

  return (
    <header
      className={cn(
        'pt-safe sticky top-0 z-30 transition-colors duration-300',
        scrolled ? 'glass-strong shadow-[0_1px_0_rgb(var(--line)/0.07)]' : 'bg-transparent',
        desktopOnly && 'hidden lg:block'
      )}
    >
      <div className="flex h-14 items-center gap-2.5 px-4 lg:h-16 lg:px-6">
        <Link to="/" className="press flex shrink-0 items-center gap-2" aria-label="Shega Gebeya home">
          {/* The logo art sits on white, so it keeps a white tile in both themes. */}
          <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-onink ring-1 ring-inset ring-hairline/10 lg:h-9 lg:w-9 lg:rounded-xl">
            <img src="/logo-v2.png" alt="" className="h-full w-full object-contain" />
          </span>
          <span className="whitespace-nowrap text-[17px] font-semibold tracking-tight text-fg">Gebeya</span>
        </Link>

        {/* Desktop search + nav */}
        <button
          onClick={() => nav('/search')}
          className="press ml-4 hidden h-10 max-w-[280px] flex-1 items-center gap-2 rounded-full bg-surface2 px-4 text-[13px] text-muted lg:flex"
        >
          <Search size={15} />
          Search products
        </button>

        <nav ref={navRef} className="relative ml-auto hidden items-center gap-0.5 rounded-full bg-surface2/70 p-1 lg:flex">
          {ind && (
            <span
              aria-hidden
              className="absolute bottom-1 top-1 rounded-full bg-raised shadow-soft transition-[left,width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
              style={{ left: ind.left, width: ind.width }}
            />
          )}
          {DESKTOP_LINKS.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              data-to={l.to}
              className={cn(
                'relative z-10 flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors',
                l.to === activeTo ? 'text-fg' : 'text-muted hover:text-fg'
              )}
            >
              {l.label}
            </NavLink>
          ))}
        </nav>

        {showSearch && (
          <button
            onClick={() => nav('/search')}
            aria-label="Search"
            className="press ml-auto grid h-10 w-10 place-items-center rounded-full bg-surface2 text-fg lg:hidden"
          >
            <Search size={18} />
          </button>
        )}

        <div className={cn('flex shrink-0 items-center gap-2', !showSearch && 'ml-auto lg:ml-0')}>
          {!user ? (
            <button
              onClick={() => requireLogin()}
              className="press inline-flex h-10 items-center gap-2 rounded-full bg-solid px-4 text-[13px] font-semibold text-onbrand"
            >
              <UserIcon size={16} />
              Sign in
            </button>
          ) : (
            <>
              <button
                onClick={() => {
                  const next = !readHidden();
                  try {
                    localStorage.setItem(HIDE_KEY, next ? '1' : '0');
                    window.dispatchEvent(new Event('balance-visibility-change'));
                  } catch { /* ignore */ }
                  setHidden(next);
                }}
                aria-label={hidden ? 'Show wallet balance' : 'Hide wallet balance'}
                className="press inline-flex h-9 items-center gap-1.5 rounded-full bg-surface2 pl-1 pr-3 text-[12px] font-semibold text-fg shadow-soft"
              >
                <span className="grid h-7 w-7 place-items-center rounded-full bg-solid text-onbrand">
                  <Wallet size={13} strokeWidth={2.4} />
                </span>
                <span className="tnum">{hidden ? '••••' : `${(profile?.balance ?? 0).toFixed(0)}`}</span>
                <span className="hidden text-[10px] font-medium text-muted min-[390px]:inline">ETB</span>
              </button>

              <button
                onClick={() => nav('/notifications')}
                className="press relative grid h-9 w-9 place-items-center rounded-full bg-surface2 text-fg"
                aria-label="Notifications"
              >
                <Bell size={17} />
                {unread > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-danger-solid ring-2 ring-canvas" />
                )}
              </button>

              <button onClick={() => nav('/profile')} aria-label="Profile" className="press shrink-0 rounded-full">
                <Avatar
                  src={profile?.avatar_url}
                  name={profile?.full_name}
                  email={profile?.email}
                  size={36}
                  ring
                />
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
