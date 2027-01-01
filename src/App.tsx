import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useState, type ReactElement } from 'react';
import { LOGIN_EVENT, peekNext, clearNext } from '@/lib/requireLogin';
import { useAuth } from '@/context/AuthContext';
import VersionGate from '@/components/VersionGate';
import NotificationBridge from '@/components/NotificationBridge';
import BackButtonHandler from '@/components/BackButtonHandler';
import Login from '@/pages/Login';
import Home from '@/pages/Home';
import Categories from '@/pages/Categories';
import Search from '@/pages/Search';
import ProductDetails from '@/pages/ProductDetails';
import Checkout from '@/pages/Checkout';
import PayOrder from '@/pages/PayOrder';
import Wallet from '@/pages/Wallet';
import MyProducts from '@/pages/MyProducts';
import Profile from '@/pages/Profile';
import Orders from '@/pages/Orders';
import OrderDetails from '@/pages/OrderDetails';
// Heavy screens load on demand, so the first paint is small.
const SecureReader = lazy(() => import('@/pages/SecureReader'));
const AdminLayout = lazy(() => import('@/pages/admin/AdminLayout'));
const AdminDashboard = lazy(() => import('@/pages/admin/AdminDashboard'));
const AdminSellerApps = lazy(() => import('@/pages/admin/AdminSellerApps'));
const AdminSellerProducts = lazy(() => import('@/pages/admin/AdminSellerProducts'));
const AdminArchive = lazy(() => import('@/pages/admin/AdminArchive'));
const AdminLookup = lazy(() => import('@/pages/admin/AdminLookup'));
const AdminBroadcast = lazy(() => import('@/pages/admin/AdminBroadcast'));
const AdminPush = lazy(() => import('@/pages/admin/AdminPush'));
const AdminAppConfig = lazy(() => import('@/pages/admin/AdminAppConfig'));
const AdminHeroes = lazy(() => import('@/pages/admin/AdminHeroes'));
const AdminSmmImport = lazy(() => import('@/pages/admin/AdminSmmImport'));
const AdminToolverioImport = lazy(() => import('@/pages/admin/AdminToolverioImport'));
const AdminProducts = lazy(() => import('@/pages/admin/AdminProducts'));
const AdminDiscounts = lazy(() => import('@/pages/admin/AdminDiscounts'));
const AdminPaymentIssues = lazy(() => import('@/pages/admin/AdminPaymentIssues'));
const AdminProductEdit = lazy(() => import('@/pages/admin/AdminProductEdit'));
const AdminCategories = lazy(() => import('@/pages/admin/AdminCategories'));
const AdminOrders = lazy(() => import('@/pages/admin/AdminOrders'));
const AdminUsers = lazy(() => import('@/pages/admin/AdminUsers'));
const AdminPaymentMethods = lazy(() => import('@/pages/admin/AdminPaymentMethods'));
const AdminWallet = lazy(() => import('@/pages/admin/AdminWallet'));
const AdminDisputes = lazy(() => import('@/pages/admin/AdminDisputes'));
const AdminTransfers = lazy(() => import('@/pages/admin/AdminTransfers'));
const AdminUsdt = lazy(() => import('@/pages/admin/AdminUsdt'));
import Favorites from '@/pages/Favorites';
import HotDeals from '@/pages/HotDeals';
import Notifications from '@/pages/Notifications';
import About from '@/pages/About';
import BecomeSeller from '@/pages/BecomeSeller';
import SellerDashboard from '@/pages/SellerDashboard';
import UploadProduct from '@/pages/seller/UploadProduct';
import SellerProductDetail from '@/pages/seller/SellerProductDetail';
import BottomNav from '@/components/BottomNav';
import DesktopDock from '@/components/DesktopDock';
import Header from '@/components/Header';
import FullScreenLoader from '@/components/FullScreenLoader';
import ErrorBoundary from '@/components/ErrorBoundary';
import PrivacyPolicy from '@/pages/PrivacyPolicy';
import TermsOfService from '@/pages/TermsOfService';
import DealsInbox from '@/pages/DealsInbox';
import ChatRoom from '@/pages/ChatRoom'; // We will build this next!
import EditProfile from '@/pages/EditProfile';
import UserProfile from '@/pages/UserProfile';
import ChatDetails from '@/pages/ChatDetails';
import { startPresence, stopPresence, leavePresence } from '@/lib/presence';

