import { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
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
  const showNav = user && !HIDE_NAV_ON.some((p) => location.pathname.startsWith(p));

  return (
    <VersionGate>
      {user && <NotificationBridge />}
      <BackButtonHandler />
      <div className="min-h-screen w-full bg-white lg:bg-[#eef5f0] relative">
        <div className={isAdminRoute ? '' : 'lg:max-w-[1280px] lg:mx-auto lg:px-4'}>
        <Routes>
          {!user && <Route path="/login" element={<Login />} />}

          <Route path="/" element={user ? <Home /> : <Navigate to="/login" />} />
          <Route path="/categories" element={user ? <Categories /> : <Navigate to="/login" />} />
          <Route path="/search" element={user ? <Search /> : <Navigate to="/login" />} />
          <Route path="/product/:id" element={user ? <ProductDetails /> : <Navigate to="/login" />} />
          <Route path="/cart" element={user ? <Cart /> : <Navigate to="/login" />} />
          <Route path="/checkout" element={user ? <Checkout /> : <Navigate to="/login" />} />
          <Route path="/pay/:id" element={user ? <PayOrder /> : <Navigate to="/login" />} />
          <Route path="/wallet" element={user ? <Wallet /> : <Navigate to="/login" />} />
          <Route path="/my-products" element={user ? <MyProducts /> : <Navigate to="/login" />} />
          <Route path="/orders" element={user ? <Orders /> : <Navigate to="/login" />} />
          <Route path="/orders/:id" element={user ? <OrderDetails /> : <Navigate to="/login" />} />
          <Route path="/favorites" element={user ? <Favorites /> : <Navigate to="/login" />} />
          <Route path="/notifications" element={user ? <Notifications /> : <Navigate to="/login" />} />
          <Route path="/profile" element={user ? <Profile /> : <Navigate to="/login" />} />

          <Route path="/admin/lock" element={user ? <AdminLock /> : <Navigate to="/login" />} />

          <Route path="/admin" element={user ? <AdminLayout /> : <Navigate to="/login" />}>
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

          <Route path="*" element={<Navigate to={user ? '/' : '/login'} />} />
        </Routes>
        </div>

        {showNav && <BottomNav />}
      </div>
    </VersionGate>
  );
}
