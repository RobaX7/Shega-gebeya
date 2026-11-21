#!/usr/bin/env bash
set -euo pipefail

echo "→ Scaffolding Shega Gebeya…"

mkdir -p public
mkdir -p supabase/functions/create-telebirr-payment
mkdir -p supabase/functions/telebirr-webhook
mkdir -p supabase/functions/verify-payment
mkdir -p src/lib
mkdir -p src/context
mkdir -p src/components
mkdir -p src/pages/admin

# ---------------- root ----------------
cat > .env.example <<'SHEGA_EOF'
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=

# server-side only (Supabase Edge Function secrets)
TELEBIRR_ENVIRONMENT=
TELEBIRR_FABRIC_APP_ID=
TELEBIRR_APP_SECRET=
TELEBIRR_MERCHANT_APP_ID=
TELEBIRR_MERCHANT_CODE=
TELEBIRR_PRIVATE_KEY=
TELEBIRR_PUBLIC_KEY=
TELEBIRR_NOTIFY_URL=
TELEBIRR_REDIRECT_URL=

SUPABASE_SERVICE_ROLE_KEY=
SHEGA_EOF

cat > .gitignore <<'SHEGA_EOF'
node_modules
dist
.env
.env.local
.env.*.local
.DS_Store
*.log
supabase/.temp
supabase/.branches
SHEGA_EOF

cat > package.json <<'SHEGA_EOF'
{
  "name": "shega-gebeya",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "@supabase/supabase-js": "^2.45.0",
    "clsx": "^2.1.1",
    "lucide-react": "^0.441.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.26.0",
    "tailwind-merge": "^2.5.2"
  },
  "devDependencies": {
    "@types/react": "^18.3.5",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.1",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.45",
    "tailwindcss": "^3.4.10",
    "typescript": "^5.5.4",
    "vite": "^5.4.3"
  }
}
SHEGA_EOF

cat > tsconfig.json <<'SHEGA_EOF'
{
  "compilerOptions": {
    "target": "ES2022",
    "useDefineForClassFields": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": false,
    "noUnusedParameters": false,
    "noFallthroughCasesInSwitch": true,
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"] }
  },
  "include": ["src"]
}
SHEGA_EOF

cat > vite.config.ts <<'SHEGA_EOF'
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: { port: 5173, host: true },
  build: { target: 'es2020', sourcemap: false }
});
SHEGA_EOF

cat > tailwind.config.js <<'SHEGA_EOF'
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50:'#eef8f3',100:'#d6efe2',500:'#1f9d55',600:'#178a49',700:'#0f7038',900:'#0a4a26' },
        ink: { 900:'#0b0f0d',800:'#151b18',700:'#1f2723',500:'#4a5751',300:'#8a958f' }
      },
      fontFamily: { sans: ['Inter','system-ui','-apple-system','sans-serif'] },
      boxShadow: { card: '0 1px 2px rgba(0,0,0,0.04), 0 4px 12px rgba(0,0,0,0.04)' }
    }
  },
  plugins: []
};
SHEGA_EOF

cat > postcss.config.js <<'SHEGA_EOF'
export default { plugins: { tailwindcss: {}, autoprefixer: {} } };
SHEGA_EOF

cat > index.html <<'SHEGA_EOF'
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
    <meta name="theme-color" content="#1f9d55" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="/icon-192.png" />
    <title>Shega Gebeya</title>
  </head>
  <body class="bg-white text-ink-900 antialiased overscroll-none">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
SHEGA_EOF

# ---------------- public ----------------
cat > public/manifest.webmanifest <<'SHEGA_EOF'
{
  "name": "Shega Gebeya",
  "short_name": "Shega",
  "description": "Ethiopia's digital marketplace",
  "start_url": "/",
  "display": "standalone",
  "orientation": "portrait",
  "background_color": "#ffffff",
  "theme_color": "#1f9d55",
  "icons": [
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any maskable" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable" }
  ]
}
SHEGA_EOF

cat > public/sw.js <<'SHEGA_EOF'
const CACHE = 'shega-v1';
const ASSETS = ['/', '/index.html', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api') || url.pathname.includes('supabase')) return;

  e.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(request, copy));
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
SHEGA_EOF

# tiny placeholder PNGs so build doesn't fail on missing icons
python3 - <<'PY' || true
import base64, pathlib
png192 = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAYAAABS3GwHAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAAAmJLR0QA/4ePzL8AAAAHdElNRQfoCQgHChERv8QVAAAAOElEQVR42u3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAfg0mAAABYQ2vVwAAAABJRU5ErkJggg==")
pathlib.Path("public/icon-192.png").write_bytes(png192)
pathlib.Path("public/icon-512.png").write_bytes(png192)
PY

# ---------------- src ----------------
cat > src/index.css <<'SHEGA_EOF'
@tailwind base;
@tailwind components;
@tailwind utilities;

@layer base {
  html, body, #root { height: 100%; }
  body { -webkit-tap-highlight-color: transparent; font-family: Inter, system-ui, -apple-system, sans-serif; }
  * { -webkit-font-smoothing: antialiased; }
}

@layer utilities {
  .no-scrollbar::-webkit-scrollbar { display: none; }
  .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
  .safe-top { padding-top: env(safe-area-inset-top); }
  .safe-bottom { padding-bottom: env(safe-area-inset-bottom); }
}

.skeleton {
  background: linear-gradient(90deg, #eef0ee 0%, #f6f8f6 50%, #eef0ee 100%);
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
}
@keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

@keyframes slide-up { from { transform: translateY(20px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
.toast-enter { animation: slide-up 0.24s ease-out; }

.inp {
  width: 100%;
  padding: 0.6rem 0.75rem;
  border-radius: 0.75rem;
  border: 1px solid rgba(11,15,13,0.1);
  outline: none;
  font-size: 0.875rem;
  background: #fff;
}
.inp:focus { border-color: #1f9d55; box-shadow: 0 0 0 3px rgba(31,157,85,0.15); }
SHEGA_EOF

cat > src/main.tsx <<'SHEGA_EOF'
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { ToastProvider } from './context/ToastContext';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <CartProvider>
            <App />
          </CartProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>
);
SHEGA_EOF

cat > src/App.tsx <<'SHEGA_EOF'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import Login from '@/pages/Login';
import Home from '@/pages/Home';
import Categories from '@/pages/Categories';
import Search from '@/pages/Search';
import ProductDetails from '@/pages/ProductDetails';
import Cart from '@/pages/Cart';
import Checkout from '@/pages/Checkout';
import MyProducts from '@/pages/MyProducts';
import Profile from '@/pages/Profile';
import Orders from '@/pages/Orders';
import OrderDetails from '@/pages/OrderDetails';
import Favorites from '@/pages/Favorites';
import BottomNav from '@/components/BottomNav';
import FullScreenLoader from '@/components/FullScreenLoader';
import AdminLayout from '@/pages/admin/AdminLayout';
import AdminDashboard from '@/pages/admin/AdminDashboard';
import AdminProducts from '@/pages/admin/AdminProducts';
import AdminProductEdit from '@/pages/admin/AdminProductEdit';
import AdminCategories from '@/pages/admin/AdminCategories';
import AdminOrders from '@/pages/admin/AdminOrders';
import AdminUsers from '@/pages/admin/AdminUsers';

const HIDE_NAV_ON = ['/login', '/checkout'];

export default function App() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullScreenLoader />;
  const showNav = user && !HIDE_NAV_ON.some((p) => location.pathname.startsWith(p));

  return (
    <div className="min-h-full bg-white">
      <Routes>
        {!user && <Route path="/login" element={<Login />} />}
        <Route path="/" element={user ? <Home /> : <Navigate to="/login" />} />
        <Route path="/categories" element={user ? <Categories /> : <Navigate to="/login" />} />
        <Route path="/search" element={user ? <Search /> : <Navigate to="/login" />} />
        <Route path="/product/:id" element={user ? <ProductDetails /> : <Navigate to="/login" />} />
        <Route path="/cart" element={user ? <Cart /> : <Navigate to="/login" />} />
        <Route path="/checkout" element={user ? <Checkout /> : <Navigate to="/login" />} />
        <Route path="/my-products" element={user ? <MyProducts /> : <Navigate to="/login" />} />
        <Route path="/orders" element={user ? <Orders /> : <Navigate to="/login" />} />
        <Route path="/orders/:id" element={user ? <OrderDetails /> : <Navigate to="/login" />} />
        <Route path="/favorites" element={user ? <Favorites /> : <Navigate to="/login" />} />
        <Route path="/profile" element={user ? <Profile /> : <Navigate to="/login" />} />
        <Route path="/admin" element={user ? <AdminLayout /> : <Navigate to="/login" />}>
          <Route index element={<AdminDashboard />} />
          <Route path="products" element={<AdminProducts />} />
          <Route path="products/new" element={<AdminProductEdit />} />
          <Route path="products/:id" element={<AdminProductEdit />} />
          <Route path="categories" element={<AdminCategories />} />
          <Route path="orders" element={<AdminOrders />} />
          <Route path="users" element={<AdminUsers />} />
        </Route>
        <Route path="*" element={<Navigate to={user ? '/' : '/login'} />} />
      </Routes>
      {showNav && <BottomNav />}
    </div>
  );
}
SHEGA_EOF

# ---------------- lib ----------------
cat > src/lib/supabase.ts <<'SHEGA_EOF'
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!url || !anon) {
  console.warn('[Shega] Missing Supabase env vars — set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY');
}

export const supabase = createClient(url, anon, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});
SHEGA_EOF

cat > src/lib/types.ts <<'SHEGA_EOF'
export type Role = 'user' | 'admin';
export type OrderStatus = 'pending' | 'payment_pending' | 'paid' | 'processing' | 'completed' | 'cancelled' | 'refunded';

export interface Profile {
  id: string; email: string; full_name: string | null; phone: string | null;
  avatar_url: string | null; balance: number; role: Role; is_disabled: boolean; created_at: string;
}

export interface Category {
  id: string; name: string; slug: string; image_url: string | null;
  position: number; is_active: boolean; created_at: string;
}

export interface Product {
  id: string; name: string; description: string; price: number; compare_at_price: number | null;
  category_id: string | null; stock: number; images: string[]; thumbnail: string | null;
  brand: string | null; sku: string | null; is_active: boolean; is_featured: boolean;
  created_at: string; updated_at: string;
}

export interface DigitalProduct {
  id: string; product_id: string;
  content_type: 'file' | 'license_key' | 'activation_code' | 'text' | 'link' | 'credentials';
  storage_path: string | null; content: string | null; created_at: string;
}

export interface Order {
  id: string; user_id: string; status: OrderStatus; subtotal: number; total: number;
  payment_reference: string | null; paid_at: string | null; created_at: string; updated_at: string;
}

export interface OrderItem {
  id: string; order_id: string; product_id: string; product_name: string;
  unit_price: number; quantity: number;
}

export interface CartItem {
  id: string; user_id: string; product_id: string; quantity: number; created_at: string;
}

export interface Favorite { id: string; user_id: string; product_id: string; created_at: string; }

export interface WalletTransaction {
  id: string; user_id: string; amount: number;
  type: 'credit' | 'debit' | 'refund' | 'purchase';
  reason: string | null; order_id: string | null; created_by: string | null; created_at: string;
}

export interface Notification {
  id: string; user_id: string; title: string; body: string; read: boolean; created_at: string;
}
SHEGA_EOF

cat > src/lib/utils.ts <<'SHEGA_EOF'
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...args: ClassValue[]) => twMerge(clsx(args));

export const birr = (n: number) =>
  new Intl.NumberFormat('en-ET', { style: 'currency', currency: 'ETB', maximumFractionDigits: 2 }).format(n || 0);

export const discountPct = (price: number, compare: number | null) => {
  if (!compare || compare <= price) return 0;
  return Math.round(((compare - price) / compare) * 100);
};

export const initials = (name?: string | null, email?: string | null) => {
  const src = (name || email || '?').trim();
  return src.slice(0, 1).toUpperCase();
};

