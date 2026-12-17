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
  { to: '/categories', label: 'Categories', icon: LayoutGrid },
  { to: '/my-products', label: 'My Products', icon: Package },
  { to: '/profile', label: 'Profile', icon: UserIcon }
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
  showSearch = false, desktopOnly = false, hide = false
}: { showSearch?: boolean; desktopOnly?: boolean; hide?: boolean }) {
  const { profile, user, avatarUrl } = useAuth();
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
    <>
      {/* ================= DESKTOP VIEW ================= */}
      <div
        className={cn(
          'sticky top-0 z-30 hidden safe-top transition-colors duration-300 lg:block',
          hide && 'lg:hidden',
          scrolled ? 'glass-strong shadow-[0_1px_0_rgb(var(--line)/0.06)]' : 'bg-transparent'
        )}
      >
        <div className="flex h-[68px] items-center gap-4">
          <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="Shega Gebeya home">
            <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-xl bg-onink ring-1 ring-inset ring-hairline/10">
              <img src="/logo-v2.png" alt="" className="h-full w-full object-contain" />
            </span>
            <span className="whitespace-nowrap text-[17px] font-semibold leading-none tracking-tight text-fg">
              Shega Gebeya
            </span>
          </Link>

          {/* Search pill */}
          <button
            type="button"
            onClick={() => nav('/search')}
            className="ml-2 flex h-11 min-w-0 max-w-[360px] flex-1 items-center gap-2.5 rounded-full border border-hairline/[0.06] bg-surface px-4 text-left text-[13.5px] text-muted transition hover:bg-surface2"
          >
            <Search size={16} className="shrink-0 text-faint" />
            <span className="truncate">Search products, brands…</span>
          </button>

          {/* Segmented nav with sliding indicator */}
          <nav ref={navRef} className="relative ml-auto flex items-center rounded-full bg-surface2 p-1">
            {ind && (
              <span
                aria-hidden
                className="absolute bottom-1 top-1 rounded-full bg-raised shadow-soft transition-[left,width] duration-300 ease-ios"
                style={{ left: ind.left, width: ind.width }}
              />
            )}
            {DESKTOP_LINKS.map((l) => {
              const active = l.to === activeTo;
              return (
                <NavLink
                  key={l.to}
                  to={l.to}
                  data-to={l.to}
                  className={cn(
                    'relative z-10 flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13.5px] font-medium transition-colors duration-200',
                    active ? 'text-fg' : 'text-muted hover:text-fg'
                  )}
                >
                  <l.icon size={15} strokeWidth={2} className="hidden xl:block" />
                  {l.label}
                </NavLink>
              );
            })}
          </nav>

          {!user ? (
            <button
              onClick={() => requireLogin()}
              className="press inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-solid px-5 text-[13.5px] font-semibold text-onbrand transition hover:opacity-90"
            >
              <UserIcon size={16} />
              Sign in
            </button>
          ) : (
            <div className="flex shrink-0 items-center gap-2">
              <button
                onClick={() => nav('/wallet')}
                className="press inline-flex h-10 items-center gap-2 rounded-full bg-accent/10 pl-2.5 pr-3.5 text-[13px] font-semibold text-fg transition hover:bg-accent/15"
                aria-label="Wallet"
              >
                <Wallet size={15} className="text-accent" strokeWidth={2.2} />
                <span className="tnum whitespace-nowrap">
                  {hidden ? '••••' : `ETB ${(profile?.balance ?? 0).toFixed(0)}`}
                </span>
              </button>

              <button
                onClick={() => nav('/notifications')}
                aria-label="Notifications"
                className="press relative grid h-10 w-10 place-items-center rounded-full text-fg transition hover:bg-surface2"
              >
                <Bell size={18} strokeWidth={2} />
                {unread > 0 && (
                  <span className="tnum absolute right-1 top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-danger-solid px-1 text-[10px] font-bold text-onink">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </button>

              <button onClick={() => nav('/profile')} aria-label="Profile" className="press shrink-0 rounded-full">
                <Avatar src={avatarUrl} name={profile?.full_name} email={profile?.email} size={38} ring />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ================= MOBILE VIEW (unchanged) ================= */}
      <header
        className={cn(
          'pt-safe sticky top-0 z-30 transition-colors duration-300',
          scrolled ? 'glass-strong shadow-[0_1px_0_rgb(var(--line)/0.07)]' : 'bg-transparent',
          hide && 'hidden',
          desktopOnly ? 'hidden' : 'lg:hidden'
        )}
      >
      <div className="flex h-14 items-center gap-1 px-3.5 lg:h-16 lg:gap-2.5 lg:px-6">
        <Link to="/" className="press flex min-w-0 shrink items-center gap-1.5 lg:shrink-0 lg:gap-2" aria-label="Shega Gebeya home">
          {/* The logo art sits on white, so it keeps a white tile in both themes. */}
          <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-onink ring-1 ring-inset ring-hairline/10 lg:h-9 lg:w-9 lg:rounded-xl">
            <img src="/logo-v2.png" alt="" className="h-full w-full object-contain" />
          </span>
          <span className="min-w-0 truncate whitespace-nowrap text-[17px] font-semibold leading-none tracking-tight text-fg">Shega Gebeya</span>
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

        <div className={cn('ml-auto flex shrink-0 items-center gap-0.5 lg:gap-2', !showSearch && 'lg:ml-0')}>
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
                className="press inline-flex h-9 items-center gap-1 rounded-full bg-accent/10 pl-1.5 pr-2 text-[11.5px] font-semibold text-fg lg:gap-1.5 lg:pl-2 lg:pr-3 lg:text-[12px]"
              >
                <Wallet size={13} className="text-accent" strokeWidth={2.2} />
                <span className="tnum whitespace-nowrap">
                  {hidden ? 'ETB ••••' : `ETB ${(profile?.balance ?? 0).toFixed(0)}`}
                </span>
              </button>

              <button
                onClick={() => nav('/notifications')}
                className="press relative grid h-9 w-9 place-items-center rounded-full text-fg"
                aria-label="Notifications"
              >
                <Bell size={17} />
                {unread > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-danger-solid ring-2 ring-canvas" />
                )}
              </button>

              <button onClick={() => nav('/profile')} aria-label="Profile" className="press shrink-0 rounded-full">
                <Avatar
                  src={avatarUrl}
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
    </>
  );
}
