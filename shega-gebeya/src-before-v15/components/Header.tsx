import { useCallback, useEffect, useLayoutEffect, useState, useRef } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Wallet, Search, Bell, Home as HomeIcon, LayoutGrid, ShoppingBag, Package, User as UserIcon } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { requireLogin } from '@/lib/requireLogin';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { initials } from '@/lib/utils';

const DESKTOP_LINKS = [
  { to: '/', label: 'Home', icon: HomeIcon },
  { to: '/categories', label: 'Categories', icon: LayoutGrid },
  { to: '/cart', label: 'Cart', icon: ShoppingBag },
  { to: '/my-products', label: 'My Products', icon: Package },
  { to: '/profile', label: 'Profile', icon: UserIcon }
];

const HIDE_KEY = 'shega_balance_hidden';
function readHidden(): boolean {
  try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; }
}

export default function Header({ showSearch = false, desktopOnly = false }: { showSearch?: boolean; desktopOnly?: boolean }) {
  const { profile, user } = useAuth();
  const nav = useNavigate();
  const { count } = useCart();
  const location = useLocation();
  const [hidden, setHidden] = useState<boolean>(readHidden);
  const [unread, setUnread] = useState(0);
  const [isScrolled, setIsScrolled] = useState(false);
  
  const isLocked = useRef(false);

  // Apple-style sliding indicator for the desktop nav
  const navRef = useRef<HTMLElement>(null);
  const [ind, setInd] = useState<{ left: number; width: number } | null>(null);
  const activeTo = DESKTOP_LINKS.find((l) =>
    l.to === '/' ? location.pathname === '/' : location.pathname.startsWith(l.to)
  )?.to;
  const measure = useCallback(() => {
    const nav = navRef.current;
    const el = activeTo ? nav?.querySelector<HTMLElement>(`[data-to="${activeTo}"]`) : null;
    if (!el || el.offsetWidth === 0) { setInd(null); return; }
    setInd({ left: el.offsetLeft, width: el.offsetWidth });
  }, [activeTo]);
  useLayoutEffect(() => { measure(); }, [measure, count]);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(nav);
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
      const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('read', false);
      setUnread(count ?? 0);
    };
    load();
    window.addEventListener('notifications-change', load);
    return () => window.removeEventListener('notifications-change', load);
  }, [user]);

  useEffect(() => {
    let lastScrollY = window.scrollY;
    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const currentScrollY = window.scrollY;

          if (currentScrollY < 50) {
            if (isScrolled) setIsScrolled(false);
            lastScrollY = currentScrollY;
            ticking = false;
            return;
          }

          if (isLocked.current) {
            lastScrollY = currentScrollY;
            ticking = false;
            return;
          }

          const diff = currentScrollY - lastScrollY;

          if (Math.abs(diff) > 30) {
            if (diff > 0 && !isScrolled) {
              setIsScrolled(true);
              isLocked.current = true;
              setTimeout(() => { isLocked.current = false; }, 350); 
            } else if (diff < 0 && isScrolled) {
              setIsScrolled(false);
              isLocked.current = true;
              setTimeout(() => { isLocked.current = false; }, 350); 
            }
            lastScrollY = currentScrollY;
          }
          
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isScrolled]);

  return (
    <div className={`sticky top-0 z-30 bg-white/95 backdrop-blur-xl safe-top border-b border-ink-900/[0.06] ${desktopOnly ? 'hidden lg:block' : ''}`}>
      
      <div className="mx-auto max-w-[1280px] px-4">
        <div className="py-2">
          
          <div className="flex items-center justify-between gap-2 py-1 lg:gap-5">
            <Link to="/" className="flex items-center gap-2.5 active:scale-[0.98] transition min-w-0">
              <img src="/logo.png" alt="Shega" className="w-9 h-9 rounded-xl object-cover ring-1 ring-ink-900/10 shrink-0" />
              <span className="font-bold text-[16px] tracking-tight text-ink-900 truncate lg:hidden xl:inline">Shega <span className="text-brand-700">Gebeya</span></span>
            </Link>

            {/* Desktop only: search */}
            <button onClick={() => nav('/search')} className="hidden lg:flex flex-1 min-w-0 max-w-sm h-10 items-center gap-2.5 px-4 rounded-full bg-ink-50 border border-ink-900/[0.06] text-ink-400 text-[13px] hover:bg-white transition">
              <Search size={16} className="shrink-0" />
              <span className="truncate">Search products…</span>
            </button>

            {/* Desktop only: navigation (segmented control, sliding indicator) */}
            <nav
              ref={navRef}
              className="hidden lg:flex relative items-center ml-auto p-1 rounded-full bg-ink-50 border border-ink-900/[0.06]"
            >
              {ind && (
                <span
                  aria-hidden
                  className="absolute top-1 bottom-1 rounded-full bg-white border border-ink-900/[0.06] shadow-sm transition-[left,width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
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
                    className={`relative z-10 px-3 min-[1000px]:px-3.5 h-9 flex items-center gap-1.5 rounded-full text-[14px] font-semibold whitespace-nowrap transition-colors duration-200 ${active ? 'text-ink-900' : 'text-ink-500 hover:text-brand-700'}`}
                  >
                    <l.icon size={16} strokeWidth={2.3} className="hidden xl:block" />
                    {l.label}
                    {l.to === '/cart' && count > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                        {count > 99 ? '99+' : count}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            {!user ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => requireLogin()}
                  className="h-9 px-5 rounded-full bg-ink-900 text-white text-[13px] font-bold active:scale-95 hover:bg-brand-700 transition"
                >
                  Sign in
                </button>
              </div>
            ) : (
            <div className="flex items-center gap-2 shrink-0">
              <button onClick={() => nav('/wallet')} className="h-8 pl-1 pr-3 rounded-full bg-brand-50 text-brand-800 text-[12px] font-bold flex items-center gap-1.5 active:scale-95 transition">
                <span className="w-6 h-6 rounded-full bg-brand-500 text-white flex items-center justify-center">
                  <Wallet size={12} strokeWidth={2.5} />
                </span>
                <span className="tabular-nums">
                  {hidden ? '••••' : `${(profile?.balance ?? 0).toFixed(0)} birr`}
                </span>
              </button>

              <button onClick={() => nav('/notifications')} className="hidden lg:flex relative w-9 h-9 rounded-full bg-ink-50 items-center justify-center hover:bg-brand-50 transition" aria-label="Notifications">
                <Bell size={16} className="text-ink-600" strokeWidth={2.2} />
                {unread > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </button>

              <button onClick={() => nav('/profile')} className="w-9 h-9 rounded-full overflow-hidden ring-2 ring-brand-100 bg-white active:scale-95 transition">
                {profile?.avatar_url ? (
                  <img src={profile.avatar_url} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-brand-50 text-brand-700 flex items-center justify-center font-bold text-[12px]">
                    {initials(profile?.full_name, profile?.email)}
                  </div>
                )}
              </button>
            </div>
            )}
          </div>

          {showSearch && (
            <div 
              // 2. Using grid trick but keeping it fast by avoiding heavy blur
              className={`lg:hidden grid transition-all duration-400 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                isScrolled ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'
              }`}
            >
              <div className="overflow-hidden">
                <div className="px-3 pb-3 flex items-center gap-2">
                  <button onClick={() => nav('/search')} className="flex-1 min-w-0 h-11 flex items-center gap-2.5 px-4 rounded-full bg-ink-50 border border-ink-900/[0.06] text-ink-400 text-[13px] active:bg-white transition">
                    <Search size={16} className="shrink-0" />
                    <span className="truncate">Search products…</span>
                  </button>

                  <button onClick={() => nav('/notifications')} className="relative w-11 h-11 shrink-0 rounded-full bg-brand-50 border border-brand-100 flex items-center justify-center active:scale-95 transition">
                    <Bell size={17} className="text-brand-700" strokeWidth={2.2} />
                    {unread > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