export const debounce = <T extends (...a: any[]) => void>(fn: T, ms = 300) => {
  let t: any;
  return (...args: Parameters<T>) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};
SHEGA_EOF

echo "→ src/lib done"

# ---------------- context ----------------
cat > src/context/ToastContext.tsx <<'SHEGA_EOF'
import { createContext, useCallback, useContext, useState, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Toast = { id: string; message: string; type: 'success' | 'error' | 'info' };
interface Ctx { push: (msg: string, type?: Toast['type']) => void; }
const ToastCtx = createContext<Ctx>({ push: () => {} });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: string, type: Toast['type'] = 'info') => {
    const id = crypto.randomUUID();
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="fixed left-0 right-0 bottom-24 flex flex-col items-center gap-2 px-4 pointer-events-none z-[100]">
        {toasts.map((t) => (
          <div key={t.id} className={cn(
            'toast-enter px-4 py-2.5 rounded-2xl text-sm font-medium shadow-lg max-w-sm w-full text-center',
            t.type === 'success' && 'bg-brand-600 text-white',
            t.type === 'error' && 'bg-red-600 text-white',
            t.type === 'info' && 'bg-ink-900 text-white'
          )}>{t.message}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
SHEGA_EOF

cat > src/context/AuthContext.tsx <<'SHEGA_EOF'
import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';

interface AuthState {
  session: Session | null; user: User | null; profile: Profile | null; loading: boolean; isAdmin: boolean;
  refreshProfile: () => Promise<void>; signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState>({
  session: null, user: null, profile: null, loading: true, isAdmin: false,
  refreshProfile: async () => {}, signOut: async () => {}
});
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (uid: string) => {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (error) { setProfile(null); return; }
    if (!data) {
      const { data: created } = await supabase.from('profiles').insert({
        id: uid,
        email: (await supabase.auth.getUser()).data.user?.email ?? '',
        balance: 0, role: 'user'
      }).select('*').single();
      setProfile(created ?? null);
    } else { setProfile(data); }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session?.user) loadProfile(data.session.user.id).finally(() => setLoading(false));
      else setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      if (s?.user) loadProfile(s.user.id); else setProfile(null);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const refreshProfile = useCallback(async () => { if (session?.user) await loadProfile(session.user.id); }, [session, loadProfile]);
  const signOut = useCallback(async () => {
    await supabase.auth.signOut(); setProfile(null); setSession(null);
  }, []);

  return (
    <Ctx.Provider value={{ session, user: session?.user ?? null, profile, loading, isAdmin: profile?.role === 'admin', refreshProfile, signOut }}>
      {children}
    </Ctx.Provider>
  );
}
SHEGA_EOF

cat > src/context/CartContext.tsx <<'SHEGA_EOF'
import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from './AuthContext';
import type { CartItem, Product } from '@/lib/types';
import { useToast } from './ToastContext';

export interface CartLine extends CartItem { product: Product; }

interface CartCtx {
  items: CartLine[]; count: number; subtotal: number; loading: boolean;
  add: (productId: string, qty?: number) => Promise<void>;
  remove: (cartId: string) => Promise<void>;
  setQty: (cartId: string, qty: number) => Promise<void>;
  clear: () => Promise<void>; reload: () => Promise<void>;
}

const Ctx = createContext<CartCtx>({
  items: [], count: 0, subtotal: 0, loading: false,
  add: async () => {}, remove: async () => {}, setQty: async () => {}, clear: async () => {}, reload: async () => {}
});
export const useCart = () => useContext(Ctx);

export function CartProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { push } = useToast();
  const [items, setItems] = useState<CartLine[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!user) { setItems([]); return; }
    setLoading(true);
    const { data, error } = await supabase.from('cart_items').select('*, product:products(*)').eq('user_id', user.id);
    if (!error && data) setItems(data as any);
    setLoading(false);
  }, [user]);

  useEffect(() => { reload(); }, [reload]);

  const add = useCallback(async (productId: string, qty = 1) => {
    if (!user) { push('Login required', 'error'); return; }
    const existing = items.find((i) => i.product_id === productId);
    if (existing) await supabase.from('cart_items').update({ quantity: existing.quantity + qty }).eq('id', existing.id);
    else await supabase.from('cart_items').insert({ user_id: user.id, product_id: productId, quantity: qty });
    push('Added to cart', 'success');
    await reload();
  }, [user, items, push, reload]);

  const remove = useCallback(async (cartId: string) => {
    await supabase.from('cart_items').delete().eq('id', cartId); await reload();
  }, [reload]);

  const setQty = useCallback(async (cartId: string, qty: number) => {
    if (qty < 1) return remove(cartId);
    await supabase.from('cart_items').update({ quantity: qty }).eq('id', cartId); await reload();
  }, [remove, reload]);

  const clear = useCallback(async () => {
    if (!user) return;
    await supabase.from('cart_items').delete().eq('user_id', user.id); await reload();
  }, [user, reload]);

  const count = items.reduce((s, i) => s + i.quantity, 0);
  const subtotal = items.reduce((s, i) => s + i.quantity * Number(i.product?.price ?? 0), 0);

  return (
    <Ctx.Provider value={{ items, count, subtotal, loading, add, remove, setQty, clear, reload }}>
      {children}
    </Ctx.Provider>
  );
}
SHEGA_EOF

echo "→ src/context done"

# ---------------- components ----------------
cat > src/components/BottomNav.tsx <<'SHEGA_EOF'
import { NavLink } from 'react-router-dom';
import { Home, Grid3x3, ShoppingCart, Package, User } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { cn } from '@/lib/utils';

const tabs = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/categories', label: 'Categories', icon: Grid3x3 },
  { to: '/cart', label: 'Cart', icon: ShoppingCart },
  { to: '/my-products', label: 'My Products', icon: Package },
  { to: '/profile', label: 'Profile', icon: User }
];

