import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Wallet, Search, Bell, Home as HomeIcon, LayoutGrid, Package, User as UserIcon, MessageCircle } from 'lucide-react';
import { requireLogin } from '@/lib/requireLogin';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { useScrolled } from '@/components/ui/Screen';
import Avatar from '@/components/ui/Avatar';
import SearchInline from '@/components/SearchInline';
import { useDealsPromo, markDealsPromoSeen } from '@/lib/dealsPromo';
import { BRAND } from '@/config/brand';

const DESKTOP_LINKS = [
  { to: '/', label: 'Home', icon: HomeIcon },
  { to: '/categories', label: 'Browse', icon: LayoutGrid },
  { to: '/my-products', label: 'Library', icon: Package },
  { to: '/deals', label: 'Deals', icon: MessageCircle }
];

/** Desktop top bar: Home, Browse and Library slide; Deals is a solid green pill. */
const DESK_LINKS = DESKTOP_LINKS.filter((l) => l.to !== '/deals');

const HIDE_KEY = 'shega_balance_hidden';
function readHidden(): boolean {
  try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; }
}

/**
 * Frosted top bar. On desktop (>=1024px) it is a 64px frosted bar with the
 * logo, the four main links, a 360px search, wallet, bell and avatar, all on
 * one 1200px line. On phones and tablets it stays the original header.
 */
