import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Wallet, Search, Bell, Home as HomeIcon, LayoutGrid, Package, User as UserIcon,
  ShoppingBag, MessageSquare, Sun, Moon
} from 'lucide-react';
import { requireLogin } from '@/lib/requireLogin';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { useScrolled } from '@/components/ui/Screen';
import Avatar from '@/components/ui/Avatar';
import { useTheme } from '@/lib/theme';
import { useDesktopLang } from '@/lib/desktopLang';
import { openSupportChat } from '@/lib/support';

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
  showSearch = false, desktopOnly = false, hide = false, hideMobile = false
}: { showSearch?: boolean; desktopOnly?: boolean; hide?: boolean; hideMobile?: boolean }) {
  const { profile, user, avatarUrl } = useAuth();
  const { push } = useToast();
  const { choice, setTheme } = useTheme();
  const { lang, setLang, t } = useDesktopLang();
  const nav = useNavigate();
  const location = useLocation();
  const [hidden, setHidden] = useState<boolean>(readHidden);
  const [unread, setUnread] = useState(0);
  const [dealsUnread, setDealsUnread] = useState(0);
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

  // Unread deals count for the desktop top-bar button.
  useEffect(() => {
    if (!user) return;
    const fetchUnread = async () => {
      const { data } = await supabase.rpc('get_my_conversations');
      if (data) {
        const total = (data as any[]).reduce((sum, c) => sum + (Number(c.unread_count) || 0), 0);
        setDealsUnread(total);
      }
    };
    fetchUnread();
    const channel = supabase.channel('header-deals-badge')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, fetchUnread)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, fetchUnread)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const openSupport = async () => {
    if (!user) { requireLogin(); return; }
    try {
      await openSupportChat(nav);
    } catch (err: any) {
      push(err?.message || 'Support chat is not available right now.', 'error');
    }
  };

  const desktopNav = [
    { to: '/', label: t('navHome'), end: true },
    { to: '/categories', label: t('navCategories'), end: false },
    { to: '/search', label: t('navShop'), end: false },
    { to: '/hot-deals', label: t('navPricing'), end: false }
  ];

  const iconBtn =
    'press grid h-10 w-10 shrink-0 place-items-center rounded-full text-fg transition hover:bg-surface2';

  return (
    <>
      {/* ================= DESKTOP VIEW ================= */}
      <div
        className={cn(
          'sticky top-0 z-30 hidden lg:block',
          hide && 'lg:hidden'
        )}
      >
        <div className="glass-strong border-b border-hairline/[0.07]">
          <div className="flex h-[72px] items-center gap-4">
            <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="Shega Gebeya home">
              <span className="grid h-10 w-10 place-items-center overflow-hidden rounded-xl bg-onink ring-1 ring-inset ring-hairline/10">
                <img src="/logo-v2.png" alt="" className="h-full w-full object-contain" />
              </span>
              <span className="hidden whitespace-nowrap text-[18px] font-bold leading-none tracking-tight text-fg xl:inline">
                Shega Gebeya
              </span>
            </Link>

            <nav className="ml-2 flex items-center gap-0.5" aria-label="Main">
              {desktopNav.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.end}
                  className={({ isActive }) =>
                    cn(
                      'rounded-full px-3 py-2 text-[13.5px] font-medium transition-colors',
                      isActive ? 'bg-accent/10 text-fg' : 'text-muted hover:text-fg'
                    )
                  }
                >
                  {l.label}
                </NavLink>
              ))}
              <button
                type="button"
                onClick={openSupport}
                className="rounded-full px-3 py-2 text-[13.5px] font-medium text-muted transition-colors hover:text-fg"
              >
                {t('navSupport')}
              </button>
            </nav>

            <div className="ml-auto flex shrink-0 items-center gap-1">
              <button type="button" onClick={() => nav('/search')} aria-label={t('search')} title={t('search')} className={cn(iconBtn, 'hidden xl:grid')}>
                <Search size={18} strokeWidth={2} />
              </button>

              <button
                type="button"
                onClick={() => nav('/deals')}
                aria-label={dealsUnread > 0 ? `${t('deals')}, ${dealsUnread} unread` : t('deals')}
                title={t('deals')}
                className="press relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-solid text-onbrand shadow-soft transition hover:opacity-95"
              >
                <MessageSquare size={17} strokeWidth={2.2} />
                {dealsUnread > 0 && (
                  <span className="tnum absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger-solid px-1 text-[10px] font-bold text-onink ring-2 ring-canvas">
                    {dealsUnread > 99 ? '99+' : dealsUnread}
                  </span>
                )}
              </button>

              <Link to="/favorites" aria-label={t('saved')} title={t('saved')} className={iconBtn}>
                <ShoppingBag size={18} strokeWidth={2} />
              </Link>

              <button
                type="button"
                onClick={() => setTheme(choice === 'dark' ? 'light' : 'dark')}
                aria-label={choice === 'dark' ? t('themeLight') : t('themeDark')}
                title={choice === 'dark' ? t('themeLight') : t('themeDark')}
                className={iconBtn}
              >
                {choice === 'dark' ? <Sun size={18} strokeWidth={2} /> : <Moon size={18} strokeWidth={2} />}
              </button>

              <button
                type="button"
                onClick={() => setLang(lang === 'en' ? 'am' : 'en')}
                aria-label={t('language')}
                title={t('language')}
                className="press inline-flex h-10 shrink-0 items-center rounded-full border border-hairline/[0.1] px-2.5 text-[12px] font-semibold text-fg transition hover:bg-surface2"
              >
                {lang === 'en' ? 'EN' : 'አማ'}
              </button>

              <span aria-hidden className="mx-1.5 h-6 w-px bg-hairline/[0.1]" />

              {!user ? (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => requireLogin()}
                    className="press inline-flex h-10 shrink-0 items-center rounded-full px-4 text-[13.5px] font-semibold text-fg transition hover:bg-surface2"
                  >
                    {t('signIn')}
                  </button>
                  <button
                    onClick={() => nav('/login?mode=signup')}
                    className="press inline-flex h-10 shrink-0 items-center rounded-full bg-solid px-4 text-[13.5px] font-semibold text-onbrand shadow-soft transition hover:opacity-95"
                  >
                    {t('createAccount')}
                  </button>
                </div>
              ) : (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    onClick={() => nav('/wallet')}
                    className="press inline-flex h-10 items-center gap-2 rounded-full bg-accent/10 pl-2.5 pr-3.5 text-[13px] font-semibold text-fg transition hover:bg-accent/15"
                    aria-label={t('wallet')}
                  >
                    <Wallet size={15} className="text-accent" strokeWidth={2.2} />
                    <span className="tnum whitespace-nowrap">
                      {hidden ? '••••' : `ETB ${(profile?.balance ?? 0).toFixed(0)}`}
                    </span>
                  </button>

                  <button
                    onClick={() => nav('/notifications')}
                    aria-label={t('notifications')}
                    title={t('notifications')}
                    className={cn(iconBtn, 'relative')}
                  >
                    <Bell size={18} strokeWidth={2} />
                    {unread > 0 && (
                      <span className="tnum absolute right-0.5 top-0.5 grid h-4 min-w-[16px] place-items-center rounded-full bg-danger-solid px-1 text-[10px] font-bold text-onink">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                  </button>

                  <button onClick={() => nav('/profile')} aria-label={t('profile')} title={t('profile')} className="press shrink-0 rounded-full">
                    <Avatar src={avatarUrl} name={profile?.full_name} email={profile?.email} size={38} ring />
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
          desktopOnly || hideMobile ? 'hidden' : 'lg:hidden'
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