function Gate({ user, children }: { user: boolean; children: ReactElement }) {
  const loc = useLocation();
  if (user) return children;
  try { sessionStorage.setItem('sg_next', loc.pathname + loc.search); } catch { /* ignore */ }
  return <Navigate to="/login" replace />;
}

function LoginRequiredBridge() {
  const nav = useNavigate();
  useEffect(() => {
    const open = () => nav('/login');
    window.addEventListener(LOGIN_EVENT, open);
    return () => window.removeEventListener(LOGIN_EVENT, open);
  }, [nav]);
  return null;
}

/**
 * Keeps the signed-in user's presence alive while the app is in the foreground
 * and honours the "Show my online status" setting. Rendered once, app-wide, so
 * every chat header can see the same online set.
 */
function PresenceHeartbeat() {
  const { user, profile } = useAuth();
  const enabled = !!user && (profile?.show_online_status ?? true);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId || !enabled) {
      stopPresence();
      return;
    }
    startPresence(userId);
    return () => stopPresence();
  }, [userId, enabled]);

  useEffect(() => () => { void leavePresence(); }, []);

  return null;
}

function PostLogin() {
  const nav = useNavigate();
  const [target] = useState(() => peekNext() || '/');
  useEffect(() => {
    clearNext();
    nav(target, { replace: true });
  }, [nav, target]);
  return null;
}

const HIDE_NAV_ON = ['/login', '/checkout', '/pay/', '/admin', '/read/', '/privacy', '/terms', '/chat/', '/product/'];

/** Routes whose header is rendered once by App and stays mounted across tabs. */
const HEADER_ROUTES = new Set(['/', '/categories', '/profile', '/deals', '/orders', '/my-products', '/favorites', '/hot-deals']);

