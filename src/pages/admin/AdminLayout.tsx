import { useEffect, useState } from 'react';
import { Outlet, Navigate, Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import {
  LayoutDashboard, Search, Users, Receipt, CreditCard, Wallet, Scale,
  Store, ClipboardList, Package, RotateCcw, Tag, Archive, ShoppingCart,
  Zap, Plug, Megaphone, Settings, ChevronDown, ArrowLeft, Percent, ShieldAlert, Images, BellRing, Coins
} from 'lucide-react';

type Item = { to: string; label: string; icon: typeof Package; end?: boolean };
type Folder = { key: string; title: string; icon: typeof Package; items: Item[] };

/**
 * Five folders, each holding the tools for one job. The panel opens the folder
 * that owns the current page, so you always see where you are without the whole
 * list of eighteen links on screen.
 */
const folders: Folder[] = [
  {
    key: 'overview',
    title: 'Overview',
    icon: LayoutDashboard,
    items: [
      { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/admin/lookup', label: 'Lookup', icon: Search },
      { to: '/admin/users', label: 'Users', icon: Users }
    ]
  },
  {
    key: 'sales',
    title: 'Sales',
    icon: Receipt,
    items: [
      { to: '/admin/orders', label: 'Orders', icon: Receipt },
      { to: '/admin/payments', label: 'Payment methods', icon: CreditCard },
      { to: '/admin/payment-checks', label: 'Payment checks', icon: ShieldAlert },
      { to: '/admin/wallet', label: 'Wallet requests', icon: Wallet },
      { to: '/admin/disputes', label: 'Disputes', icon: Scale },
      { to: '/admin/transfers', label: 'Verified transfers', icon: ShieldAlert },
      { to: '/admin/usdt', label: 'P2P USDT', icon: Coins }
    ]
  },
  {
    key: 'sellers',
    title: 'Sellers',
    icon: Store,
    items: [
      { to: '/admin/seller-products', label: 'Products', icon: Package },
      { to: '/admin/sellers?tab=applications', label: 'Applications', icon: ClipboardList },
      { to: '/admin/sellers?tab=products', label: 'Product approvals', icon: Package },
      { to: '/admin/sellers?tab=withdrawals', label: 'Withdrawals', icon: Wallet },
      { to: '/admin/sellers?tab=refunds', label: 'Refunds', icon: RotateCcw }
    ]
  },
  {
    key: 'catalogue',
    title: 'Catalogue',
    icon: Package,
    items: [
      { to: '/admin/products', label: 'Products', icon: Package },
      { to: '/admin/discounts', label: 'Discounts', icon: Percent },
      { to: '/admin/categories', label: 'Categories', icon: Tag },
      { to: '/admin/heroes', label: 'Hero images', icon: Images },
      { to: '/admin/archive', label: 'Archived files', icon: Archive }
    ]
  },
  {
    key: 'tools',
    title: 'Tools & API',
    icon: Plug,
    items: [
      { to: '/admin/smm', label: 'SMM import', icon: ShoppingCart },
      { to: '/admin/toolverio', label: 'Toolverio import', icon: Zap },
      { to: '/admin/broadcast', label: 'Broadcast', icon: Megaphone },
      { to: '/admin/push', label: 'Push notifications', icon: BellRing },
      { to: '/admin/app-config', label: 'App updates', icon: Settings }
    ]
  }
];

/** The folder a page belongs to, so the right one is open on arrival. */
function folderForPath(pathname: string): string {
  const owner = folders.find((f) =>
    f.items.some((i) => {
      const base = i.to.split('?')[0];
      return i.end ? pathname === base : pathname === base || pathname.startsWith(base + '/');
    })
  );
  return owner?.key ?? 'overview';
}

/** One page can own several links (the seller tabs), so the tab query decides. */
function isItemActive(item: Item, pathname: string, search: string): boolean {
  const [base, qs] = item.to.split('?');
  const onPath = item.end
    ? pathname === base
    : pathname === base || pathname.startsWith(base + '/');
  if (!onPath) return false;
  if (!qs) return true;
  const wanted = new URLSearchParams(qs).get('tab');
  const current = new URLSearchParams(search).get('tab') ?? 'applications';
  return current === wanted;
}

export default function AdminLayout() {
  const { isAdmin } = useAuth();
  const location = useLocation();
  const [openKey, setOpenKey] = useState<string | null>(() => folderForPath(location.pathname));

  useEffect(() => {
    setOpenKey(folderForPath(location.pathname));
  }, [location.pathname]);

  // Every admin page is a separate lazy chunk. Loading them once, while the
  // admin reads the menu, stops the full-screen logo flash on each tap.
  useEffect(() => {
    if (!isAdmin) return;
    const timer = window.setTimeout(() => {
      void import('./AdminDashboard');
      void import('./AdminOrders');
      void import('./AdminUsers');
      void import('./AdminProducts');
      void import('./AdminProductEdit');
      void import('./AdminCategories');
      void import('./AdminDiscounts');
      void import('./AdminWallet');
      void import('./AdminPaymentMethods');
      void import('./AdminPaymentIssues');
      void import('./AdminDisputes');
      void import('./AdminTransfers');
      void import('./AdminUsdt');
      void import('./AdminSellerApps');
      void import('./AdminSellerProducts');
      void import('./AdminPush');
      void import('./AdminBroadcast');
      void import('./AdminAppConfig');
      void import('./AdminSmmImport');
      void import('./AdminToolverioImport');
      void import('./AdminLookup');
      void import('./AdminHeroes');
      void import('./AdminArchive');
    }, 400);
    return () => window.clearTimeout(timer);
  }, [isAdmin]);

  if (!isAdmin) return <Navigate to="/" replace />;

  return (
    // Admin is a deliberately light desktop tool: it pins the light token set
    // instead of following the phone app's theme.
    <div data-theme="light" className="theme-light min-h-screen bg-canvas text-fg">
      <header className="bg-cream-100 border-b border-ink-900/5 safe-top">
        <div className="px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="w-9 h-9 rounded-full bg-white flex items-center justify-center shadow-sm active:scale-95 transition"
            >
              <ArrowLeft size={16} className="text-ink-700" />
            </Link>
            <h1 className="font-bold text-[17px] tracking-tight text-ink-900">Admin Panel</h1>
          </div>
          <Link
            to="/"
            className="h-9 px-3 rounded-full bg-white text-ink-700 shadow-sm text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition"
          >
            Store
          </Link>
        </div>
      </header>

      <div className="p-3 pb-24 space-y-4">
        <nav className="space-y-2">
          {folders.map((folder) => {
            const isOpen = openKey === folder.key;
            const holdsCurrentPage = folderForPath(location.pathname) === folder.key;

            return (
              <div key={folder.key} className="overflow-hidden rounded-2xl bg-white shadow-sm">
                <button
                  onClick={() => setOpenKey(isOpen ? null : folder.key)}
                  className="flex w-full items-center gap-3 p-3 active:bg-ink-900/[0.03]"
                >
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                      holdsCurrentPage ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-700'
                    }`}
                  >
                    <folder.icon size={17} />
                  </span>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block text-[13px] font-bold text-ink-900">{folder.title}</span>
                    <span className="block truncate text-[10.5px] text-ink-500">
                      {folder.items.map((i) => i.label).join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-ink-900/5 px-2 py-0.5 text-[10px] font-bold text-ink-600">
                    {folder.items.length}
                  </span>
                  <ChevronDown
                    size={16}
                    className={`shrink-0 text-ink-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {isOpen && (
                  <div className="space-y-1 border-t border-ink-900/[0.06] p-2">
                    {folder.items.map((item) => {
                      const active = holdsCurrentPage && isItemActive(item, location.pathname, location.search);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          onClick={() => setOpenKey(folder.key)}
                          className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 transition active:scale-[0.99] ${
                            active ? 'bg-brand-600 text-white' : 'text-ink-700 hover:bg-ink-900/5'
                          }`}
                        >
                          <item.icon size={15} />
                          <span className="text-[12.5px] font-semibold">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div>
          <Outlet />
        </div>
      </div>
    </div>
  );
}
