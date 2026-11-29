import { useEffect, useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Package, Receipt, Heart, LogOut, Info, ChevronRight, Shield, Wallet as WalletIcon,
  Eye, EyeOff, Store, Camera, AtSign, Loader2, Sun, Moon, Smartphone
} from 'lucide-react';
import Header from '@/components/Header';
import Segmented from '@/components/ui/Segmented';
import Sheet from '@/components/ui/Sheet';
import { Screen, PageTitle } from '@/components/ui/Screen';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { birr, initials, cn } from '@/lib/utils';

const HIDE_KEY = 'shega_balance_hidden';

export default function Profile() {
  const { profile, signOut, isAdmin, user, refreshProfile } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const { choice, setTheme } = useTheme();

  const [stats, setStats] = useState<{ orders: number | null; favs: number | null }>({ orders: null, favs: null });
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
      const [o, f] = await Promise.all([
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('favorites').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
      ]);
      setStats({ orders: o.count ?? 0, favs: f.count ?? 0 });
    })();
  }, [user]);

  useEffect(() => {
    if (profile?.avatar_url && !profile.avatar_url.startsWith('http')) {
      supabase.functions.invoke('r2-download', { body: { fileKey: profile.avatar_url } })
        .then(({ data }) => { if (data?.downloadUrl) setAvatarUrl(data.downloadUrl); });
    } else if (profile?.avatar_url) {
      setAvatarUrl(profile.avatar_url);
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

  const rows = [
    { to: '/wallet', label: 'Wallet', icon: WalletIcon },
    { to: '/my-products', label: 'My products', icon: Package },
    { to: '/orders', label: 'Orders', icon: Receipt },
    { to: '/favorites', label: 'Favourites', icon: Heart },
    { to: '/become-seller', label: 'Become a seller', icon: Store },
    { to: '/about', label: 'About Shega', icon: Info }
  ];

  return (
    <Screen>
      <Header />
      <PageTitle eyebrow="Account" title="Your space" muted={profile?.username ? `@${profile.username}` : 'Profile & settings'} className="lg:pt-6" />

      <div className="px-4 pt-4 lg:mx-auto lg:grid lg:max-w-4xl lg:grid-cols-[1fr_1.1fr] lg:gap-5">
        <div>
          {/* Identity */}
          <div className="card flex items-center gap-3.5 p-4">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="press relative h-16 w-16 shrink-0 overflow-hidden rounded-full bg-surface2"
              aria-label="Change profile photo"
            >
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="grid h-full w-full place-items-center text-[20px] font-semibold text-fg">
                  {initials(profile?.full_name, profile?.email)}
                </span>
              )}
              <span className="absolute inset-0 grid place-items-center bg-black/35 text-white">
                {uploadingAvatar ? <Loader2 size={18} className="animate-spin" /> : <Camera size={16} />}
              </span>
            </button>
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

          {/* Wallet */}
          <div className="card mt-2.5 p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12.5px] font-medium text-muted">
                <WalletIcon size={15} className="text-accent" /> Wallet balance
              </span>
              <button onClick={toggleHidden} className="press grid h-8 w-8 place-items-center rounded-full bg-surface2 text-muted" aria-label="Toggle balance">
                {hidden ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <p className="tnum mt-1 text-[30px] font-light tracking-tighter text-fg">
              {hidden ? '••••••' : birr(profile?.balance ?? 0)}
            </p>
            <div className="mt-3 flex gap-2">
              <Link to="/wallet" className="press inline-flex h-10 flex-1 items-center justify-center rounded-full bg-accent text-[13px] font-semibold text-onbrand">
                Top up
              </Link>
              <Link to="/wallet" className="press inline-flex h-10 flex-1 items-center justify-center rounded-full bg-surface2 text-[13px] font-semibold text-fg">
                History
              </Link>
            </div>
          </div>

          {/* Stats */}
          <div className="mt-2.5 grid grid-cols-3 gap-2.5">
            {[
              { label: 'Orders', value: stats.orders, to: '/orders' },
              { label: 'Saved', value: stats.favs, to: '/favorites' },
              { label: 'Wallet', value: null, to: '/wallet' }
            ].map((s) => (
              <Link key={s.label} to={s.to} className="press rounded-tile bg-surface p-3 shadow-soft">
                <p className="text-[11px] font-medium text-muted">{s.label}</p>
                <p className="tnum mt-1 text-[17px] font-semibold tracking-tight text-fg">
                  {s.value === null ? (hidden ? '••' : (profile?.balance ?? 0).toFixed(0)) : s.value ?? '—'}
                </p>
              </Link>
            ))}
          </div>

          {/* Appearance */}
          <div className="card mt-2.5 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[14px] font-semibold text-fg">Appearance</p>
                <p className="text-[12px] text-muted">Follows your phone unless you pick one.</p>
              </div>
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
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-faint">
              {choice === 'dark' ? <Moon size={11} /> : choice === 'light' ? <Sun size={11} /> : <Smartphone size={11} />}
              {choice === 'system' ? 'Matching your device setting' : `${choice} theme`}
            </div>
          </div>
        </div>

        <div>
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
                <span className="grid h-9 w-9 place-items-center rounded-full bg-surface2 text-fg">
                  <r.icon size={16} />
                </span>
                <span className="flex-1 text-[14.5px] font-medium tracking-tight text-fg">{r.label}</span>
                <ChevronRight size={16} className="text-faint" />
              </Link>
            ))}
          </div>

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

          <div className="card mt-2.5 overflow-hidden p-0">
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
