import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Wallet, Search, Bell, Home as HomeIcon, LayoutGrid, Package, User as UserIcon } from 'lucide-react';
import { requireLogin } from '@/lib/requireLogin';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { cn, initials } from '@/lib/utils';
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
      {/* ================= DESKTOP VIEW (old backup design) ================= */}
      <div className={cn(
        'sticky top-0 z-30 bg-[#eef5f0] safe-top rounded-b-[32px] shadow-[0_4px_24px_rgba(0,0,0,0.02)]',
        hide ? 'hidden' : 'hidden lg:block'
      )}>
        <div className="px-3 pt-3 pb-2">
          <div className="bg-[radial-gradient(circle_at_88%_22%,rgba(255,255,255,0.16),transparent_42%),linear-gradient(135deg,#3f9b63_0%,#1c854a_48%,#2e8f56_100%)] lg:bg-none lg:bg-brand-500 rounded-[28px] shadow-apple-lg overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-2 lg:gap-5 lg:px-6">
              <Link to="/" className="flex items-center gap-2.5 active:scale-[0.98] transition min-w-0">
                <img src="/logo-v2.png" alt="Shega" className="w-11 h-11 rounded-[14px] bg-white p-1 object-contain shadow-sm lg:w-9 lg:h-9 lg:rounded-xl lg:bg-transparent lg:p-0 lg:object-cover lg:shadow-none lg:ring-2 lg:ring-white/20 shrink-0" />
                <span className="font-semibold text-[20px] lg:font-bold lg:text-[16px] tracking-tight text-white truncate lg:hidden xl:inline">Shega Gebeya</span>
              </Link>

              {/* Desktop: search */}
              <button onClick={() => nav('/search')} className="hidden lg:flex flex-1 min-w-0 max-w-sm h-10 items-center gap-2.5 px-4 rounded-full bg-white text-ink-400 text-[13px] hover:bg-ink-50 transition shadow-sm">
                <Search size={16} className="shrink-0" />
                <span className="truncate">Search products…</span>
              </button>

              {/* Desktop: navigation (segmented control, sliding indicator) */}
              <nav
                ref={navRef}
                className="hidden lg:flex relative items-center ml-auto p-1 rounded-full bg-black/15 ring-1 ring-inset ring-white/10 backdrop-blur"
              >
                {ind && (
                  <span
                    aria-hidden
                    className="absolute top-1 bottom-1 rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.22)] transition-[left,width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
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
                      className={`relative z-10 px-3 min-[1000px]:px-3.5 h-9 flex items-center gap-1.5 rounded-full text-[14px] font-semibold whitespace-nowrap transition-colors duration-200 ${active ? 'text-ink-900' : 'text-white/90 hover:text-white'}`}
                    >
                      <l.icon size={16} strokeWidth={2.3} className="hidden xl:block" />
                      {l.label}
                    </NavLink>
                  );
                })}
              </nav>

              {!user ? (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => requireLogin()}
                    className="h-10 px-4 lg:h-9 lg:px-5 rounded-full bg-white text-brand-700 text-[15px] lg:text-[13px] font-semibold lg:font-bold inline-flex items-center gap-2 active:scale-95 hover:shadow-md transition shadow-sm"
                  >
                    <UserIcon size={20} strokeWidth={2} className="lg:hidden" />
                    Sign in
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => nav('/wallet')} className="h-8 pl-1 pr-3 rounded-full bg-white text-brand-700 text-[12px] font-bold flex items-center gap-1.5 active:scale-95 transition shadow-sm">
                    <span className="w-6 h-6 rounded-full bg-brand-500 text-white flex items-center justify-center">
                      <Wallet size={12} strokeWidth={2.5} />
                    </span>
                    <span className="tabular-nums">
                      {hidden ? '••••' : `${(profile?.balance ?? 0).toFixed(0)} birr`}
                    </span>
                  </button>

                  <button onClick={() => nav('/notifications')} className="hidden lg:flex relative w-9 h-9 rounded-full bg-white/20 items-center justify-center hover:bg-white/30 transition" aria-label="Notifications">
                    <Bell size={16} className="text-white" strokeWidth={2.4} />
                    {unread > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-brand-500">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                  </button>

                  <button onClick={() => nav('/profile')} className="w-9 h-9 rounded-full overflow-hidden ring-2 ring-white/40 bg-white active:scale-95 transition shadow-sm">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-white text-brand-600 flex items-center justify-center font-bold text-[12px]">
                        {initials(profile?.full_name, profile?.email)}
                      </div>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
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
