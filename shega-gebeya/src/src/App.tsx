import { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useState, type ReactElement } from 'react';
import { LOGIN_EVENT, peekNext, clearNext } from '@/lib/requireLogin';
import { useAuth } from '@/context/AuthContext';
import { lockAdmin } from '@/lib/adminLock';
import VersionGate from '@/components/VersionGate';
import NotificationBridge from '@/components/NotificationBridge';
import BackButtonHandler from '@/components/BackButtonHandler';
import Login from '@/pages/Login';
import Home from '@/pages/Home';
import Categories from '@/pages/Categories';
import Search from '@/pages/Search';
import ProductDetails from '@/pages/ProductDetails';
import Cart from '@/pages/Cart';
import Checkout from '@/pages/Checkout';
import PayOrder from '@/pages/PayOrder';
import Wallet from '@/pages/Wallet';
import MyProducts from '@/pages/MyProducts';
import Profile from '@/pages/Profile';
import Orders from '@/pages/Orders';
import OrderDetails from '@/pages/OrderDetails';
import Favorites from '@/pages/Favorites';
import Notifications from '@/pages/Notifications';
import BottomNav from '@/components/BottomNav';
import FullScreenLoader from '@/components/FullScreenLoader';
import AdminLock from '@/pages/admin/AdminLock';
import AdminLayout from '@/pages/admin/AdminLayout';
import AdminDashboard from '@/pages/admin/AdminDashboard';
import AdminLookup from '@/pages/admin/AdminLookup';
import AdminBroadcast from '@/pages/admin/AdminBroadcast';
import AdminAppConfig from '@/pages/admin/AdminAppConfig';
import AdminSmmImport from '@/pages/admin/AdminSmmImport';
import AdminToolverioImport from '@/pages/admin/AdminToolverioImport';
import AdminNexusImport from '@/pages/admin/AdminNexusImport';
import AdminVendoriaImport from '@/pages/admin/AdminVendoriaImport';
import AdminProducts from '@/pages/admin/AdminProducts';
import AdminProductEdit from '@/pages/admin/AdminProductEdit';
import AdminCategories from '@/pages/admin/AdminCategories';
import AdminOrders from '@/pages/admin/AdminOrders';
import AdminUsers from '@/pages/admin/AdminUsers';
import AdminPaymentMethods from '@/pages/admin/AdminPaymentMethods';
import AdminWallet from '@/pages/admin/AdminWallet';
import SellerDashboard from '@/pages/seller/SellerDashboard';
import SellerApply from '@/pages/seller/SellerApply';
import SellerProducts from '@/pages/seller/SellerProducts';
import SellerProductUpload from '@/pages/seller/SellerProductUpload';
import SellerEarnings from '@/pages/seller/SellerEarnings';

/** Wraps pages that need an account. Guests are sent to /login and returned here afterwards. */
function Gate({ user, children }: { user: boolean; children: ReactElement }) {
  const loc = useLocation();
  if (user) return children;
  try { sessionStorage.setItem('sg_next', loc.pathname + loc.search); } catch { /* ignore */ }
  return <Navigate to="/login" replace />;
}

/** Opens /login when any component calls requireLogin(). */
function LoginRequiredBridge() {
  const nav = useNavigate();
  useEffect(() => {
    const open = () => nav('/login');
    window.addEventListener(LOGIN_EVENT, open);
    return () => window.removeEventListener(LOGIN_EVENT, open);
  }, [nav]);
  return null;
}

/** Runs right after a successful login: go back to where the guest was. */
function PostLogin() {
  const nav = useNavigate();
  const [target] = useState(() => peekNext() || '/');
  useEffect(() => {
    clearNext();
    nav(target, { replace: true });
  }, [nav, target]);
  return null;
}

const HIDE_NAV_ON = ['/login', '/checkout', '/pay/', '/admin'];

export default function App() {
  const { user, loading } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (!user) return;
    if (!location.pathname.startsWith('/admin')) {
      lockAdmin(user.id);
    }
  }, [location.pathname, user]);

  if (loading) return <FullScreenLoader />;

  const isAdminRoute = location.pathname.startsWith('/admin');
  const showNav = !HIDE_NAV_ON.some((p) => location.pathname.startsWith(p));

  return (
    <VersionGate>
      {user && <NotificationBridge />}
      <LoginRequiredBridge />
      <BackButtonHandler />
      <div className="min-h-screen w-full bg-white lg:bg-[#eef5f0] relative">
        <div className={isAdminRoute ? '' : 'lg:max-w-[1280px] lg:mx-auto lg:px-4'}>
        <Routes>
          {!user && <Route path="/login" element={<Login />} />}

          <Route path="/" element={<Home />} />
          <Route path="/categories" element={<Categories />} />
          <Route path="/search" element={<Search />} />
          <Route path="/product/:id" element={<ProductDetails />} />
          <Route path="/cart" element={<Gate user={!!user}><Cart /></Gate>} />
          <Route path="/checkout" element={<Gate user={!!user}><Checkout /></Gate>} />
          <Route path="/pay/:id" element={<Gate user={!!user}><PayOrder /></Gate>} />
          <Route path="/wallet" element={<Gate user={!!user}><Wallet /></Gate>} />
          <Route path="/my-products" element={<Gate user={!!user}><MyProducts /></Gate>} />
          <Route path="/orders" element={<Gate user={!!user}><Orders /></Gate>} />
          <Route path="/orders/:id" element={<Gate user={!!user}><OrderDetails /></Gate>} />
          <Route path="/favorites" element={<Gate user={!!user}><Favorites /></Gate>} />
          <Route path="/notifications" element={<Gate user={!!user}><Notifications /></Gate>} />
          <Route path="/profile" element={<Gate user={!!user}><Profile /></Gate>} />

          <Route path="/admin/lock" element={<Gate user={!!user}><AdminLock /></Gate>} />

          <Route path="/admin" element={<Gate user={!!user}><AdminLayout /></Gate>}>
            <Route index element={<AdminDashboard />} />
            <Route path="lookup" element={<AdminLookup />} />
            <Route path="smm" element={<AdminSmmImport />} />
            <Route path="toolverio" element={<AdminToolverioImport />} />
            <Route path="nexus" element={<AdminNexusImport />} />
            <Route path="vendoria" element={<AdminVendoriaImport />} />
            <Route path="broadcast" element={<AdminBroadcast />} />
            <Route path="app-config" element={<AdminAppConfig />} />
            <Route path="products" element={<AdminProducts />} />
            <Route path="products/new" element={<AdminProductEdit />} />
            <Route path="products/:id" element={<AdminProductEdit />} />
            <Route path="categories" element={<AdminCategories />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="payments" element={<AdminPaymentMethods />} />
            <Route path="wallet" element={<AdminWallet />} />
          </Route>

          <Route path="/seller/apply" element={<Gate user={!!user}><SellerApply /></Gate>} />
          <Route path="/seller" element={<Gate user={!!user}><SellerDashboard /></Gate>} />
          <Route path="/seller/products" element={<Gate user={!!user}><SellerProducts /></Gate>} />
          <Route path="/seller/products/new" element={<Gate user={!!user}><SellerProductUpload /></Gate>} />
          <Route path="/seller/earnings" element={<Gate user={!!user}><SellerEarnings /></Gate>} />

          <Route path="*" element={user ? <PostLogin /> : <Navigate to="/" replace />} />
        </Routes>
        </div>

        {showNav && <BottomNav />}
      </div>
    </VersionGate>
  );
}
