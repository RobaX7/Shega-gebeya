import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Package, Receipt, Heart, LogOut, ChevronRight, Shield, Wallet as WalletIcon, Eye, EyeOff, Store } from 'lucide-react';
import Header from '@/components/Header';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { birr, initials } from '@/lib/utils';

const HIDE_KEY = 'shega_balance_hidden';

export default function Profile() {
  const { profile, signOut, isAdmin, isSeller, user } = useAuth();
  const [stats, setStats] = useState<{ orders: number | null; favs: number | null }>({ orders: null, favs: null });
  const nav = useNavigate();
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    try { setHidden(localStorage.getItem(HIDE_KEY) === '1'); } catch {}
  }, []);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [o, f] = await Promise.all([
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('favorites').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
      ]);
      setStats({ orders: o.count ?? 0, favs: f.count ?? 0 });
    })();
  }, [user]);

  const memberSince = profile?.created_at
    ? new Date(profile.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : '—';
  const detailRows = [
    { label: 'Name', value: profile?.full_name || 'Not set' },
    { label: 'Email', value: profile?.email || '—' },
    { label: 'Phone', value: profile?.phone || 'Not added' },
    { label: 'Member since', value: memberSince }
  ];

  const toggleHidden = () => {
    const next = !hidden;
    setHidden(next);
    try {
      localStorage.setItem(HIDE_KEY, next ? '1' : '0');
      window.dispatchEvent(new Event('balance-visibility-change'));
    } catch {}
  };

  const rows = [
    { to: '/wallet', label: 'Wallet', icon: WalletIcon, color: 'text-green-600 lg:bg-green-50' },
    { to: '/my-products', label: 'My Products', icon: Package, color: 'text-blue-600 lg:bg-blue-50' },
    { to: '/orders', label: 'Orders', icon: Receipt, color: 'text-purple-600 lg:bg-purple-50' },
    { to: '/favorites', label: 'Favorites', icon: Heart, color: 'text-red-500 lg:bg-red-50' }
  ];

  return (
    <>
      <Header />
      <div className="px-4 pt-4 pb-28 lg:max-w-5xl lg:mx-auto min-[1000px]:grid min-[1000px]:grid-cols-[340px_1fr] lg:gap-6 lg:items-start">
        <div className="lg:sticky lg:top-28">
        {/* Avatar Row */}
        <div className="flex items-center gap-4 mb-6 lg:bg-white lg:rounded-3xl lg:border lg:border-ink-900/[0.06] lg:p-5">
          <div className="w-20 h-20 rounded-full bg-brand-500 lg:bg-ink-900 text-white flex items-center justify-center text-2xl font-bold overflow-hidden shadow-apple">
            {profile?.avatar_url ? <img src={profile.avatar_url} className="w-full h-full object-cover" alt="" /> : initials(profile?.full_name, profile?.email)}
          </div>
          <div className="min-w-0">
            <p className="font-bold text-xl tracking-tight truncate">{profile?.full_name || 'Shega user'}</p>
            <p className="text-[13px] text-ink-400 truncate">{profile?.email}</p>
          </div>
        </div>

        {/* Apple Wallet Style Card */}
        <div className="bg-ink-900 text-white rounded-3xl p-6 shadow-apple-lg relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-50">
            <WalletIcon size={40} />
          </div>
          <div className="flex items-center justify-between relative z-10">
            <p className="text-[11px] font-semibold text-ink-300 uppercase tracking-widest">Wallet Balance</p>
            <button onClick={toggleHidden} className="text-ink-300 active:scale-90 transition">
              {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <p className="text-4xl font-bold tracking-tighter mt-2 relative z-10">
            {hidden ? '••••••' : birr(profile?.balance ?? 0)}
          </p>
          <button onClick={() => nav('/wallet')} className="mt-5 h-10 px-5 rounded-full bg-white/10 backdrop-blur text-[13px] font-semibold active:bg-white/20 transition relative z-10">
            Manage Wallet
          </button>
          <div className="hidden lg:grid grid-cols-2 gap-4 mt-5 pt-5 border-t border-white/10 relative z-10">
            <div>
              <p className="text-[11px] text-ink-300 uppercase tracking-wider">Spendable</p>
              <p className="text-[15px] font-bold mt-1 tabular-nums">{hidden ? '••••' : birr(profile?.balance ?? 0)}</p>
            </div>
            <div>
              <p className="text-[11px] text-ink-300 uppercase tracking-wider">Withdrawable</p>
              <p className="text-[15px] font-bold mt-1 tabular-nums">{hidden ? '••••' : birr(Number(profile?.withdrawable_balance ?? 0))}</p>
            </div>
          </div>
        </div>
        </div>

        <div>
          {/* Desktop: quick stats */}
          <div className="hidden lg:grid grid-cols-3 gap-4">
            {[
              { label: 'Orders', value: stats.orders, to: '/orders', tint: 'bg-blue-50 border-blue-100 text-blue-700' },
              { label: 'Favorites', value: stats.favs, to: '/favorites', tint: 'bg-rose-50 border-rose-100 text-rose-700' },
              { label: 'Balance', value: null, to: '/wallet', tint: 'bg-green-50 border-green-100 text-green-700' }
            ].map((t) => (
              <Link key={t.label} to={t.to} className={`rounded-2xl border p-5 hover:shadow-apple-lg transition ${t.tint}`}>
                <p className="text-[12px] font-semibold opacity-80">{t.label}</p>
                <p className="text-[26px] font-bold tracking-tight mt-1 tabular-nums">
                  {t.value === null ? (t.label === 'Balance' ? (hidden ? '••••' : birr(profile?.balance ?? 0)) : '…') : t.value}
                </p>
              </Link>
            ))}
          </div>

          {/* Desktop: account details */}
          <div className="hidden lg:block mt-4 bg-white rounded-3xl border border-ink-900/[0.06] p-6">
            <h2 className="text-[16px] font-bold flex items-center gap-2"><span className="w-1 h-4 rounded-full bg-purple-500" /> Account details</h2>
            <dl className="mt-4 divide-y divide-ink-100">
              {detailRows.map((d) => (
                <div key={d.label} className="flex items-center justify-between py-3">
                  <dt className="text-[13px] text-ink-400">{d.label}</dt>
                  <dd className="text-[14px] font-medium text-ink-900 truncate ml-4">{d.value}</dd>
                </div>
              ))}
            </dl>
          </div>

        {/* Apple Settings List */}
        <div className="mt-6 lg:mt-4 bg-white rounded-3xl shadow-apple overflow-hidden lg:border lg:border-ink-900/[0.06]">
          {rows.map((r, i) => (
            <Link key={r.to} to={r.to} className={`flex items-center gap-4 px-5 py-4 active:bg-ink-50 transition ${i !== rows.length - 1 ? 'border-b border-ink-100' : ''}`}>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center bg-ink-50 ${r.color}`}>
                <r.icon size={16} />
              </div>
              <span className="flex-1 text-[15px] font-medium tracking-tight text-ink-900">{r.label}</span>
              <ChevronRight size={16} className="text-ink-300" />
            </Link>
          ))}
        </div>

        {/* Admin & Logout */}
        <div className="mt-6 bg-white rounded-3xl shadow-apple overflow-hidden">
          {!isSeller && (
            <Link to="/seller/apply" className="flex items-center gap-4 px-5 py-4 border-b border-ink-100 active:bg-ink-50 transition">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-ink-50 text-amber-600">
                <Store size={16} />
              </div>
              <span className="flex-1 text-[15px] font-medium tracking-tight text-ink-900">Become a Seller</span>
              <ChevronRight size={16} className="text-ink-300" />
            </Link>
          )}
          {isAdmin && (
            <Link to="/admin" className="flex items-center gap-4 px-5 py-4 border-b border-ink-100 active:bg-ink-50 transition">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-ink-50 text-brand-600">
                <Shield size={16} />
              </div>
              <span className="flex-1 text-[15px] font-medium tracking-tight text-ink-900">Admin Dashboard</span>
              <ChevronRight size={16} className="text-ink-300" />
            </Link>
          )}
          <button onClick={async () => { await signOut(); nav('/login', { replace: true }); }} className="w-full flex items-center gap-4 px-5 py-4 active:bg-red-50 transition text-red-500">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-red-50">
              <LogOut size={16} />
            </div>
            <span className="flex-1 text-[15px] font-medium tracking-tight text-left">Log Out</span>
          </button>
        </div>
        </div>
      </div>
    </>
  );
}