export default function App() {
  const { user, loading } = useAuth();
  const location = useLocation();

  // Keep search engines out of private/account routes; index public pages.
  useEffect(() => {
    const privatePrefixes = [
      '/login', '/checkout', '/pay/', '/admin', '/read/', '/wallet', '/my-products',
      '/orders', '/profile', '/favorites', '/notifications', '/deals', '/chat/',
      '/become-seller', '/seller/', '/u/', '/categories?no'
    ];
    const isPrivate = privatePrefixes.some((p) => location.pathname.startsWith(p));
    const robots = isPrivate ? 'noindex, nofollow' : 'index, follow';
    let el = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute('name', 'robots');
      document.head.appendChild(el);
    }
    el.setAttribute('content', robots);
  }, [location.pathname]);

  if (loading) return <FullScreenLoader />;

  const isAdminRoute = location.pathname.startsWith('/admin');
  const isDealsRoute = location.pathname === '/deals' || location.pathname.startsWith('/deals/');
  const showNav = !HIDE_NAV_ON.some((p) => location.pathname.startsWith(p));
  const showHeader = HEADER_ROUTES.has(location.pathname);
  // Desktop (>=1024px) gets the one global top bar on every normal screen;
  // mobile and tablet keep the exact header rules they had before.
  const desktopHeader = !isAdminRoute && !HIDE_NAV_ON.some((p) => location.pathname.startsWith(p));

  return (
    <VersionGate>
      {user && <NotificationBridge />}
      <PresenceHeartbeat />
      <LoginRequiredBridge />
      <BackButtonHandler />
      <div className="relative h-full w-full bg-canvas text-fg">
        {/* One scroll container for the whole app. The header is sticky inside
            it and the bottom bar is fixed, so only the content scrolls. */}
        <div id="app-scroll" className={isDealsRoute ? 'desk:overflow-hidden' : undefined}>
          <div className={isAdminRoute || isDealsRoute ? '' : 'lg:px-8'}>
            <Header showSearch={location.pathname === '/'} hide={!showHeader} desktopNav={desktopHeader} />
            {/* Admin pages load their own chunk. Keep the light panel background
                instead of dropping a full-screen logo on every tap. */}
            <Suspense fallback={isAdminRoute ? <div className="min-h-screen bg-canvas" /> : <FullScreenLoader />}>
              <ErrorBoundary key={location.pathname}>
              <Routes>
            {!user && <Route path="/login" element={<Login />} />}
            <Route path="/" element={<Home />} />
            <Route path="/categories" element={<Categories />} />
            <Route path="/search" element={<Search />} />
            <Route path="/product/:id" element={<ProductDetails />} />
            <Route path="/about" element={<About />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/become-seller" element={<Gate user={!!user}><BecomeSeller /></Gate>} />
            <Route path="/seller/dashboard" element={<Gate user={!!user}><SellerDashboard /></Gate>} />
            <Route path="/seller/upload" element={<Gate user={!!user}><UploadProduct /></Gate>} />
            <Route path="/seller/product/:id" element={<Gate user={!!user}><SellerProductDetail /></Gate>} />
            
            {/* DEALS ROUTES */}
            <Route path="/deals" element={<Gate user={!!user}><DealsInbox /></Gate>} />
            <Route path="/chat/:id" element={<Gate user={!!user}><ChatRoom /></Gate>} />
            <Route path="/chat/:id/details" element={<Gate user={!!user}><ChatDetails /></Gate>} />
            
            <Route path="/checkout" element={<Gate user={!!user}><Checkout /></Gate>} />
            <Route path="/pay/:id" element={<Gate user={!!user}><PayOrder /></Gate>} />
            <Route path="/wallet" element={<Gate user={!!user}><Wallet /></Gate>} />

            {/* P2P USDT SETTLEMENT — opened from the offer card in the chat */}
            <Route path="/my-products" element={<Gate user={!!user}><MyProducts /></Gate>} />
            <Route path="/orders" element={<Gate user={!!user}><Orders /></Gate>} />
            <Route path="/orders/:id" element={<Gate user={!!user}><OrderDetails /></Gate>} />
            <Route path="/read/:id" element={<Gate user={!!user}><SecureReader /></Gate>} />
            <Route path="/favorites" element={<Gate user={!!user}><Favorites /></Gate>} />
            <Route path="/hot-deals" element={<HotDeals />} />
            <Route path="/notifications" element={<Gate user={!!user}><Notifications /></Gate>} />
            <Route path="/profile" element={<Gate user={!!user}><Profile /></Gate>} />
            <Route path="/profile/edit" element={<Gate user={!!user}><EditProfile /></Gate>} />
            <Route path="/u/:id" element={<Gate user={!!user}><UserProfile /></Gate>} />

            <Route path="/admin" element={<Gate user={!!user}><AdminLayout /></Gate>}>
              <Route index element={<AdminDashboard />} />
              <Route path="sellers" element={<AdminSellerApps />} />
              <Route path="seller-products" element={<AdminSellerProducts />} />
              <Route path="archive" element={<AdminArchive />} />
              <Route path="lookup" element={<AdminLookup />} />
              <Route path="smm" element={<AdminSmmImport />} />
              <Route path="toolverio" element={<AdminToolverioImport />} />
              <Route path="broadcast" element={<AdminBroadcast />} />
              <Route path="push" element={<AdminPush />} />
              <Route path="app-config" element={<AdminAppConfig />} />
              <Route path="heroes" element={<AdminHeroes />} />
              <Route path="products" element={<AdminProducts />} />
              <Route path="products/new" element={<AdminProductEdit />} />
              <Route path="products/:id" element={<AdminProductEdit />} />
              <Route path="discounts" element={<AdminDiscounts />} />
              <Route path="categories" element={<AdminCategories />} />
              <Route path="orders" element={<AdminOrders />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="payments" element={<AdminPaymentMethods />} />
              <Route path="payment-checks" element={<AdminPaymentIssues />} />
              <Route path="wallet" element={<AdminWallet />} />
              <Route path="disputes" element={<AdminDisputes />} />
              <Route path="transfers" element={<AdminTransfers />} />
              <Route path="usdt" element={<AdminUsdt />} />
            </Route>
            <Route path="*" element={user ? <PostLogin /> : <Navigate to="/" replace />} />
              </Routes>
              </ErrorBoundary>
            </Suspense>
          </div>
        </div>
        {showNav && <BottomNav />}
        {showNav && <DesktopDock />}
      </div>
    </VersionGate>
  );
}
