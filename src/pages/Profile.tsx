import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Package, Receipt, Heart, LogOut, Info, ChevronRight, Shield, Wallet as WalletIcon, Eye, EyeOff, Settings, Store } from 'lucide-react';
import Header from '@/components/Header';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { birr, initials } from '@/lib/utils';

const HIDE_KEY = 'shega_balance_hidden';

export default function Profile() {
  const { profile, signOut, isAdmin, user } = useAuth();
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
    { to: '/favorites', label: 'Favorites', icon: Heart, color: 'text-red-500 lg:bg-red-50' },
    { to: '/become-seller', label: 'Become a Seller', icon: Store, color: 'text-brand-600 lg:bg-brand-50' },
    { to: '/about', label: 'About Shega', icon: Info, color: 'text-gray-600 lg:bg-gray-100' }
  ];

  return (
    <>
      <Header />
      <div className="px-4 pt-4 pb-28 lg:max-w-5xl lg:mx-auto min-[1000px]:grid min-[1000px]:grid-cols-[340px_1fr] lg:gap-6 lg:items-start">
        <div className="lg:sticky lg:top-28">
          
          {/* Avatar Row */}
          <div className="flex items-center gap-4 mb-6 lg:bg-white lg:rounded-3xl lg:border lg:border-ink-900/[0.06] lg:p-5">
            <div className="w-16 h-16 rounded-full bg-brand-500 lg:bg-ink-900 text-white flex items-center justify-center text-xl font-bold overflow-hidden shadow-apple">
              {profile?.avatar_url ? <img src={profile.avatar_url} className="w-full h-full object-cover" alt="" /> : initials(profile?.full_name, profile?.email)}
            </div>
            <div className="min-w-0">
              <p className="font-bold text-lg tracking-tight truncate">{profile?.full_name || 'Shega user'}</p>
              <p className="text-[13px] text-ink-400 truncate">{profile?.email}</p>
            </div>
          </div>

          {/* 🟢 EXACT WALLET CARD MATCH FROM PICTURE 2 */}
          <div className="relative overflow-hidden rounded-[28px] p-6 shadow-apple-lg bg-gradient-to-br from-[#064e3b] via-[#0b5e35] to-[#1a8f4f]">
            
            {/* Exact Soft Waves from Picture 2 */}
            <svg className="absolute bottom-0 right-0 w-full h-[120px] pointer-events-none" viewBox="0 0 400 120" preserveAspectRatio="none">
              <path d="M 0 120 C 120 50, 250 140, 400 30 L 400 120 Z" fill="#0f743a" opacity="0.4" />
              <path d="M 0 120 C 150 80, 300 150, 400 80 L 400 120 Z" fill="#0b4a26" opacity="0.5" />
            </svg>

            {/* Content */}
            <div className="relative z-10">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-white">
                  <WalletIcon size={20} strokeWidth={2.5} />
                  <p className="text-[15px] font-semibold tracking-wide">Wallet Balance</p>
                </div>
                <button onClick={toggleHidden} className="text-white/80 active:scale-90 transition">
                  {hidden ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>

              <p className="text-[34px] font-extrabold tracking-tight mt-1 text-white">
                {hidden ? '••••••' : `ETB ${(profile?.balance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </p>

              <button onClick={() => nav('/wallet')} className="mt-6 h-[42px] px-5 rounded-full border border-white/60 text-[14px] font-semibold text-white hover:bg-white/10 transition flex items-center gap-2">
                <Settings size={16} /> Manage Wallet <ChevronRight size={16} />
              </button>
            </div>

            {/* Exact Graphic (Wallet + Orange Cash + Yellow Lines) */}
            <svg viewBox="0 0 160 160" className="absolute right-[-10px] bottom-[-5px] w-[150px] h-[150px] pointer-events-none drop-shadow-md">
              {/* Yellow Speed Lines */}
              <line x1="80" y1="50" x2="95" y2="30" stroke="#F59E0B" strokeWidth="5" strokeLinecap="round"/>
              <line x1="110" y1="55" x2="130" y2="45" stroke="#F59E0B" strokeWidth="5" strokeLinecap="round"/>
              <line x1="70" y1="75" x2="85" y2="60" stroke="#F59E0B" strokeWidth="5" strokeLinecap="round"/>

              {/* Orange Cash Sticking Out */}
              <path d="M 40 85 L 105 65 L 115 85 L 50 105 Z" fill="#F59E0B" />

              {/* White Wallet Base */}
              <rect x="30" y="80" width="100" height="60" rx="12" fill="white" />

              {/* Dark Green Clasp with White Dot */}
              <rect x="105" y="95" width="30" height="30" rx="10" fill="#064e3b" />
              <circle cx="120" cy="110" r="4" fill="white" />
            </svg>
            
            {/* Desktop Only Stats (Hidden on Mobile) */}
            <div className="hidden lg:grid grid-cols-2 gap-4 mt-6 pt-5 border-t border-white/20 relative z-10">
              <div>
                <p className="text-[11px] text-white/70 uppercase tracking-wider">Spendable</p>
                <p className="text-[15px] font-bold mt-1 tabular-nums text-white">{hidden ? '••••' : birr(profile?.balance ?? 0)}</p>
              </div>
              <div>
                <p className="text-[11px] text-white/70 uppercase tracking-wider">Withdrawable</p>
                <p className="text-[15px] font-bold mt-1 tabular-nums text-white">{hidden ? '••••' : birr(Number(profile?.withdrawable_balance ?? 0))}</p>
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