export default function BottomNav() {
  const { count } = useCart();
  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-ink-900/5 safe-bottom z-40">
      <ul className="grid grid-cols-5 max-w-md mx-auto">
        {tabs.map((t) => (
          <li key={t.to}>
            <NavLink to={t.to} className={({ isActive }) => cn(
              'flex flex-col items-center justify-center py-2 gap-0.5 text-[11px] font-medium transition',
              isActive ? 'text-brand-600' : 'text-ink-500'
            )}>
              {({ isActive }) => (
                <>
                  <div className="relative">
                    <t.icon size={22} strokeWidth={isActive ? 2.4 : 2} />
                    {t.label === 'Cart' && count > 0 && (
                      <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-brand-600 text-white text-[10px] flex items-center justify-center font-bold">
                        {count > 99 ? '99+' : count}
                      </span>
                    )}
                  </div>
                  <span>{t.label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
SHEGA_EOF

cat > src/components/FullScreenLoader.tsx <<'SHEGA_EOF'
export default function FullScreenLoader() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-white">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-brand-600 flex items-center justify-center text-white font-bold text-xl">S</div>
        <div className="w-6 h-6 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
      </div>
    </div>
  );
}
SHEGA_EOF

cat > src/components/Skeleton.tsx <<'SHEGA_EOF'
export default function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton rounded-xl ${className}`} />;
}
SHEGA_EOF

cat > src/components/Header.tsx <<'SHEGA_EOF'
import { Link } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { birr, initials } from '@/lib/utils';

export default function Header() {
  const { profile } = useAuth();
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur safe-top">
      <div className="px-4 py-3 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-brand-600 flex items-center justify-center text-white font-bold">S</div>
          <span className="font-bold text-[15px] tracking-tight">Shega Gebeya</span>
        </Link>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 px-2.5 py-1.5 bg-ink-900/5 rounded-full text-xs font-semibold">
            <Wallet size={13} className="text-brand-600" />
            <span>{birr(profile?.balance ?? 0)}</span>
          </div>
          <Link to="/profile" className="relative w-9 h-9 rounded-full bg-ink-900/5 flex items-center justify-center overflow-hidden">
            {profile?.avatar_url ? (
              <img src={profile.avatar_url} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="text-xs font-bold text-ink-700">{initials(profile?.full_name, profile?.email)}</span>
            )}
          </Link>
        </div>
      </div>
    </header>
  );
}
SHEGA_EOF

cat > src/components/ProductCard.tsx <<'SHEGA_EOF'
import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { Product } from '@/lib/types';
import { birr, discountPct } from '@/lib/utils';
import { useCart } from '@/context/CartContext';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useState } from 'react';
import { useToast } from '@/context/ToastContext';

export default function ProductCard({ product, onFavChange }: { product: Product; onFavChange?: () => void }) {
  const { user } = useAuth();
  const { add } = useCart();
  const { push } = useToast();
  const [fav, setFav] = useState(false);
  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);

  const toggleFav = async (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (!user) return push('Login required', 'error');
    if (fav) { await supabase.from('favorites').delete().eq('user_id', user.id).eq('product_id', product.id); setFav(false); }
    else { await supabase.from('favorites').insert({ user_id: user.id, product_id: product.id }); setFav(true); }
    onFavChange?.();
  };

  return (
    <Link to={`/product/${product.id}`} className="block bg-white rounded-2xl overflow-hidden shadow-card active:scale-[0.98] transition">
      <div className="relative aspect-square bg-ink-900/5">
        {product.thumbnail ? (
          <img src={product.thumbnail} alt={product.name} loading="lazy" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-ink-300 text-sm">No image</div>
        )}
        {off > 0 && <span className="absolute top-2 left-2 bg-brand-600 text-white text-[10px] font-bold px-2 py-1 rounded-full">-{off}%</span>}
        <button onClick={toggleFav} className="absolute top-2 right-2 w-8 h-8 rounded-full bg-white/90 backdrop-blur flex items-center justify-center" aria-label="Favorite">
          <Heart size={16} className={fav ? 'fill-red-500 text-red-500' : 'text-ink-500'} />
        </button>
        {product.stock <= 0 && (
          <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-white text-xs font-semibold">OUT OF STOCK</div>
        )}
      </div>
      <div className="p-3">
        <h3 className="text-sm font-semibold text-ink-900 line-clamp-2 leading-snug">{product.name}</h3>
        <p className="text-[11px] text-ink-500 line-clamp-1 mt-0.5">{product.description}</p>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-brand-700 font-bold text-[15px]">{birr(product.price)}</span>
          {product.compare_at_price && Number(product.compare_at_price) > Number(product.price) && (
            <span className="text-[11px] text-ink-300 line-through">{birr(product.compare_at_price)}</span>
          )}
        </div>
        <button
          disabled={product.stock <= 0}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); add(product.id, 1); }}
          className="mt-2 w-full py-2 rounded-xl bg-ink-900 text-white text-xs font-semibold disabled:opacity-30 active:scale-[0.98] transition"
        >
          Add to cart
        </button>
      </div>
    </Link>
  );
}
SHEGA_EOF

echo "→ src/components done"

# ---------------- pages (user) ----------------
cat > src/pages/Login.tsx <<'SHEGA_EOF'
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';

const RESEND_COOLDOWN = 45;

export default function Login() {
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const { push } = useToast();
  const nav = useNavigate();
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async () => {
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter a valid email address'); return; }
    setLoading(true);
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    setLoading(false);
    if (error) { setError(error.message); return; }
    setStep('otp'); setCooldown(RESEND_COOLDOWN);
    push('Verification code sent', 'success');
    setTimeout(() => codeRef.current?.focus(), 150);
  };

  const verify = async () => {
    setError(null);
    if (code.length < 4) { setError('Enter the code from your email'); return; }
    setLoading(true);
    const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: 'email' });
    setLoading(false);
    if (error) { setError(error.message); return; }
    push('Welcome to Shega Gebeya', 'success');
    nav('/', { replace: true });
  };

  return (
    <div className="min-h-screen flex flex-col px-6 pt-16 pb-10 bg-white">
      <div className="flex flex-col items-center">
        <div className="w-16 h-16 rounded-3xl bg-brand-600 flex items-center justify-center text-white font-bold text-2xl">S</div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight">Shega Gebeya</h1>
        <p className="mt-1 text-sm text-ink-500 text-center max-w-xs">Ethiopia's digital marketplace. Buy. Download. Done.</p>
      </div>

      <div className="mt-12 space-y-4">
        {step === 'email' && (
          <>
            <label className="block text-xs font-semibold text-ink-700">Email</label>
            <input
              type="email" autoComplete="email" inputMode="email"
              placeholder="you@example.com" value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-12 px-4 rounded-2xl border border-ink-900/10 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 outline-none text-sm"
              onKeyDown={(e) => e.key === 'Enter' && sendCode()}
            />
            {error && <p className="text-xs text-red-600">{error}</p>}
            <button disabled={loading} onClick={sendCode} className="w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold active:scale-[0.98] transition disabled:opacity-60">
              {loading ? 'Sending…' : 'Send verification code'}
            </button>
          </>
        )}

        {step === 'otp' && (
          <>
            <div className="text-center text-sm text-ink-500">Code sent to <span className="font-semibold text-ink-900">{email}</span></div>
            <input
              ref={codeRef} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={8}
              placeholder="123456" value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className="w-full h-14 text-center text-xl font-bold tracking-[0.4em] rounded-2xl border border-ink-900/10 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 outline-none"
              onKeyDown={(e) => e.key === 'Enter' && verify()}
            />
            {error && <p className="text-xs text-red-600 text-center">{error}</p>}
            <button disabled={loading} onClick={verify} className="w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold active:scale-[0.98] transition disabled:opacity-60">
              {loading ? 'Verifying…' : 'Verify & continue'}
            </button>
            <div className="flex items-center justify-between text-xs">
              <button onClick={() => { setStep('email'); setCode(''); setError(null); }} className="text-ink-500 font-medium">Change email</button>
              <button disabled={cooldown > 0 || loading} onClick={sendCode} className="text-brand-600 font-semibold disabled:text-ink-300">
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
              </button>
            </div>
          </>
        )}
      </div>

      <div className="mt-auto pt-10 text-center text-[11px] text-ink-300">By continuing you agree to Shega Gebeya's terms.</div>
    </div>
  );
}
SHEGA_EOF

cat > src/pages/Home.tsx <<'SHEGA_EOF'
import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import Header from '@/components/Header';
import Skeleton from '@/components/Skeleton';
import ProductCard from '@/components/ProductCard';
import { supabase } from '@/lib/supabase';
import type { Category, Product } from '@/lib/types';

export default function Home() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [featured, setFeatured] = useState<Product[]>([]);
  const [all, setAll] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const nav = useNavigate();

  const load = useCallback(async () => {
    setLoading(true);
    const [cats, feat, prods] = await Promise.all([
      supabase.from('categories').select('*').eq('is_active', true).order('position'),
      supabase.from('products').select('*').eq('is_active', true).eq('is_featured', true).order('created_at', { ascending: false }).limit(8),
      supabase.from('products').select('*').eq('is_active', true).order('created_at', { ascending: false }).limit(30)
    ]);
    setCategories(cats.data ?? []);
    setFeatured(feat.data ?? []);
    setAll(prods.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = activeCat ? all.filter((p) => p.category_id === activeCat) : all;

  return (
    <>
      <Header />
      <div className="px-4 pt-2 pb-24">
        <button onClick={() => nav('/search')} className="w-full h-11 flex items-center gap-2 px-4 rounded-2xl bg-ink-900/5 text-ink-500 text-sm">
          <Search size={16} /><span>Search products…</span>
        </button>

        <div className="mt-4 -mx-4 px-4 overflow-x-auto no-scrollbar">
          <div className="flex gap-2">
            <button onClick={() => setActiveCat(null)} className={`shrink-0 px-4 h-9 rounded-full text-xs font-semibold ${!activeCat ? 'bg-ink-900 text-white' : 'bg-ink-900/5 text-ink-700'}`}>All</button>
            {loading && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="w-20 h-9 rounded-full shrink-0" />)}
            {categories.map((c) => (
              <button key={c.id} onClick={() => setActiveCat(c.id)} className={`shrink-0 px-4 h-9 rounded-full text-xs font-semibold ${activeCat === c.id ? 'bg-ink-900 text-white' : 'bg-ink-900/5 text-ink-700'}`}>{c.name}</button>
            ))}
          </div>
        </div>

        {featured.length > 0 && (
          <section className="mt-6">
            <h2 className="text-[15px] font-bold">Featured</h2>
            <div className="mt-3 -mx-4 px-4 overflow-x-auto no-scrollbar">
              <div className="flex gap-3">
                {featured.map((p) => <div key={p.id} className="shrink-0 w-40"><ProductCard product={p} /></div>)}
              </div>
            </div>
          </section>
        )}

        <section className="mt-6">
          <h2 className="text-[15px] font-bold">{activeCat ? categories.find((c) => c.id === activeCat)?.name : 'All products'}</h2>
          {loading ? (
            <div className="grid grid-cols-2 gap-3 mt-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i}>
                  <Skeleton className="aspect-square w-full" />
                  <Skeleton className="h-4 mt-2 w-3/4" />
                  <Skeleton className="h-4 mt-1 w-1/2" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="mt-8 py-10 text-center">
              <p className="font-semibold">No products yet</p>
              <p className="text-xs text-ink-500 mt-1">New drops land soon.</p>
              <button onClick={load} className="mt-4 px-4 py-2 rounded-xl bg-ink-900 text-white text-xs font-semibold">Refresh</button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 mt-3">
              {filtered.map((p) => <ProductCard key={p.id} product={p} />)}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
SHEGA_EOF

cat > src/pages/ProductDetails.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Heart, Minus, Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import { birr, discountPct } from '@/lib/utils';
import { useCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import Skeleton from '@/components/Skeleton';

export default function ProductDetails() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { add } = useCart();
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(1);
  const [fav, setFav] = useState(false);
  const [imgIdx, setImgIdx] = useState(0);

  useEffect(() => {
    (async () => {
      if (!id) return;
      setLoading(true);
      const { data } = await supabase.from('products').select('*').eq('id', id).maybeSingle();
      setProduct(data);
      if (data && user) {
        const { data: f } = await supabase.from('favorites').select('id').eq('user_id', user.id).eq('product_id', data.id).maybeSingle();
        setFav(!!f);
      }
      setLoading(false);
    })();
  }, [id, user]);

  const toggleFav = async () => {
    if (!user || !product) return;
    if (fav) { await supabase.from('favorites').delete().eq('user_id', user.id).eq('product_id', product.id); setFav(false); }
    else { await supabase.from('favorites').insert({ user_id: user.id, product_id: product.id }); setFav(true); }
  };

  const buyNow = async () => { if (!product) return; await add(product.id, qty); nav('/cart'); };

  if (loading) return (
    <div className="pb-32">
      <div className="h-72 bg-ink-900/5" />
      <div className="p-4 space-y-3">
        <Skeleton className="h-6 w-3/4" /><Skeleton className="h-5 w-1/3" /><Skeleton className="h-20 w-full" />
      </div>
    </div>
  );
  if (!product) return (
    <div className="p-8 text-center">
      <p className="font-semibold">Product not found</p>
      <button onClick={() => nav('/')} className="mt-4 px-4 py-2 rounded-xl bg-ink-900 text-white text-sm">Back home</button>
    </div>
  );

  const off = discountPct(Number(product.price), product.compare_at_price ? Number(product.compare_at_price) : null);
  const gallery = product.images?.length ? product.images : product.thumbnail ? [product.thumbnail] : [];

  return (
    <div className="pb-32">
      <div className="relative aspect-square bg-ink-900/5">
        {gallery[imgIdx] ? <img src={gallery[imgIdx]} alt={product.name} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-ink-300">No image</div>}
        <button onClick={() => nav(-1)} className="absolute top-4 left-4 w-10 h-10 rounded-full bg-white/95 flex items-center justify-center shadow"><ArrowLeft size={18} /></button>
        <button onClick={toggleFav} className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/95 flex items-center justify-center shadow">
          <Heart size={18} className={fav ? 'fill-red-500 text-red-500' : ''} />
        </button>
        {gallery.length > 1 && (
          <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-1.5">
            {gallery.map((_, i) => <button key={i} onClick={() => setImgIdx(i)} className={`w-1.5 h-1.5 rounded-full ${i === imgIdx ? 'bg-white' : 'bg-white/50'}`} />)}
          </div>
        )}
      </div>

      <div className="p-4">
        <h1 className="text-lg font-bold leading-snug">{product.name}</h1>
        {product.brand && <p className="text-xs text-ink-500 mt-0.5">by {product.brand}</p>}
        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-2xl font-bold text-brand-700">{birr(product.price)}</span>
          {product.compare_at_price && Number(product.compare_at_price) > Number(product.price) && (
            <>
              <span className="text-sm text-ink-300 line-through">{birr(product.compare_at_price)}</span>
              <span className="text-xs font-bold text-brand-600 bg-brand-50 px-2 py-0.5 rounded-full">-{off}%</span>
            </>
          )}
        </div>
        <div className="mt-2 text-xs text-ink-500">
          {product.stock > 0 ? <span className="text-brand-700 font-semibold">In stock ({product.stock})</span> : <span className="text-red-600 font-semibold">Out of stock</span>}
        </div>
        <div className="mt-5"><h3 className="text-sm font-bold">Description</h3><p className="mt-1 text-sm text-ink-700 whitespace-pre-wrap leading-relaxed">{product.description}</p></div>
        {product.sku && <p className="mt-5 text-xs text-ink-500">SKU: {product.sku}</p>}
        <div className="mt-5 flex items-center gap-3">
          <span className="text-sm font-semibold">Quantity</span>
          <div className="flex items-center gap-2 bg-ink-900/5 rounded-xl p-1">
            <button onClick={() => setQty((q) => Math.max(1, q - 1))} className="w-8 h-8 rounded-lg bg-white flex items-center justify-center"><Minus size={14} /></button>
            <span className="w-8 text-center font-bold">{qty}</span>
            <button onClick={() => setQty((q) => Math.min(product.stock, q + 1))} className="w-8 h-8 rounded-lg bg-white flex items-center justify-center"><Plus size={14} /></button>
          </div>
        </div>
      </div>

      <div className="fixed bottom-16 left-0 right-0 bg-white border-t border-ink-900/5 p-3 safe-bottom z-30">
        <div className="max-w-md mx-auto flex gap-2">
          <button disabled={product.stock <= 0} onClick={() => add(product.id, qty)} className="flex-1 h-12 rounded-2xl bg-ink-900/5 text-ink-900 font-semibold active:scale-[0.98] transition disabled:opacity-40">Add to cart</button>
          <button disabled={product.stock <= 0} onClick={buyNow} className="flex-1 h-12 rounded-2xl bg-brand-600 text-white font-semibold active:scale-[0.98] transition disabled:opacity-40">Buy now</button>
        </div>
      </div>
    </div>
  );
}
SHEGA_EOF

cat > src/pages/Cart.tsx <<'SHEGA_EOF'
import { useNavigate } from 'react-router-dom';
import { Trash2, Minus, Plus, ShoppingBag } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { birr } from '@/lib/utils';
import Header from '@/components/Header';

export default function Cart() {
  const { items, subtotal, setQty, remove, loading } = useCart();
  const nav = useNavigate();

  return (
    <>
      <Header />
      <div className="px-4 pb-32">
        <h1 className="text-xl font-bold pt-2">Your cart</h1>
        {loading ? <p className="mt-6 text-sm text-ink-500">Loading…</p> : items.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto"><ShoppingBag size={26} className="text-ink-500" /></div>
            <p className="mt-4 font-semibold">Your cart is empty</p>
            <p className="text-xs text-ink-500 mt-1">Start browsing the marketplace.</p>
            <button onClick={() => nav('/')} className="mt-4 px-4 py-2 rounded-xl bg-ink-900 text-white text-xs font-semibold">Browse products</button>
          </div>
        ) : (
          <>
            <div className="mt-4 space-y-3">
              {items.map((line) => (
                <div key={line.id} className="flex gap-3 bg-white rounded-2xl p-2 shadow-card">
                  <div className="w-20 h-20 rounded-xl bg-ink-900/5 overflow-hidden shrink-0">
                    {line.product?.thumbnail && <img src={line.product.thumbnail} alt="" className="w-full h-full object-cover" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold line-clamp-2">{line.product?.name}</p>
                    <p className="text-brand-700 font-bold mt-1">{birr(line.product?.price ?? 0)}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex items-center gap-1.5 bg-ink-900/5 rounded-lg p-0.5">
                        <button onClick={() => setQty(line.id, line.quantity - 1)} className="w-6 h-6 rounded-md bg-white flex items-center justify-center"><Minus size={12} /></button>
                        <span className="w-6 text-center text-xs font-bold">{line.quantity}</span>
                        <button onClick={() => setQty(line.id, line.quantity + 1)} className="w-6 h-6 rounded-md bg-white flex items-center justify-center"><Plus size={12} /></button>
                      </div>
                      <button onClick={() => remove(line.id)} className="ml-auto text-red-600 p-1.5"><Trash2 size={14} /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-6 bg-ink-900/5 rounded-2xl p-4">
              <div className="flex justify-between text-sm"><span className="text-ink-500">Subtotal</span><span className="font-semibold">{birr(subtotal)}</span></div>
              <div className="flex justify-between text-sm mt-1"><span className="text-ink-500">Shipping</span><span className="font-semibold text-brand-700">Not applicable</span></div>
              <div className="border-t border-ink-900/10 mt-3 pt-3 flex justify-between"><span className="font-bold">Total</span><span className="font-bold">{birr(subtotal)}</span></div>
            </div>
          </>
        )}
      </div>
      {items.length > 0 && (
        <div className="fixed bottom-16 left-0 right-0 bg-white border-t border-ink-900/5 p-3 safe-bottom z-30">
          <button onClick={() => nav('/checkout')} className="max-w-md mx-auto w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold active:scale-[0.98] transition">
            Checkout · {birr(subtotal)}
          </button>
        </div>
      )}
    </>
  );
}
SHEGA_EOF

cat > src/pages/Checkout.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { birr } from '@/lib/utils';

type Phase = 'summary' | 'creating' | 'redirect' | 'awaiting' | 'failed';

export default function Checkout() {
  const { items, subtotal, clear } = useCart();
  const { user, refreshProfile } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const [phase, setPhase] = useState<Phase>('summary');
  const [orderId, setOrderId] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (items.length === 0 && phase === 'summary') nav('/cart', { replace: true });
  }, [items, phase, nav]);

  const createOrder = async () => {
    if (!user) return;
    setPhase('creating');
    setErrMsg(null);

    const { data: order, error: orderErr } = await supabase.from('orders')
      .insert({ user_id: user.id, subtotal, total: subtotal, status: 'pending' })
      .select('*').single();

    if (orderErr || !order) { setErrMsg(orderErr?.message || 'Could not create order'); setPhase('failed'); return; }

    const rows = items.map((l) => ({
      order_id: order.id, product_id: l.product_id,
      product_name: l.product?.name ?? 'Product',
      unit_price: Number(l.product?.price ?? 0),
      quantity: l.quantity
    }));

    const { error: itemsErr } = await supabase.from('order_items').insert(rows);
    if (itemsErr) { setErrMsg(itemsErr.message); setPhase('failed'); return; }
    setOrderId(order.id);

    const { data: session } = await supabase.auth.getSession();
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-telebirr-payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.session?.access_token}` },
      body: JSON.stringify({ order_id: order.id })
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) { setErrMsg(json?.message || json?.error || 'Payment could not be initiated'); setPhase('failed'); return; }
    setPhase('redirect');
    window.location.href = json.toPayUrl;
  };

  useEffect(() => {
    if (phase !== 'awaiting' && phase !== 'redirect') return;
    if (!orderId) return;
    const interval = setInterval(async () => {
      const { data } = await supabase.from('orders').select('status').eq('id', orderId).maybeSingle();
      if (data?.status === 'paid' || data?.status === 'completed') {
        clearInterval(interval);
        await clear();
        await refreshProfile();
        push('Payment confirmed. Products unlocked.', 'success');
        nav(`/orders/${orderId}`, { replace: true });
      }
    }, 3500);
    return () => clearInterval(interval);
  }, [phase, orderId, clear, refreshProfile, push, nav]);

  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 safe-top">
        <div className="px-4 py-3 flex items-center gap-3">
          <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-ink-900/5 flex items-center justify-center"><ArrowLeft size={16} /></button>
          <h1 className="font-bold">Checkout</h1>
        </div>
      </header>

      <div className="px-4 pb-32">
        <section className="mt-4">
          <h2 className="text-sm font-bold text-ink-700">Order summary</h2>
          <div className="mt-3 space-y-2">
            {items.map((l) => (
              <div key={l.id} className="flex items-center gap-3 bg-ink-900/5 rounded-2xl p-3">
                <div className="w-12 h-12 rounded-xl bg-white overflow-hidden shrink-0">
                  {l.product?.thumbnail && <img src={l.product.thumbnail} alt="" className="w-full h-full object-cover" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold line-clamp-1">{l.product?.name}</p>
                  <p className="text-xs text-ink-500">×{l.quantity}</p>
                </div>
                <p className="font-semibold text-sm">{birr(Number(l.product?.price ?? 0) * l.quantity)}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-6">
          <div className="bg-ink-900/5 rounded-2xl p-4">
            <div className="flex justify-between text-sm"><span className="text-ink-500">Subtotal</span><span className="font-semibold">{birr(subtotal)}</span></div>
            <div className="flex justify-between text-sm mt-1"><span className="text-ink-500">Shipping</span><span className="font-semibold text-brand-700">N/A · digital products</span></div>
            <div className="border-t border-ink-900/10 mt-3 pt-3 flex justify-between"><span className="font-bold">Pay with Telebirr</span><span className="font-bold">{birr(subtotal)}</span></div>
          </div>
        </section>

        <div className="mt-6 flex items-start gap-2 p-3 rounded-2xl bg-brand-50 text-brand-900 text-xs">
          <ShieldCheck size={16} className="shrink-0 mt-0.5 text-brand-700" />
          <p>Payment verified server-side via Telebirr callback. Products delivered only after confirmation.</p>
        </div>

        {errMsg && <div className="mt-4 p-3 rounded-2xl bg-red-50 text-red-700 text-xs">{errMsg}</div>}
      </div>

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-ink-900/5 p-3 safe-bottom z-30">
        <button
          disabled={phase === 'creating' || phase === 'redirect' || items.length === 0}
          onClick={createOrder}
          className="max-w-md mx-auto w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold active:scale-[0.98] transition disabled:opacity-60"
        >
          {phase === 'creating' ? 'Creating order…' : phase === 'redirect' ? 'Redirecting to Telebirr…' : `Pay with Telebirr · ${birr(subtotal)}`}
        </button>
      </div>
    </div>
  );
}
SHEGA_EOF

echo "→ core pages done"

# remaining pages (compact but complete)
cat > src/pages/MyProducts.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { Package, ExternalLink, Copy } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import Header from '@/components/Header';
import { useToast } from '@/context/ToastContext';

export default function MyProducts() {
  const { user } = useAuth();
  const { push } = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (!user) return;
      setLoading(true);
      const { data, error } = await supabase.from('my_products').select('*').order('created_at', { ascending: false });
      if (!error && data) setRows(data);
      setLoading(false);
    })();
  }, [user]);

  return (
    <>
      <Header />
      <div className="px-4 pb-24">
        <h1 className="text-xl font-bold pt-2">My products</h1>
        {loading ? <p className="mt-6 text-sm text-ink-500">Loading…</p> : rows.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto"><Package size={26} className="text-ink-500" /></div>
            <p className="mt-4 font-semibold">Nothing here yet</p>
            <p className="text-xs text-ink-500 mt-1">Purchases appear here after payment.</p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {rows.map((r) => (
              <div key={r.id} className="bg-white rounded-2xl p-4 shadow-card">
                <p className="text-sm font-semibold">{r.product_name}</p>
                <p className="text-[11px] text-ink-500 mt-0.5 uppercase tracking-wide">{(r.content_type || '').replace('_', ' ')}</p>
                {r.content && (
                  <div className="mt-3 flex items-center gap-2 bg-ink-900/5 rounded-xl p-3">
                    <code className="flex-1 text-xs font-mono break-all">{r.content}</code>
                    <button onClick={() => { navigator.clipboard.writeText(r.content); push('Copied', 'success'); }} className="p-2 rounded-lg bg-white"><Copy size={13} /></button>
                  </div>
                )}
                {r.storage_path && <SignedFile path={r.storage_path} label="Download" />}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function SignedFile({ path, label }: { path: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    supabase.storage.from('digital-files').createSignedUrl(path, 300).then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [path]);
  if (!url) return <p className="text-xs text-ink-500 mt-3">Preparing link…</p>;
  return <a href={url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700">{label} <ExternalLink size={12} /></a>;
}
SHEGA_EOF

cat > src/pages/Profile.tsx <<'SHEGA_EOF'
import { Link, useNavigate } from 'react-router-dom';
import { Package, Receipt, Heart, LogOut, ChevronRight, Shield } from 'lucide-react';
import Header from '@/components/Header';
import { useAuth } from '@/context/AuthContext';
import { birr, initials } from '@/lib/utils';

export default function Profile() {
  const { profile, signOut, isAdmin } = useAuth();
  const nav = useNavigate();
  const rows = [
    { to: '/my-products', label: 'My Products', icon: Package },
    { to: '/orders', label: 'Orders', icon: Receipt },
    { to: '/favorites', label: 'Favorites', icon: Heart }
  ];
  return (
    <>
      <Header />
      <div className="px-4 pb-24">
        <div className="mt-2 flex items-center gap-4">
          <div className="w-16 h-16 rounded-3xl bg-brand-600 text-white flex items-center justify-center text-xl font-bold overflow-hidden">
            {profile?.avatar_url ? <img src={profile.avatar_url} className="w-full h-full object-cover" alt="" /> : initials(profile?.full_name, profile?.email)}
          </div>
          <div className="min-w-0">
            <p className="font-bold text-lg truncate">{profile?.full_name || 'Shega user'}</p>
            <p className="text-xs text-ink-500 truncate">{profile?.email}</p>
            <p className="text-[11px] text-ink-300 mt-0.5">{profile?.phone || 'No phone added'}</p>
          </div>
        </div>

        <div className="mt-6 bg-brand-600 text-white rounded-3xl p-5">
          <p className="text-xs opacity-80">Wallet balance</p>
          <p className="text-3xl font-bold mt-1">{birr(profile?.balance ?? 0)}</p>
          <p className="text-[11px] opacity-70 mt-2">Only admins can adjust your balance.</p>
        </div>

        <div className="mt-6 bg-white rounded-3xl shadow-card divide-y divide-ink-900/5">
          {rows.map((r) => (
            <Link key={r.to} to={r.to} className="flex items-center gap-3 px-4 py-4">
              <r.icon size={18} className="text-ink-700" />
              <span className="flex-1 text-sm font-medium">{r.label}</span>
              <ChevronRight size={16} className="text-ink-300" />
            </Link>
          ))}
          {isAdmin && (
            <Link to="/admin" className="flex items-center gap-3 px-4 py-4">
              <Shield size={18} className="text-brand-700" />
              <span className="flex-1 text-sm font-medium text-brand-700">Admin dashboard</span>
              <ChevronRight size={16} className="text-ink-300" />
            </Link>
          )}
          <button onClick={async () => { await signOut(); nav('/login', { replace: true }); }} className="w-full flex items-center gap-3 px-4 py-4 text-red-600">
            <LogOut size={18} /><span className="flex-1 text-sm font-medium text-left">Log out</span>
          </button>
        </div>
      </div>
    </>
  );
}
SHEGA_EOF

cat > src/pages/Search.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { Search as SearchIcon, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import ProductCard from '@/components/ProductCard';
import { useNavigate } from 'react-router-dom';

export default function Search() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();

  useEffect(() => {
    if (!q.trim()) { setResults([]); return; }
    setLoading(true);
    const t = setTimeout(async () => {
      const term = q.trim().replace(/[%_]/g, '');
      const { data } = await supabase.from('products').select('*').eq('is_active', true)
        .or(`name.ilike.%${term}%,description.ilike.%${term}%,brand.ilike.%${term}%`).limit(40);
      setResults(data ?? []);
      setLoading(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="pb-24">
      <div className="sticky top-0 bg-white z-20 safe-top px-4 py-3 flex items-center gap-2">
        <div className="flex-1 flex items-center gap-2 h-11 px-4 rounded-2xl bg-ink-900/5">
          <SearchIcon size={16} className="text-ink-500" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" className="flex-1 bg-transparent outline-none text-sm" />
          {q && <button onClick={() => setQ('')}><X size={16} className="text-ink-500" /></button>}
        </div>
        <button onClick={() => nav(-1)} className="text-sm font-medium">Cancel</button>
      </div>
      <div className="px-4 mt-2">
        {loading && <p className="text-xs text-ink-500">Searching…</p>}
        {!loading && q && results.length === 0 && <p className="text-sm text-ink-500">No matches for "{q}"</p>}
        <div className="grid grid-cols-2 gap-3 mt-2">{results.map((p) => <ProductCard key={p.id} product={p} />)}</div>
      </div>
    </div>
  );
}
SHEGA_EOF

cat > src/pages/Categories.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Header from '@/components/Header';
import { supabase } from '@/lib/supabase';
import type { Category } from '@/lib/types';

export default function Categories() {
  const [cats, setCats] = useState<Category[]>([]);
  useEffect(() => { supabase.from('categories').select('*').eq('is_active', true).order('position').then(({ data }) => setCats(data ?? [])); }, []);
  return (
    <>
      <Header />
      <div className="px-4 pb-24">
        <h1 className="text-xl font-bold pt-2">Categories</h1>
        <div className="grid grid-cols-2 gap-3 mt-4">
          {cats.map((c) => (
            <Link key={c.id} to={`/search?cat=${c.id}`} className="bg-white rounded-2xl p-3 shadow-card flex flex-col items-center">
              <div className="w-16 h-16 rounded-2xl bg-ink-900/5 overflow-hidden">
                {c.image_url && <img src={c.image_url} alt="" className="w-full h-full object-cover" />}
              </div>
              <p className="mt-2 text-sm font-semibold">{c.name}</p>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
SHEGA_EOF

cat > src/pages/Favorites.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import Header from '@/components/Header';
import ProductCard from '@/components/ProductCard';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import type { Product } from '@/lib/types';

export default function Favorites() {
  const { user } = useAuth();
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!user) return;
    setLoading(true);
    const { data } = await supabase.from('favorites').select('product:products(*)').eq('user_id', user.id);
    setItems(((data ?? []) as any).map((r: any) => r.product).filter(Boolean));
    setLoading(false);
  };
  useEffect(() => { load(); }, [user]);

  return (
    <>
      <Header />
      <div className="px-4 pb-24">
        <h1 className="text-xl font-bold pt-2">Favorites</h1>
        {loading ? <p className="mt-6 text-sm text-ink-500">Loading…</p> : items.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto"><Heart size={24} className="text-ink-500" /></div>
            <p className="mt-4 font-semibold">No favorites yet</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 mt-4">{items.map((p) => <ProductCard key={p.id} product={p} onFavChange={load} />)}</div>
        )}
      </div>
    </>
  );
}
SHEGA_EOF

cat > src/pages/Orders.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Receipt } from 'lucide-react';
import Header from '@/components/Header';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { birr } from '@/lib/utils';
import type { Order } from '@/lib/types';

const badge: Record<string, string> = {
  pending: 'bg-ink-900/10 text-ink-700',
  payment_pending: 'bg-amber-100 text-amber-800',
  paid: 'bg-brand-100 text-brand-800',
  completed: 'bg-brand-600 text-white',
  cancelled: 'bg-red-100 text-red-700',
  refunded: 'bg-blue-100 text-blue-700',
  processing: 'bg-amber-100 text-amber-800'
};

export default function Orders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (!user) return;
      const { data } = await supabase.from('orders').select('*').eq('user_id', user.id).order('created_at', { ascending: false });
      setOrders(data ?? []); setLoading(false);
    })();
  }, [user]);

  return (
    <>
      <Header />
      <div className="px-4 pb-24">
        <h1 className="text-xl font-bold pt-2">Your orders</h1>
        {loading ? <p className="mt-6 text-sm text-ink-500">Loading…</p> : orders.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto"><Receipt size={24} className="text-ink-500" /></div>
            <p className="mt-4 font-semibold">No orders yet</p>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {orders.map((o) => (
              <Link key={o.id} to={`/orders/${o.id}`} className="block bg-white rounded-2xl p-4 shadow-card">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-ink-500">#{o.id.slice(0, 8)}</p>
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${badge[o.status]}`}>{o.status.replace('_', ' ')}</span>
                </div>
                <p className="mt-2 font-semibold">{birr(o.total)}</p>
                <p className="text-[11px] text-ink-500 mt-1">{new Date(o.created_at).toLocaleString()}</p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
SHEGA_EOF

cat > src/pages/OrderDetails.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';

export default function OrderDetails() {
  const { id } = useParams();
  const nav = useNavigate();
  const [order, setOrder] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      if (!id) return;
      const [{ data: o }, { data: it }] = await Promise.all([
        supabase.from('orders').select('*').eq('id', id).maybeSingle(),
        supabase.from('order_items').select('*').eq('order_id', id)
      ]);
      setOrder(o); setItems(it ?? []);
    })();
  }, [id]);

  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 bg-white/95 backdrop-blur safe-top z-20 px-4 py-3 flex items-center gap-3">
        <button onClick={() => nav(-1)} className="w-9 h-9 rounded-full bg-ink-900/5 flex items-center justify-center"><ArrowLeft size={16} /></button>
        <h1 className="font-bold">Order details</h1>
      </header>
      <div className="px-4 pb-24">
        {!order ? <p className="mt-6 text-sm text-ink-500">Loading…</p> : (
          <>
            <div className="mt-4 bg-ink-900/5 rounded-2xl p-4">
              <p className="text-xs text-ink-500">Order</p>
              <p className="font-bold">#{order.id.slice(0, 8)}</p>
              <p className="text-xs text-ink-500 mt-2">Status</p>
              <p className="font-semibold">{order.status.replace('_', ' ')}</p>
              {order.payment_reference && (<><p className="text-xs text-ink-500 mt-2">Payment reference</p><p className="font-mono text-xs break-all">{order.payment_reference}</p></>)}
            </div>
            <div className="mt-4 space-y-2">
              {items.map((it) => (
                <div key={it.id} className="flex items-center justify-between bg-white rounded-2xl p-3 shadow-card">
                  <div><p className="text-sm font-semibold">{it.product_name}</p><p className="text-[11px] text-ink-500">×{it.quantity}</p></div>
                  <p className="font-semibold text-sm">{birr(Number(it.unit_price) * it.quantity)}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 bg-brand-50 text-brand-900 rounded-2xl p-4 flex justify-between"><span className="font-bold">Total</span><span className="font-bold">{birr(order.total)}</span></div>
          </>
        )}
      </div>
    </div>
  );
}
SHEGA_EOF

echo "→ user pages done"

# ---------------- admin pages ----------------
cat > src/pages/admin/AdminLayout.tsx <<'SHEGA_EOF'
import { NavLink, Outlet, Navigate, Link } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { LayoutDashboard, Package, Tag, Users, Receipt, ArrowLeft } from 'lucide-react';

const items = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/products', label: 'Products', icon: Package },
  { to: '/admin/categories', label: 'Categories', icon: Tag },
  { to: '/admin/orders', label: 'Orders', icon: Receipt },
  { to: '/admin/users', label: 'Users', icon: Users }
];

export default function AdminLayout() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <Navigate to="/" replace />;
  return (
    <div className="min-h-screen bg-ink-900/5">
      <header className="bg-white border-b border-ink-900/5 safe-top">
        <div className="px-4 py-3 flex items-center gap-3">
          <Link to="/" className="w-9 h-9 rounded-full bg-ink-900/5 flex items-center justify-center"><ArrowLeft size={16} /></Link>
          <h1 className="font-bold">Admin</h1>
        </div>
        <nav className="px-4 pb-2 -mx-4 overflow-x-auto no-scrollbar">
          <div className="flex gap-2 px-4">
            {items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) =>
                `shrink-0 px-3 h-9 rounded-full text-xs font-semibold flex items-center gap-1.5 ${isActive ? 'bg-ink-900 text-white' : 'bg-ink-900/5 text-ink-700'}`
              }>
                <i.icon size={14} /> {i.label}
              </NavLink>
            ))}
          </div>
        </nav>
      </header>
      <main className="p-4 pb-24"><Outlet /></main>
    </div>
  );
}
SHEGA_EOF

cat > src/pages/admin/AdminDashboard.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';

export default function AdminDashboard() {
  const [stats, setStats] = useState({ users: 0, products: 0, categories: 0, orders: 0, revenue: 0, pending: 0, completed: 0, lowStock: 0 });

  useEffect(() => {
    (async () => {
      const [u, p, c, o, paidOrders, pend, comp, low] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('products').select('id', { count: 'exact', head: true }),
        supabase.from('categories').select('id', { count: 'exact', head: true }),
        supabase.from('orders').select('id', { count: 'exact', head: true }),
        supabase.from('orders').select('total').in('status', ['paid', 'completed', 'processing']),
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'payment_pending'),
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
        supabase.from('products').select('id', { count: 'exact', head: true }).lt('stock', 5)
      ]);
      const revenue = (paidOrders.data ?? []).reduce((s, r: any) => s + Number(r.total ?? 0), 0);
      setStats({ users: u.count ?? 0, products: p.count ?? 0, categories: c.count ?? 0, orders: o.count ?? 0, revenue, pending: pend.count ?? 0, completed: comp.count ?? 0, lowStock: low.count ?? 0 });
    })();
  }, []);

  const cards = [
    { label: 'Users', value: stats.users },
    { label: 'Products', value: stats.products },
    { label: 'Categories', value: stats.categories },
    { label: 'Orders', value: stats.orders },
    { label: 'Revenue', value: birr(stats.revenue) },
    { label: 'Pending payments', value: stats.pending },
    { label: 'Completed', value: stats.completed },
    { label: 'Low stock', value: stats.lowStock }
  ];

  return <div className="grid grid-cols-2 gap-3">{cards.map((c) => (
    <div key={c.label} className="bg-white rounded-2xl p-4 shadow-card">
      <p className="text-xs text-ink-500">{c.label}</p>
      <p className="text-xl font-bold mt-1">{c.value}</p>
    </div>
  ))}</div>;
}
SHEGA_EOF

cat > src/pages/admin/AdminProducts.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import type { Product } from '@/lib/types';
import { useToast } from '@/context/ToastContext';

export default function AdminProducts() {
  const [items, setItems] = useState<Product[]>([]);
  const { push } = useToast();
  const load = async () => { const { data } = await supabase.from('products').select('*').order('created_at', { ascending: false }); setItems(data ?? []); };
  useEffect(() => { load(); }, []);

  const toggleActive = async (p: Product) => { await supabase.from('products').update({ is_active: !p.is_active }).eq('id', p.id); load(); };
  const del = async (p: Product) => { if (!confirm(`Delete ${p.name}?`)) return; await supabase.from('products').delete().eq('id', p.id); push('Deleted', 'success'); load(); };

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="font-bold">Products</h2>
        <Link to="/admin/products/new" className="h-9 px-3 rounded-full bg-brand-600 text-white text-xs font-semibold flex items-center gap-1"><Plus size={14} /> New</Link>
      </div>
      <div className="mt-4 space-y-2">
        {items.map((p) => (
          <div key={p.id} className="bg-white rounded-2xl p-3 shadow-card flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-ink-900/5 overflow-hidden shrink-0">
              {p.thumbnail && <img src={p.thumbnail} className="w-full h-full object-cover" alt="" />}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate">{p.name}</p>
              <p className="text-xs text-ink-500">{birr(p.price)} · stock {p.stock}</p>
              <span className={`inline-block text-[10px] mt-0.5 px-1.5 py-0.5 rounded-full ${p.is_active ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-700'}`}>{p.is_active ? 'active' : 'disabled'}</span>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => toggleActive(p)} className="p-2 rounded-lg bg-ink-900/5 text-xs">{p.is_active ? 'off' : 'on'}</button>
              <Link to={`/admin/products/${p.id}`} className="p-2 rounded-lg bg-ink-900/5"><Pencil size={13} /></Link>
              <button onClick={() => del(p)} className="p-2 rounded-lg bg-red-50 text-red-600"><Trash2 size={13} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
SHEGA_EOF

cat > src/pages/admin/AdminProductEdit.tsx <<'SHEGA_EOF'
import { useEffect, useState, ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import type { Category, DigitalProduct } from '@/lib/types';

export default function AdminProductEdit() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const nav = useNavigate();
  const { push } = useToast();
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    name: '', description: '', price: 0, compare_at_price: '' as number | '',
    category_id: '', stock: 0, brand: '', sku: '', thumbnail: '',
    is_active: true, is_featured: false
  });
  const [digital, setDigital] = useState<DigitalProduct[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from('categories').select('*').order('position').then(({ data }) => setCategories(data ?? []));
    if (!isNew && id) {
      supabase.from('products').select('*').eq('id', id).maybeSingle().then(({ data }) => {
        if (data) setForm({
          name: data.name, description: data.description, price: Number(data.price),
          compare_at_price: data.compare_at_price ?? '', category_id: data.category_id ?? '',
          stock: data.stock, brand: data.brand ?? '', sku: data.sku ?? '',
          thumbnail: data.thumbnail ?? '', is_active: data.is_active, is_featured: data.is_featured
        });
      });
      supabase.from('digital_products').select('*').eq('product_id', id).then(({ data }) => setDigital(data ?? []));
    }
  }, [id, isNew]);

  const upload = async (file: File) => {
    const path = `products/${crypto.randomUUID()}-${file.name}`;
    const { error } = await supabase.storage.from('product-images').upload(path, file, { upsert: false });
    if (error) { push(error.message, 'error'); return null; }
    return supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl;
  };

  const save = async () => {
    setSaving(true);
    const payload = {
      name: form.name, description: form.description, price: Number(form.price),
      compare_at_price: form.compare_at_price === '' ? null : Number(form.compare_at_price),
      category_id: form.category_id || null, stock: Number(form.stock),
      brand: form.brand || null, sku: form.sku || null, thumbnail: form.thumbnail || null,
      images: form.thumbnail ? [form.thumbnail] : [],
      is_active: form.is_active, is_featured: form.is_featured
    };
    let pid = id;
    if (isNew) {
      const { data, error } = await supabase.from('products').insert(payload).select('*').single();
      if (error) { push(error.message, 'error'); setSaving(false); return; }
      pid = data.id;
    } else {
      const { error } = await supabase.from('products').update(payload).eq('id', id);
      if (error) { push(error.message, 'error'); setSaving(false); return; }
    }
    push('Saved', 'success'); setSaving(false);
    if (isNew && pid) nav(`/admin/products/${pid}`, { replace: true });
  };

  const addDigital = async (type: DigitalProduct['content_type']) => {
    if (!id || isNew) { push('Save the product first', 'error'); return; }
    await supabase.from('digital_products').insert({ product_id: id, content_type: type, content: '' });
    const { data } = await supabase.from('digital_products').select('*').eq('product_id', id);
    setDigital(data ?? []);
  };

  const updateDigitalContent = async (dpId: string, content: string) => { await supabase.from('digital_products').update({ content }).eq('id', dpId); };

  const uploadDigitalFile = async (dpId: string, file: File) => {
    const path = `${id}/${crypto.randomUUID()}-${file.name}`;
    const { error } = await supabase.storage.from('digital-files').upload(path, file);
    if (error) { push(error.message, 'error'); return; }
    await supabase.from('digital_products').update({ storage_path: path }).eq('id', dpId);
    push('File uploaded', 'success');
  };

  return (
    <div className="space-y-3">
      <h2 className="font-bold">{isNew ? 'New product' : 'Edit product'}</h2>
      <div className="bg-white rounded-2xl p-4 shadow-card space-y-3">
        <Field label="Name"><input className="inp" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Description"><textarea rows={4} className="inp" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Price (ETB)"><input type="number" className="inp" value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} /></Field>
          <Field label="Compare at"><input type="number" className="inp" value={form.compare_at_price} onChange={(e) => setForm({ ...form, compare_at_price: e.target.value === '' ? '' : Number(e.target.value) })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Stock"><input type="number" className="inp" value={form.stock} onChange={(e) => setForm({ ...form, stock: Number(e.target.value) })} /></Field>
          <Field label="Category">
            <select className="inp" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
              <option value="">—</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Brand"><input className="inp" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></Field>
          <Field label="SKU"><input className="inp" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
        </div>
        <Field label="Thumbnail">
          <input type="file" accept="image/*" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            const url = await upload(f); if (url) setForm({ ...form, thumbnail: url });
          }} />
          {form.thumbnail && <img src={form.thumbnail} className="mt-2 w-24 h-24 rounded-xl object-cover" alt="" />}
        </Field>
        <div className="flex items-center gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_featured} onChange={(e) => setForm({ ...form, is_featured: e.target.checked })} /> Featured</label>
        </div>
      </div>

      {!isNew && (
        <div className="bg-white rounded-2xl p-4 shadow-card">
          <p className="font-bold text-sm">Digital content</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(['license_key','activation_code','text','link','credentials','file'] as const).map((t) => (
              <button key={t} onClick={() => addDigital(t)} className="px-2 py-1 rounded-full bg-ink-900/5 text-[11px] font-medium">+ {t.replace('_', ' ')}</button>
            ))}
          </div>
          <div className="mt-3 space-y-2">
            {digital.map((d) => (
              <div key={d.id} className="bg-ink-900/5 rounded-xl p-3">
                <p className="text-[11px] font-bold uppercase">{d.content_type.replace('_', ' ')}</p>
                {d.content_type === 'file' ? (
                  <>
                    <input type="file" className="mt-2 text-xs" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadDigitalFile(d.id, f); }} />
                    {d.storage_path && <p className="text-[11px] text-ink-500 mt-1">📎 {d.storage_path.split('/').pop()}</p>}
                  </>
                ) : (
                  <textarea defaultValue={d.content ?? ''} placeholder="Payload…" rows={2} className="mt-2 w-full p-2 rounded-lg bg-white text-xs font-mono" onBlur={(e) => updateDigitalContent(d.id, e.target.value)} />
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <button disabled={saving} onClick={save} className="w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold disabled:opacity-60">{saving ? 'Saving…' : 'Save product'}</button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (<label className="block"><span className="text-xs font-semibold text-ink-700">{label}</span><div className="mt-1">{children}</div></label>);
}
SHEGA_EOF

cat > src/pages/admin/AdminCategories.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Category } from '@/lib/types';
import { useToast } from '@/context/ToastContext';

export default function AdminCategories() {
  const [rows, setRows] = useState<Category[]>([]);
  const [name, setName] = useState('');
  const { push } = useToast();
  const load = () => supabase.from('categories').select('*').order('position').then(({ data }) => setRows(data ?? []));
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!name.trim()) return;
    const slug = name.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    const { error } = await supabase.from('categories').insert({ name, slug, position: rows.length });
    if (error) return push(error.message, 'error');
    setName(''); load();
  };
  const toggle = async (c: Category) => { await supabase.from('categories').update({ is_active: !c.is_active }).eq('id', c.id); load(); };
  const up = async (c: Category) => { await supabase.from('categories').update({ position: c.position - 1 }).eq('id', c.id); load(); };
  const down = async (c: Category) => { await supabase.from('categories').update({ position: c.position + 1 }).eq('id', c.id); load(); };
  const del = async (c: Category) => { if (confirm(`Delete ${c.name}?`)) { await supabase.from('categories').delete().eq('id', c.id); load(); } };

  return (
    <div>
      <h2 className="font-bold">Categories</h2>
      <div className="mt-3 flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category name" className="flex-1 h-10 px-3 rounded-xl border border-ink-900/10 text-sm" />
        <button onClick={add} className="h-10 px-4 rounded-xl bg-brand-600 text-white text-sm font-semibold">Add</button>
      </div>
      <div className="mt-4 space-y-2">
        {rows.map((c) => (
          <div key={c.id} className="bg-white rounded-2xl p-3 shadow-card flex items-center gap-2">
            <div className="flex-1">
              <p className="font-semibold text-sm">{c.name}</p>
              <p className="text-[11px] text-ink-500">{c.slug} · pos {c.position}</p>
            </div>
            <button onClick={() => up(c)} className="p-1.5 rounded-lg bg-ink-900/5 text-xs">↑</button>
            <button onClick={() => down(c)} className="p-1.5 rounded-lg bg-ink-900/5 text-xs">↓</button>
            <button onClick={() => toggle(c)} className="p-1.5 rounded-lg bg-ink-900/5 text-xs">{c.is_active ? 'off' : 'on'}</button>
            <button onClick={() => del(c)} className="p-1.5 rounded-lg bg-red-50 text-red-600 text-xs">×</button>
          </div>
        ))}
      </div>
    </div>
  );
}
SHEGA_EOF

cat > src/pages/admin/AdminUsers.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';
import { birr } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';

export default function AdminUsers() {
  const [rows, setRows] = useState<Profile[]>([]);
  const [q, setQ] = useState('');
  const { push } = useToast();
  const load = async () => { const { data } = await supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(200); setRows(data ?? []); };
  useEffect(() => { load(); }, []);

  const adjust = async (p: Profile, delta: number) => {
    const reason = prompt(`Adjust ${p.email} by ${delta > 0 ? '+' : ''}${delta} ETB — reason?`);
    if (!reason) return;
    const { error } = await supabase.rpc('admin_adjust_balance', { p_user: p.id, p_amount: delta, p_reason: reason });
    if (error) return push(error.message, 'error');
    push('Balance adjusted', 'success'); load();
  };
  const toggleDisabled = async (p: Profile) => { await supabase.from('profiles').update({ is_disabled: !p.is_disabled }).eq('id', p.id); load(); };
  const changeRole = async (p: Profile) => {
    const newRole = p.role === 'admin' ? 'user' : 'admin';
    if (!confirm(`Change ${p.email} to ${newRole}?`)) return;
    await supabase.from('profiles').update({ role: newRole }).eq('id', p.id); load();
  };

  const filtered = rows.filter((r) => !q || r.email.toLowerCase().includes(q.toLowerCase()) || (r.full_name ?? '').toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <h2 className="font-bold">Users</h2>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email or name" className="mt-3 w-full h-10 px-3 rounded-xl border border-ink-900/10 text-sm" />
      <div className="mt-4 space-y-2">
        {filtered.map((p) => (
          <div key={p.id} className="bg-white rounded-2xl p-3 shadow-card">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <p className="font-semibold text-sm truncate">{p.full_name || p.email}</p>
                <p className="text-[11px] text-ink-500 truncate">{p.email}</p>
                <p className="text-[11px] mt-0.5">
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${p.role === 'admin' ? 'bg-brand-600 text-white' : 'bg-ink-900/10'}`}>{p.role}</span>
                  {p.is_disabled && <span className="ml-2 px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">disabled</span>}
                </p>
              </div>
              <p className="font-bold text-sm">{birr(p.balance)}</p>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button onClick={() => adjust(p, 50)} className="px-2 py-1 rounded-lg bg-brand-600 text-white text-[11px] font-semibold">+50</button>
              <button onClick={() => adjust(p, 100)} className="px-2 py-1 rounded-lg bg-brand-600 text-white text-[11px] font-semibold">+100</button>
              <button onClick={() => adjust(p, -50)} className="px-2 py-1 rounded-lg bg-red-100 text-red-700 text-[11px] font-semibold">-50</button>
              <button onClick={() => toggleDisabled(p)} className="px-2 py-1 rounded-lg bg-ink-900/5 text-[11px] font-semibold">{p.is_disabled ? 'Enable' : 'Disable'}</button>
              <button onClick={() => changeRole(p)} className="px-2 py-1 rounded-lg bg-ink-900/5 text-[11px] font-semibold">Role → {p.role === 'admin' ? 'user' : 'admin'}</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
SHEGA_EOF

cat > src/pages/admin/AdminOrders.tsx <<'SHEGA_EOF'
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { birr } from '@/lib/utils';
import type { Order } from '@/lib/types';
import { useToast } from '@/context/ToastContext';

const STATUSES = ['pending','payment_pending','paid','processing','completed','cancelled','refunded'] as const;

export default function AdminOrders() {
  const [rows, setRows] = useState<Order[]>([]);
  const [filter, setFilter] = useState('');
  const { push } = useToast();
  const load = async () => { const { data } = await supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(200); setRows(data ?? []); };
  useEffect(() => { load(); }, []);

  const setStatus = async (o: Order, status: string) => {
    const { error } = await supabase.from('orders').update({ status }).eq('id', o.id);
    if (error) return push(error.message, 'error');
    push('Status updated', 'success'); load();
  };

  const filtered = rows.filter((r) => !filter || r.status === filter);

  return (
    <div>
      <h2 className="font-bold">Orders</h2>
      <div className="mt-3 -mx-1 overflow-x-auto no-scrollbar">
        <div className="flex gap-1.5 px-1">
          <button onClick={() => setFilter('')} className={`px-3 h-8 rounded-full text-xs font-semibold ${!filter ? 'bg-ink-900 text-white' : 'bg-ink-900/5'}`}>All</button>
          {STATUSES.map((s) => (
            <button key={s} onClick={() => setFilter(s)} className={`shrink-0 px-3 h-8 rounded-full text-xs font-semibold ${filter === s ? 'bg-ink-900 text-white' : 'bg-ink-900/5'}`}>{s.replace('_', ' ')}</button>
          ))}
        </div>
      </div>
      <div className="mt-4 space-y-2">
        {filtered.map((o) => (
          <div key={o.id} className="bg-white rounded-2xl p-3 shadow-card">
            <div className="flex items-center justify-between">
              <p className="font-mono text-[11px]">#{o.id.slice(0, 8)}</p>
              <p className="font-bold text-sm">{birr(o.total)}</p>
            </div>
            <p className="text-[11px] text-ink-500 mt-0.5">{new Date(o.created_at).toLocaleString()}</p>
            {o.payment_reference && <p className="text-[11px] text-ink-500 mt-0.5 truncate">ref: {o.payment_reference}</p>}
            <select value={o.status} onChange={(e) => setStatus(o, e.target.value)} className="mt-2 w-full h-9 px-2 rounded-lg border border-ink-900/10 text-xs">
              {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}
SHEGA_EOF

echo "→ admin pages done"

# ---------------- supabase ----------------
cat > supabase/schema.sql <<'SHEGA_EOF'
-- Shega Gebeya — complete schema (paste into Supabase SQL Editor)

create extension if not exists "pgcrypto";
create extension if not exists pg_trgm;

do $$ begin create type user_role as enum ('user', 'admin'); exception when duplicate_object then null; end $$;
do $$ begin create type order_status as enum ('pending','payment_pending','paid','processing','completed','cancelled','refunded'); exception when duplicate_object then null; end $$;
do $$ begin create type wallet_tx_type as enum ('credit','debit','refund','purchase'); exception when duplicate_object then null; end $$;
do $$ begin create type digital_content_type as enum ('file','license_key','activation_code','text','link','credentials'); exception when duplicate_object then null; end $$;

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text, phone text, avatar_url text,
  balance numeric(12,2) not null default 0 check (balance >= 0),
  role user_role not null default 'user',
  is_disabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_profiles_role on profiles(role);
create index if not exists idx_profiles_email on profiles(email);

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  name text not null, slug text not null unique, image_url text,
  position int not null default 0, is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_categories_position on categories(position);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  name text not null, description text not null default '',
  price numeric(12,2) not null check (price >= 0),
  compare_at_price numeric(12,2) check (compare_at_price is null or compare_at_price >= 0),
  category_id uuid references categories(id) on delete set null,
  stock int not null default 0 check (stock >= 0),
  images text[] not null default '{}', thumbnail text, brand text, sku text unique,
  is_active boolean not null default true, is_featured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_products_category on products(category_id);
create index if not exists idx_products_active on products(is_active);
create index if not exists idx_products_featured on products(is_featured);
create index if not exists idx_products_name_trgm on products using gin (name gin_trgm_ops);
create index if not exists idx_products_desc_trgm on products using gin (description gin_trgm_ops);

create table if not exists product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  url text not null, position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_product_images_product on product_images(product_id);

create table if not exists digital_products (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  content_type digital_content_type not null,
  content text, storage_path text,
  created_at timestamptz not null default now()
);
create index if not exists idx_digital_products_product on digital_products(product_id);

create table if not exists digital_product_items (
  id uuid primary key default gen_random_uuid(),
  digital_product_id uuid not null references digital_products(id) on delete cascade,
  payload text not null,
  assigned_user_id uuid references profiles(id) on delete set null,
  assigned_order_id uuid,
  assigned_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_dpi_dp on digital_product_items(digital_product_id);
create index if not exists idx_dpi_assigned on digital_product_items(assigned_user_id);
create unique index if not exists uq_dpi_payload_per_dp on digital_product_items(digital_product_id, payload);

create table if not exists favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(user_id, product_id)
);
create index if not exists idx_favorites_user on favorites(user_id);

create table if not exists cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  quantity int not null default 1 check (quantity > 0),
  created_at timestamptz not null default now(),
  unique(user_id, product_id)
);
create index if not exists idx_cart_user on cart_items(user_id);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  status order_status not null default 'pending',
  subtotal numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  payment_reference text, paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_orders_user on orders(user_id);
create index if not exists idx_orders_status on orders(status);
create index if not exists idx_orders_ref on orders(payment_reference);

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid not null references products(id) on delete restrict,
  product_name text not null, unit_price numeric(12,2) not null,
  quantity int not null check (quantity > 0),
  created_at timestamptz not null default now()
);
create index if not exists idx_order_items_order on order_items(order_id);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  provider text not null default 'telebirr',
  reference text not null unique,
  provider_txn_id text,
  amount numeric(12,2) not null,
  status text not null default 'created',
  raw_request jsonb, raw_response jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_payments_order on payments(order_id);

create table if not exists wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  amount numeric(12,2) not null,
  type wallet_tx_type not null,
  reason text, order_id uuid references orders(id) on delete set null,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_wallet_user on wallet_transactions(user_id);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  title text not null, body text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_user on notifications(user_id);

create table if not exists admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references profiles(id) on delete set null,
  action text not null, target_type text, target_id text,
  metadata jsonb, created_at timestamptz not null default now()
);

-- helpers
create or replace function set_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end;
$$ language plpgsql;

drop trigger if exists trg_profiles_updated on profiles;
create trigger trg_profiles_updated before update on profiles for each row execute function set_updated_at();
drop trigger if exists trg_categories_updated on categories;
create trigger trg_categories_updated before update on categories for each row execute function set_updated_at();
drop trigger if exists trg_products_updated on products;
create trigger trg_products_updated before update on products for each row execute function set_updated_at();
drop trigger if exists trg_orders_updated on orders;
create trigger trg_orders_updated before update on orders for each row execute function set_updated_at();
drop trigger if exists trg_payments_updated on payments;
create trigger trg_payments_updated before update on payments for each row execute function set_updated_at();

create or replace function handle_new_user() returns trigger as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', null), 'user')
  on conflict (id) do nothing;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

create or replace function is_admin(uid uuid) returns boolean as $$
  select exists(select 1 from profiles where id = uid and role = 'admin' and is_disabled = false);
$$ language sql stable security definer;

-- RLS
alter table profiles enable row level security;
alter table categories enable row level security;
alter table products enable row level security;
alter table product_images enable row level security;
alter table digital_products enable row level security;
alter table digital_product_items enable row level security;
alter table favorites enable row level security;
alter table cart_items enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table payments enable row level security;
alter table wallet_transactions enable row level security;
alter table notifications enable row level security;
alter table admin_audit_logs enable row level security;

drop policy if exists profiles_self_read on profiles;
create policy profiles_self_read on profiles for select using (auth.uid() = id or is_admin(auth.uid()));
drop policy if exists profiles_self_insert on profiles;
create policy profiles_self_insert on profiles for insert with check (auth.uid() = id);
drop policy if exists profiles_self_update on profiles;
create policy profiles_self_update on profiles for update using (auth.uid() = id or is_admin(auth.uid()));
drop policy if exists profiles_admin_all on profiles;
create policy profiles_admin_all on profiles for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists categories_read on categories;
create policy categories_read on categories for select using (is_active = true or is_admin(auth.uid()));
drop policy if exists categories_admin on categories;
create policy categories_admin on categories for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists products_read on products;
create policy products_read on products for select using (is_active = true or is_admin(auth.uid()));
drop policy if exists products_admin on products;
create policy products_admin on products for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists product_images_read on product_images;
create policy product_images_read on product_images for select using (true);
drop policy if exists product_images_admin on product_images;
create policy product_images_admin on product_images for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists dp_admin on digital_products;
create policy dp_admin on digital_products for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists dpi_admin on digital_product_items;
create policy dpi_admin on digital_product_items for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists fav_self on favorites;
create policy fav_self on favorites for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists cart_self on cart_items;
create policy cart_self on cart_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists orders_self_read on orders;
create policy orders_self_read on orders for select using (auth.uid() = user_id or is_admin(auth.uid()));
drop policy if exists orders_self_insert on orders;
create policy orders_self_insert on orders for insert with check (auth.uid() = user_id);
drop policy if exists orders_admin_write on orders;
create policy orders_admin_write on orders for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists oi_read on order_items;
create policy oi_read on order_items for select using (
  exists(select 1 from orders o where o.id = order_items.order_id and (o.user_id = auth.uid() or is_admin(auth.uid())))
);
drop policy if exists oi_self_insert on order_items;
create policy oi_self_insert on order_items for insert with check (
  exists(select 1 from orders o where o.id = order_items.order_id and o.user_id = auth.uid())
);
drop policy if exists oi_admin on order_items;
create policy oi_admin on order_items for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists payments_admin on payments;
create policy payments_admin on payments for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));
drop policy if exists payments_self_read on payments;
create policy payments_self_read on payments for select using (auth.uid() = user_id);

drop policy if exists wallet_self_read on wallet_transactions;
create policy wallet_self_read on wallet_transactions for select using (auth.uid() = user_id or is_admin(auth.uid()));
drop policy if exists wallet_admin_write on wallet_transactions;
create policy wallet_admin_write on wallet_transactions for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists notif_self on notifications;
create policy notif_self on notifications for select using (auth.uid() = user_id);
drop policy if exists notif_self_update on notifications;
create policy notif_self_update on notifications for update using (auth.uid() = user_id);
drop policy if exists notif_admin on notifications;
create policy notif_admin on notifications for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists audit_admin on admin_audit_logs;
create policy audit_admin on admin_audit_logs for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

-- admin RPC
create or replace function admin_adjust_balance(p_user uuid, p_amount numeric, p_reason text) returns void as $$
declare v_actor uuid := auth.uid();
begin
  if not is_admin(v_actor) then raise exception 'not admin'; end if;
  update profiles set balance = balance + p_amount where id = p_user;
  insert into wallet_transactions (user_id, amount, type, reason, created_by)
  values (p_user, p_amount, case when p_amount >= 0 then 'credit' else 'debit' end, p_reason, v_actor);
  insert into admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  values (v_actor, 'balance_adjust', 'user', p_user::text, jsonb_build_object('amount', p_amount, 'reason', p_reason));
end;
$$ language plpgsql security definer;

-- deliver_order (called by webhook)
create or replace function deliver_order(p_order uuid) returns void as $$
declare r record; v_item record; v_needed int;
begin
  perform 1 from orders where id = p_order for update;
  for v_item in select * from order_items where order_id = p_order loop
    v_needed := v_item.quantity;
    for r in
      select dpi.id from digital_product_items dpi
        join digital_products dp on dp.id = dpi.digital_product_id
       where dp.product_id = v_item.product_id
         and dpi.assigned_user_id is null
       order by dpi.created_at
       limit v_needed
       for update skip locked
    loop
      update digital_product_items
         set assigned_user_id = (select user_id from orders where id = p_order),
             assigned_order_id = p_order,
             assigned_at = now()
       where id = r.id;
      v_needed := v_needed - 1;
      exit when v_needed <= 0;
    end loop;
    update products set stock = greatest(stock - v_item.quantity, 0) where id = v_item.product_id;
  end loop;
  update orders set status = 'completed' where id = p_order;
  insert into notifications (user_id, title, body)
  select user_id, 'Purchase complete', 'Your digital products are ready in My Products.'
    from orders where id = p_order;
end;
$$ language plpgsql security definer;

-- my_products view (respects RLS via security_invoker)
create or replace view my_products as
select dpi.id, dpi.assigned_order_id as order_id, dp.product_id, p.name as product_name,
       dp.id as digital_product_id, dp.content_type, dp.content, dp.storage_path,
       dpi.payload, dpi.assigned_at as created_at
from digital_product_items dpi
join digital_products dp on dp.id = dpi.digital_product_id
join products p on p.id = dp.product_id
where dpi.assigned_user_id = auth.uid();

alter view my_products set (security_invoker = true);

-- storage buckets
insert into storage.buckets (id, name, public) values
  ('product-images', 'product-images', true),
  ('category-images', 'category-images', true),
  ('avatars', 'avatars', true),
  ('digital-files', 'digital-files', false)
on conflict (id) do nothing;

drop policy if exists storage_product_images_read on storage.objects;
create policy storage_product_images_read on storage.objects for select using (bucket_id = 'product-images');
drop policy if exists storage_product_images_admin on storage.objects;
create policy storage_product_images_admin on storage.objects for all
  using (bucket_id = 'product-images' and is_admin(auth.uid()))
  with check (bucket_id = 'product-images' and is_admin(auth.uid()));

drop policy if exists storage_category_images_read on storage.objects;
create policy storage_category_images_read on storage.objects for select using (bucket_id = 'category-images');
drop policy if exists storage_category_images_admin on storage.objects;
create policy storage_category_images_admin on storage.objects for all
  using (bucket_id = 'category-images' and is_admin(auth.uid()))
  with check (bucket_id = 'category-images' and is_admin(auth.uid()));

drop policy if exists storage_avatars_read on storage.objects;
create policy storage_avatars_read on storage.objects for select using (bucket_id = 'avatars');
drop policy if exists storage_avatars_user on storage.objects;
create policy storage_avatars_user on storage.objects for all
  using (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]);

drop policy if exists storage_digital_admin on storage.objects;
create policy storage_digital_admin on storage.objects for all
  using (bucket_id = 'digital-files' and is_admin(auth.uid()))
  with check (bucket_id = 'digital-files' and is_admin(auth.uid()));

-- bootstrap first admin (only flips if profile already exists)
do $$ begin
  if exists (select 1 from profiles where email = 'robelteshome047@gmail.com') then
    update profiles set role = 'admin' where email = 'robelteshome047@gmail.com';
  end if;
end $$;
SHEGA_EOF

# edge functions
cat > supabase/functions/create-telebirr-payment/index.ts <<'SHEGA_EOF'
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const auth = req.headers.get('Authorization') ?? '';
    const supaUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data: userData, error: userErr } = await supaUser.auth.getUser();
    if (userErr || !userData.user) return json({ error: 'unauthenticated' }, 401);
    const uid = userData.user.id;

    const { order_id } = await req.json().catch(() => ({}));
    if (!order_id) return json({ error: 'missing order_id' }, 400);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: order } = await admin.from('orders').select('*, items:order_items(*)').eq('id', order_id).maybeSingle();
    if (!order) return json({ error: 'order not found' }, 404);
    if (order.user_id !== uid) return json({ error: 'forbidden' }, 403);
    if (order.status === 'paid' || order.status === 'completed') return json({ error: 'already paid' }, 409);

    const env = Deno.env.get('TELEBIRR_ENVIRONMENT') ?? '';
    const appId = Deno.env.get('TELEBIRR_FABRIC_APP_ID') ?? '';
    const appSecret = Deno.env.get('TELEBIRR_APP_SECRET') ?? '';
    const merchantAppId = Deno.env.get('TELEBIRR_MERCHANT_APP_ID') ?? '';
    const merchantCode = Deno.env.get('TELEBIRR_MERCHANT_CODE') ?? '';
    const privateKeyPem = Deno.env.get('TELEBIRR_PRIVATE_KEY') ?? '';
    const notifyUrl = Deno.env.get('TELEBIRR_NOTIFY_URL') ?? '';
    const redirectUrl = Deno.env.get('TELEBIRR_REDIRECT_URL') ?? '';

    if (!env || !appId || !appSecret || !merchantAppId || !merchantCode || !privateKeyPem) {
      return json({
        error: 'telebirr_not_configured',
        message: 'Telebirr is not configured on the server yet. Contact the site admin.'
      }, 503);
    }

    const baseUrl = env === 'production' ? 'https://api.telebirr.et' : 'https://api.telebirr.et/sandbox';
    const merchantOrderId = `SG-${order.id.replace(/-/g, '').slice(0, 16)}-${Date.now()}`;
    const totalAmount = Number(order.total).toFixed(2);
    const nonce = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    const timestamp = Date.now().toString();

    const payload = {
      appId: merchantAppId, merchantCode, nonce, timestamp, totalAmount,
      subject: `Shega Gebeya order ${order.id.slice(0, 8)}`,
      outTradeNo: merchantOrderId, returnUrl: redirectUrl, notifyUrl, timeoutExpress: '30'
    };

    const signSource = [
      `appId=${payload.appId}`, `merchantCode=${payload.merchantCode}`,
      `nonce=${payload.nonce}`, `timestamp=${payload.timestamp}`,
      `totalAmount=${payload.totalAmount}`, `outTradeNo=${payload.outTradeNo}`
    ].join('&');

    const sign = await rsaSha256Sign(privateKeyPem, signSource);
    const telebirrReq = { ...payload, sign, signType: 'SHA256withRSA' };

    await admin.from('payments').insert({
      order_id: order.id, user_id: uid, provider: 'telebirr',
      reference: merchantOrderId, amount: order.total, status: 'created', raw_request: telebirrReq
    });
    await admin.from('orders').update({ status: 'payment_pending', payment_reference: merchantOrderId }).eq('id', order.id);

    const res = await fetch(`${baseUrl}/payment/v1/merchant/preOrder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-APP-Id': appId, 'X-APP-Secret': appSecret },
      body: JSON.stringify(telebirrReq)
    });
    const data = await res.json().catch(() => ({}));
    await admin.from('payments').update({ raw_response: data }).eq('reference', merchantOrderId);

    if (!res.ok || (data.code && data.code !== '0' && data.code !== 200)) {
      return json({ error: 'telebirr_error', message: data.msg || data.message || 'Telebirr rejected the request', raw: data }, 502);
    }

    const toPayUrl = data?.data?.toPayUrl || data?.data?.payUrl || data?.toPayUrl || data?.payUrl;
    if (!toPayUrl) return json({ error: 'telebirr_no_payurl', raw: data }, 502);

    return json({ ok: true, reference: merchantOrderId, toPayUrl });
  } catch (err) {
    return json({ error: 'server_error', message: String(err) }, 500);
  }
});

function json(b: unknown, s = 200) { return new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } }); }

async function rsaSha256Sign(pem: string, data: string): Promise<string> {
  const key = await importPkcs8(pem);
  const sig = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

async function importPkcs8(pem: string): Promise<CryptoKey> {
  const clean = pem.replace(/-----BEGIN [^-]+-----/g, '').replace(/-----END [^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der.buffer, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}
SHEGA_EOF

cat > supabase/functions/telebirr-webhook/index.ts <<'SHEGA_EOF'
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

serve(async (req) => {
  try {
    if (req.method !== 'POST') return new Response('method', { status: 405 });
    const raw = await req.text();
    let payload: any = {};
    try { payload = JSON.parse(raw); } catch {}

    const reference = payload.outTradeNo || payload.merchantOrderId || payload.out_trade_no || payload.reference;
    const status = (payload.tradeStatus || payload.status || payload.result || '').toString().toUpperCase();
    const txnId = payload.tradeNo || payload.transactionId || payload.txnId || null;

    if (!reference) return new Response(JSON.stringify({ error: 'no reference' }), { status: 400 });

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: existing } = await admin.from('payments').select('id,status,order_id').eq('reference', reference).maybeSingle();
    if (!existing) return new Response(JSON.stringify({ error: 'unknown reference' }), { status: 404 });
    if (existing.status === 'paid') return new Response('ok');

    const isPaid = ['SUCCESS', 'SUCCESSFUL', 'PAID', 'COMPLETED', '0', '00', '200'].includes(status);

    await admin.from('payments').update({ status: isPaid ? 'paid' : 'failed', provider_txn_id: txnId, raw_response: payload }).eq('id', existing.id);
    if (!isPaid) return new Response('ok');

    await admin.from('orders').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('id', existing.order_id);
    await admin.rpc('deliver_order', { p_order: existing.order_id });
    return new Response('ok');
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500 });
  }
});
SHEGA_EOF

cat > supabase/functions/verify-payment/index.ts <<'SHEGA_EOF'
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const auth = req.headers.get('Authorization') ?? '';
  const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: userData } = await supa.auth.getUser();
  if (!userData.user) return json({ error: 'unauthenticated' }, 401);

  const { order_id } = await req.json().catch(() => ({}));
  if (!order_id) return json({ error: 'missing order_id' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: order } = await admin.from('orders').select('id,user_id,status,payment_reference').eq('id', order_id).maybeSingle();
  if (!order) return json({ error: 'not found' }, 404);
  if (order.user_id !== userData.user.id) return json({ error: 'forbidden' }, 403);
  if (!order.payment_reference) return json({ status: order.status, verified: false, message: 'No payment initiated.' });

  const { data: payment } = await admin.from('payments').select('id,status,provider_txn_id,raw_response').eq('reference', order.payment_reference).maybeSingle();
  if (!payment) return json({ status: order.status, verified: false });
  if (payment.status === 'paid') return json({ status: 'paid', verified: true });
  return json({ status: order.status, verified: false, message: 'Awaiting Telebirr confirmation.' });
});

function json(b: unknown, s = 200) { return new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } }); }
SHEGA_EOF

echo "→ supabase done"
echo ""
echo "✓ Shega Gebeya scaffolded."

# try npm install if node is present
if command -v npm >/dev/null 2>&1; then
  echo "→ Installing dependencies (this takes a minute)…"
  npm install
  echo ""
  echo "✓ Done."
  echo ""
  echo "Next steps:"
  echo "  1. cp .env.example .env.local && fill VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY"
  echo "  2. Paste supabase/schema.sql into Supabase SQL Editor and run it"
  echo "  3. In Supabase → Authentication → Providers → Email: enable OTP"
  echo "  4. npm run dev"
  echo ""
  echo "First-login admin bootstrap: after robelteshome047@gmail.com logs in once, run:"
  echo "  update profiles set role='admin' where email='robelteshome047@gmail.com';"
else
  echo "! npm not found. Install Node.js 18+ then run: npm install"
fi