export default function Header({
  showSearch = false, desktopOnly = false, hide = false, desktopNav = false
}: { showSearch?: boolean; desktopOnly?: boolean; hide?: boolean; desktopNav?: boolean }) {
  const { profile, user, avatarUrl } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [hidden, setHidden] = useState<boolean>(readHidden);
  const [unread, setUnread] = useState(0);
  const [dealsUnread, setDealsUnread] = useState(0);
  const promoSeen = useDealsPromo();
  const scrolled = useScrolled(20);
  // Two Header copies can be mounted at once (the app bar and the product
  // page bar). Each one needs its own realtime topic, because supabase-js
  // returns the same channel object for the same name and `.on()` throws once
  // that shared channel is subscribed.
  const channelId = useRef(Math.random().toString(36).slice(2, 10)).current;

  // Apple-style sliding indicator. The desktop bar and the tablet bar are two
  // separate navs, so each one is measured with its own ref.
  const deskNavRef = useRef<HTMLElement>(null);
  const tabNavRef = useRef<HTMLElement>(null);
  const [ind, setInd] = useState<{ left: number; width: number } | null>(null);
  const [indTab, setIndTab] = useState<{ left: number; width: number } | null>(null);
  const activeTo = DESKTOP_LINKS.find((l) =>
    l.to === '/' ? location.pathname === '/' : location.pathname.startsWith(l.to)
  )?.to;
  const onDeals = location.pathname === '/deals' || location.pathname.startsWith('/deals/') || location.pathname.startsWith('/chat/');

  const measure = useCallback(() => {
    const read = (root: HTMLElement | null) => {
      const el = activeTo && root ? root.querySelector<HTMLElement>(`[data-to="${activeTo}"]`) : null;
      if (!el || el.offsetWidth === 0) return null;
      return { left: el.offsetLeft, width: el.offsetWidth };
    };
    setInd(read(deskNavRef.current));
    setIndTab(read(tabNavRef.current));
  }, [activeTo]);

  useLayoutEffect(() => { measure(); }, [measure]);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    if (deskNavRef.current) ro.observe(deskNavRef.current);
    if (tabNavRef.current) ro.observe(tabNavRef.current);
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

  // Unread deals badge on the Deals link (same source as the old dock).
  useEffect(() => {
    if (!user) { setDealsUnread(0); return; }
    const fetchUnread = async () => {
      const { data } = await supabase.rpc('get_my_conversations');
      const rows = Array.isArray(data)
        ? data
        : (data && Array.isArray((data as any).conversations)
            ? (data as any).conversations
            : (data && Array.isArray((data as any).data) ? (data as any).data : []));
      const total = rows.reduce((sum: number, c: any) => sum + (Number(c?.unread_count) || 0), 0);
      setDealsUnread(total);
    };
    fetchUnread();
    const poll = window.setInterval(fetchUnread, 20_000);
    const channel = supabase.channel(`header-deals-unread-${channelId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, fetchUnread)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, fetchUnread)
      .subscribe();
    const onVisible = () => { if (document.visibilityState === 'visible') fetchUnread(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [user, channelId]);

  return (
    <>
      {/* ================= DESKTOP VIEW (>=1024px) ================= */}
      <div
        className={cn(
          'd-bar sticky top-0 z-30 hidden border-b border-edge desk:block',
          /* The page wrapper pads the sides on most routes; pull the bar back
             so its background and border run edge to edge. The inner
             .d-page still lines the content up with the 1200px container. */
          location.pathname !== '/deals' && 'desk:-mx-8',
          hide && !desktopNav && 'desk:hidden'
        )}
      >
        <div className="d-page flex h-[72px] items-center gap-4 px-6 wide:gap-6">
          <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label={`${BRAND.name} home`}>
            <img src={BRAND.mark} alt="" className="h-8 w-8 shrink-0 object-contain" />
            <span className="whitespace-nowrap text-[17px] font-semibold leading-none tracking-tight text-fg">
              {BRAND.wordmark.lead}<span className="text-accent">{BRAND.wordmark.tail}</span>
            </span>
          </Link>

          {/* Main navigation: iPhone-style floating segmented card (icon + label,
              soft green sliding highlight), with the green Deals pill beside it. */}
          <div className="flex shrink-0 items-center gap-2">
            <nav
              ref={deskNavRef}
              className="relative flex h-[62px] shrink-0 items-center gap-0.5 rounded-full border border-edge bg-surface p-1 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.22)]"
              aria-label="Main"
            >
              {ind && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-1 left-0 top-1 rounded-full bg-accent/[0.13] transition-[transform,width] duration-300 ease-ios"
                  style={{ width: ind.width, transform: `translate3d(${ind.left}px, 0, 0)` }}
                />
              )}
              {DESK_LINKS.map((l) => {
                const Icon = l.icon;
                const active = l.to === activeTo;
                return (
                  <NavLink
                    key={l.to}
                    to={l.to}
                    data-to={l.to}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative z-10 flex h-[52px] min-w-[84px] flex-col items-center justify-center gap-1 rounded-full px-3 transition-colors duration-200',
                      active ? 'text-accent' : 'text-muted hover:text-fg'
                    )}
                  >
                    <Icon size={20} strokeWidth={active ? 2.6 : 2} />
                    <span className={cn('text-[11px] leading-none', active ? 'font-bold' : 'font-medium')}>{l.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <NavLink
              to="/deals"
              onClick={markDealsPromoSeen}
              aria-label={dealsUnread > 0 ? `Deals, ${dealsUnread} unread` : 'Deals'}
              aria-current={onDeals ? 'page' : undefined}
              className={cn(
                'relative z-10 flex h-[52px] items-center gap-2 rounded-full bg-solid px-5 text-[15px] font-semibold text-onbrand shadow-[0_6px_16px_-8px_rgb(var(--brand-solid)/0.7)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift',
                onDeals && 'ring-2 ring-accent/30 ring-offset-2 ring-offset-surface'
              )}
            >
              <MessageCircle size={19} strokeWidth={2.2} />
              <span>Deals</span>
              {dealsUnread > 0 && (
                <span className="tnum grid h-5 min-w-[20px] place-items-center rounded-full bg-danger-solid px-1.5 text-[11px] font-bold text-onink ring-2 ring-solid">
                  {dealsUnread > 99 ? '99+' : dealsUnread}
                </span>
              )}
              {!promoSeen && (
                <span className="absolute -right-1 -top-1.5 rounded-full bg-[#FFD60A] px-1.5 py-0.5 text-[10px] font-bold leading-none text-[#1D1D1F] shadow-[0_2px_6px_rgba(0,0,0,0.2)] ring-2 ring-canvas">
                  New
                </span>
              )}
            </NavLink>
          </div>

          {/* Search: types in place, live suggestions in a dropdown */}
          {showSearch ? (
            <SearchInline className="ml-auto min-w-[160px] max-w-[360px] flex-1" panelClassName="left-auto right-0 w-[400px] max-w-[calc(100vw-32px)]" />
          ) : (
            <div className="ml-auto" />
          )}

          {!user ? (
            <button
              onClick={() => requireLogin()}
              className="d-btn d-btn-primary h-10 shrink-0 px-5 text-[15px]"
            >
              <UserIcon size={16} />
              Sign in
            </button>
          ) : (
            <div className="flex shrink-0 items-center gap-2">
              <button
                onClick={() => nav('/wallet')}
                className="flex h-10 items-center gap-2 rounded-full bg-accent/10 px-4 text-[15px] font-semibold text-accent transition-colors hover:bg-accent/15"
                aria-label="Wallet"
              >
                <Wallet size={16} strokeWidth={2.2} />
                <span className="tnum whitespace-nowrap">
                  {hidden ? '••••' : `ETB ${(profile?.balance ?? 0).toFixed(0)}`}
                </span>
              </button>

              <button
                onClick={() => nav('/notifications')}
                aria-label="Notifications"
                className="relative grid h-10 w-10 place-items-center rounded-full text-fg transition-colors hover:bg-surface2"
              >
                <Bell size={19} strokeWidth={2} />
                {unread > 0 && (
                  <span className="tnum absolute right-1 top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-danger-solid px-1 text-[10px] font-bold text-onink">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </button>

              <button onClick={() => nav('/profile')} aria-label="Profile" className="shrink-0 rounded-full">
                <Avatar src={avatarUrl} name={profile?.full_name} email={profile?.email} size={36} ring />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ================= MOBILE + TABLET VIEW (unchanged) ================= */}
      <header
        className={cn(
          'pt-safe sticky top-0 z-30 transition-colors duration-300 will-change-transform desk:hidden',
          scrolled ? 'glass-strong shadow-[0_1px_0_rgb(var(--line)/0.07)]' : 'bg-transparent',
          hide && 'hidden',
          desktopOnly ? 'hidden' : 'lg:hidden'
        )}
      >
      <div className="flex h-14 items-center gap-1 px-3.5 lg:h-16 lg:gap-2.5 lg:px-6">
        <Link to="/" className="press flex shrink-0 items-center gap-1.5 lg:gap-2" aria-label={`${BRAND.name} home`}>
          <img src={BRAND.mark} alt="" className="h-8 w-8 shrink-0 object-contain lg:h-9 lg:w-9" />
          <span className="whitespace-nowrap text-[17px] font-semibold leading-none tracking-tight text-fg">
            {BRAND.wordmark.lead}<span className="text-brand-accent">{BRAND.wordmark.tail}</span>
          </span>
        </Link>

        {/* Tablet search + nav */}
        <button
          onClick={() => nav('/search')}
          className="press ml-4 hidden h-10 max-w-[280px] flex-1 items-center gap-2 rounded-full bg-surface2 px-4 text-[13px] text-muted lg:flex"
        >
          <Search size={15} />
          Search products
        </button>

        <nav ref={tabNavRef} className="relative ml-auto hidden items-center gap-0.5 rounded-full bg-surface2/70 p-1 lg:flex">
          {indTab && (
            <span
              aria-hidden
              className="absolute bottom-1 top-1 rounded-full bg-raised shadow-soft transition-[left,width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
              style={{ left: indTab.left, width: indTab.width }}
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
