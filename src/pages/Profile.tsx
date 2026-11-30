import { useEffect, useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Package, Receipt, Heart, LogOut, Info, ChevronRight, Shield, Wallet as WalletIcon,
  Eye, EyeOff, Store, Camera, AtSign, Loader2, Sun, Moon, Smartphone, MessageSquare
} from 'lucide-react';
import Header from '@/components/Header';
import Segmented from '@/components/ui/Segmented';
import Sheet from '@/components/ui/Sheet';
import Avatar from '@/components/ui/Avatar';
import { Screen, PageTitle } from '@/components/ui/Screen';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { birr, cn } from '@/lib/utils';

const HIDE_KEY = 'shega_balance_hidden';

export default function Profile() {
  const { profile, signOut, isAdmin, user, refreshProfile } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const { choice, setTheme } = useTheme();

  const [stats, setStats] = useState<{ orders: number | null; favs: number | null; reviews: number | null }>({
    orders: null, favs: null, reviews: null
  });
  const [hidden, setHidden] = useState(false);

  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showUsernameModal, setShowUsernameModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [savingUsername, setSavingUsername] = useState(false);

  useEffect(() => {
    try { setHidden(localStorage.getItem(HIDE_KEY) === '1'); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [o, f, r] = await Promise.all([
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('favorites').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
      ]);
      setStats({ orders: o.count ?? 0, favs: f.count ?? 0, reviews: r.count ?? 0 });
    })();
  }, [user]);

  useEffect(() => {
    if (profile?.avatar_url && !profile.avatar_url.startsWith('http')) {
      supabase.functions.invoke('r2-download', { body: { fileKey: profile.avatar_url } })
        .then(({ data }) => { if (data?.downloadUrl) setAvatarUrl(data.downloadUrl); });
    } else if (profile?.avatar_url) {
      setAvatarUrl(profile.avatar_url);
    } else {
      setAvatarUrl(null);
    }
  }, [profile?.avatar_url]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) return push('Image is too large. Max size is 1MB.', 'error');
    setUploadingAvatar(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${user?.id}/avatar-${Date.now()}.${fileExt}`;
      const { data: r2Data, error: r2Error } = await supabase.functions.invoke('r2-upload', {
        body: { fileName, contentType: file.type }
      });
      if (r2Error || !r2Data?.uploadUrl) throw new Error('Failed to get upload URL');
      const uploadRes = await fetch(r2Data.uploadUrl, {
        method: 'PUT', body: file, headers: { 'Content-Type': file.type }
      });
      if (!uploadRes.ok) throw new Error('Failed to upload to R2');
      const { error: dbError } = await supabase.from('profiles').update({ avatar_url: r2Data.fileKey }).eq('id', user?.id);
      if (dbError) throw dbError;
      push('Profile picture updated!', 'success');
      await refreshProfile();
    } catch (err: any) {
      push(err.message || 'Upload failed', 'error');
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveUsername = async () => {
    if (!newUsername.trim() || newUsername.length < 3) return push('Username must be at least 3 characters', 'error');
    if (/\s/.test(newUsername)) return push('Username cannot contain spaces', 'error');
    setSavingUsername(true);
    const { error } = await supabase.from('profiles').update({ username: newUsername.trim().toLowerCase() }).eq('id', user?.id);
    setSavingUsername(false);
    if (error) {
      if (error.code === '23505') return push('This username is already taken', 'error');
      return push(error.message, 'error');
    }
    push('Username saved!', 'success');
    await refreshProfile();
    setShowUsernameModal(false);
  };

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
    } catch { /* ignore */ }
  };

  // Orders → My products → Favourites → Sell, straight after the stats.
  const rows = [
    { to: '/orders', label: 'Orders', icon: Receipt },
    { to: '/my-products', label: 'My products', icon: Package },
    { to: '/favorites', label: 'Favourites', icon: Heart },
    { to: '/become-seller', label: 'Become a seller', icon: Store }
  ];

  return (
    <Screen>
      <Header />
      <div className="page-glow" aria-hidden />
      <PageTitle eyebrow="Account" title="Your space" muted={profile?.username ? `@${profile.username}` : 'Profile & settings'} className="relative lg:pt-6" />

      <div className="relative px-4 pt-4 lg:mx-auto lg:grid lg:max-w-4xl lg:grid-cols-[1fr_1.1fr] lg:gap-5">
        <div>
          {/* Identity */}
          <div className="card flex items-center gap-3.5 p-4">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="press block rounded-full"
                aria-label="Change profile photo"
              >
                <Avatar src={avatarUrl} name={profile?.full_name} email={profile?.email} size={64} ring />
              </button>
              <span className="pointer-events-none absolute -bottom-0.5 -right-0.5 grid h-6 w-6 place-items-center rounded-full bg-accent text-onbrand ring-2 ring-surface">
                {uploadingAvatar ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} />}
              </span>
            </div>
            <input type="file" accept="image/*" className="hidden" ref={fileInputRef} onChange={handleAvatarUpload} />

            <div className="min-w-0 flex-1">
              <p className="truncate text-[17px] font-semibold tracking-tight text-fg">
                {profile?.full_name || 'Shega user'}
              </p>
              <p className="truncate text-[12.5px] text-muted">{profile?.email}</p>
              {profile?.username ? (
                <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-[11.5px] font-semibold text-accent">
                  <AtSign size={11} /> {profile.username}
                </span>
              ) : (
                <button
                  onClick={() => setShowUsernameModal(true)}
                  className="press mt-1 inline-flex items-center gap-1 rounded-full bg-surface2 px-2 py-0.5 text-[11.5px] font-semibold text-fg"
                >
                  <AtSign size={11} /> Claim username
                </button>
              )}
            </div>

            <button
              onClick={() => { setNewUsername(profile?.username || ''); setShowUsernameModal(true); }}
              className="press grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface2 text-muted"
              aria-label="Edit username"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          {/* Wallet — the brand moment. Green gradient, white type, two pills. */}
          <div
            className="relative mt-2.5 overflow-hidden rounded-bento p-4 text-onbrand shadow-lift"
            style={{ background: 'linear-gradient(135deg, rgb(var(--brand)) 0%, rgb(var(--brand-2)) 100%)' }}
          >
            <WalletIcon
              className="pointer-events-none absolute -right-4 -top-4 h-32 w-32 opacity-[0.16]"
              strokeWidth={1.2}
              aria-hidden
            />
            <div className="relative flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12.5px] font-medium text-onbrand/85">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-onbrand/15">
                  <WalletIcon size={14} />
                </span>
                Wallet balance
              </span>
              <button
                onClick={toggleHidden}
                aria-label={hidden ? 'Show balance' : 'Hide balance'}
                className="press grid h-8 w-8 place-items-center rounded-full bg-onbrand/15 text-onbrand"
              >
                {hidden ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            <p className="tnum relative mt-2 text-[32px] font-light leading-none tracking-tighter">
              {hidden ? '••••••' : birr(profile?.balance ?? 0)}
            </p>
            <p className="relative mt-1 text-[11.5px] font-medium text-onbrand/75">Available · Shega wallet</p>

            <div className="relative mt-4 flex gap-2">
              <Link
                to="/wallet"
                className="press inline-flex h-10 flex-1 items-center justify-center rounded-full bg-white text-[13px] font-semibold"
                style={{ color: 'rgb(var(--brand-ink))' }}
              >
                Top up
              </Link>
              <Link
                to="/wallet"
                className="press inline-flex h-10 flex-1 items-center justify-center rounded-full bg-onbrand/15 text-[13px] font-semibold text-onbrand"
              >
                History
              </Link>
            </div>
          </div>

          {/* Stats — wallet is not repeated here. */}
          <div className="mt-2.5 grid grid-cols-3 gap-2.5">
            {[
              { label: 'Orders', value: stats.orders, to: '/orders', icon: Receipt },
              { label: 'Saved', value: stats.favs, to: '/favorites', icon: Heart },
              { label: 'Reviews', value: stats.reviews, to: '/my-products', icon: MessageSquare }
            ].map((s) => (
              <Link key={s.label} to={s.to} className="press rounded-tile bg-surface p-3 shadow-soft">
                <span className="flex items-center gap-1 text-[11px] font-medium text-muted">
                  <s.icon size={11} className="text-accent" />
                  {s.label}
                </span>
                <p className="tnum mt-1 text-[19px] font-semibold tracking-tight text-fg">{s.value ?? '—'}</p>
              </Link>
            ))}
          </div>

          {/* Menu */}
          <div className="card mt-2.5 overflow-hidden p-0">
            {rows.map((r, i) => (
              <Link
                key={r.to}
                to={r.to}
                className={cn(
                  'press flex items-center gap-3 px-4 py-3.5',
                  i !== rows.length - 1 && 'border-b border-hairline/[0.07]'
                )}
              >
                <span className="grid h-9 w-9 place-items-center rounded-full bg-accent/10 text-accent">
                  <r.icon size={16} />
                </span>
                <span className="flex-1 text-[14.5px] font-medium tracking-tight text-fg">{r.label}</span>
                <ChevronRight size={16} className="text-faint" />
              </Link>
            ))}
          </div>
        </div>

        <div>
          {/* Account details */}
          <div className="card mt-2.5 p-4">
            <p className="text-[14px] font-semibold text-fg">Account details</p>
            <dl className="mt-2 divide-y divide-hairline/[0.07]">
              {detailRows.map((d) => (
                <div key={d.label} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-[12.5px] text-muted">{d.label}</dt>
                  <dd className="truncate text-[13px] font-medium text-fg">{d.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Settings — appearance lives at the bottom, not above the menus. */}
          <div className="card mt-2.5 p-4">
            <p className="text-[14px] font-semibold text-fg">Settings</p>
            <div className="mt-1 flex items-center justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium text-fg">Appearance</p>
                <p className="text-[11.5px] text-muted">Follows your phone unless you pick one.</p>
              </div>
              <span className="flex items-center gap-1 text-[11px] text-faint">
                {choice === 'dark' ? <Moon size={11} /> : choice === 'light' ? <Sun size={11} /> : <Smartphone size={11} />}
                {choice}
              </span>
            </div>
            <div className="mt-3">
              <Segmented<ThemeChoice>
                items={[
                  { key: 'light', label: 'Light' },
                  { key: 'dark', label: 'Dark' },
                  { key: 'system', label: 'System' }
                ]}
                value={choice}
                onChange={setTheme}
                className="-mx-0 px-0"
              />
            </div>
          </div>

          <div className="card mt-2.5 overflow-hidden p-0">
            <Link to="/about" className="press flex items-center gap-3 border-b border-hairline/[0.07] px-4 py-3.5">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-surface2 text-muted"><Info size={16} /></span>
              <span className="flex-1 text-[14.5px] font-medium text-fg">About Shega</span>
              <ChevronRight size={16} className="text-faint" />
            </Link>
            {isAdmin && (
              <Link to="/admin" className="press flex items-center gap-3 border-b border-hairline/[0.07] px-4 py-3.5">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-surface2 text-accent"><Shield size={16} /></span>
                <span className="flex-1 text-[14.5px] font-medium text-fg">Admin dashboard</span>
                <ChevronRight size={16} className="text-faint" />
              </Link>
            )}
            <button
              onClick={async () => { await signOut(); nav('/login', { replace: true }); }}
              className="press flex w-full items-center gap-3 px-4 py-3.5 text-left text-danger"
            >
              <span className="grid h-9 w-9 place-items-center rounded-full bg-danger/10"><LogOut size={16} /></span>
              <span className="flex-1 text-[14.5px] font-medium">Log out</span>
            </button>
          </div>
        </div>
      </div>

      <Sheet open={showUsernameModal} onClose={() => setShowUsernameModal(false)} title="Shega ID">
        <p className="text-[13px] leading-relaxed text-muted">
          Your unique username lets other people send you money instantly.
        </p>
        <div className="relative mt-4">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[16px] font-semibold text-faint">@</span>
          <input
            type="text"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
            placeholder="username"
            className="inp pl-9 font-semibold"
          />
        </div>
        <button
          disabled={savingUsername || !newUsername}
          onClick={handleSaveUsername}
          className="press mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-[14px] font-semibold text-onbrand disabled:opacity-50"
        >
          {savingUsername ? <Loader2 size={16} className="animate-spin" /> : 'Save username'}
        </button>
      </Sheet>
    </Screen>
  );
}
