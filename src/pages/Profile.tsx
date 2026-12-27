import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Package, Receipt, Heart, LogOut, Info, ChevronRight, Shield, Wallet as WalletIcon,
  Eye, EyeOff, Store, Camera, Copy, Check, Sun, Moon,
  ArrowDownToLine, ArrowUpFromLine, Send, History,
} from 'lucide-react';
import Segmented from '@/components/ui/Segmented';
import Avatar from '@/components/ui/Avatar';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { isVerifiedUser } from '@/lib/chat';
import { Screen, PageTitle } from '@/components/ui/Screen';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { birr, cn, formatMemberId } from '@/lib/utils';
import { hapticTap } from '@/lib/haptics';
import { AutoDepositModal, SendMoneyModal, WithdrawSheet } from '@/components/wallet/WalletSheets';
import { loadIdentities, startTelegramLink, telegramLinkStatus, unlinkTelegram, type IdentityLink } from '@/lib/transfer';
import { TELEGRAM_BOT_USERNAME } from '@/lib/transfer';

const HIDE_KEY = 'shega_balance_hidden';

export default function Profile() {
  const { profile, signOut, isAdmin, user, refreshProfile, avatarUrl: userAvatar } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const { choice, setTheme } = useTheme();

  const [stats, setStats] = useState<{ orders: number | null; favs: number | null }>({
    orders: null, favs: null
  });
  const [hidden, setHidden] = useState(false);
  // The wallet card handles its own money actions here — only History leaves
  // the page.
  const [walletSheet, setWalletSheet] = useState<'none' | 'deposit' | 'send' | 'withdraw'>('none');
  const [copiedId, setCopiedId] = useState(false);
  const [savingOnline, setSavingOnline] = useState(false);

  // Telegram account link state.
  const [tgLink, setTgLink] = useState<IdentityLink | null>(null);
  const [tgUsername, setTgUsername] = useState('');
  const [tgLinkId, setTgLinkId] = useState<string | null>(null);
  const [tgStatus, setTgStatus] = useState<string | null>(null);
  const [tgError, setTgError] = useState<string | null>(null);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgDeepLink, setTgDeepLink] = useState<string | null>(null);

  const onlineOn = profile?.show_online_status !== false;
  // Your own badge follows the same server rule as everyone else's: the
  // verified timestamp when the account has one, otherwise the official
  // handles. This page simply never rendered it.
  const verified = Boolean(profile?.verified_at ?? profile?.is_verified) || isVerifiedUser(profile?.username);

  const toggleOnline = async () => {
    const next = !onlineOn;
    setSavingOnline(true);
    const { data, error } = await supabase.rpc('set_online_status', { p_show: next });
    setSavingOnline(false);
    const failure = error?.message || (data as { error?: string } | null)?.error;
    if (failure) { push(failure, 'error'); return; }
    await refreshProfile();
  };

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

  // Load the linked Telegram account.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const links = await loadIdentities(user.id);
      if (cancelled) return;
      setTgLink(links.telegram ?? null);
    })();
    return () => { cancelled = true; };
  }, [user]);

  // Poll a live Telegram link code until it is used, fails or expires.
  useEffect(() => {
    if (!tgLinkId || !tgStatus || tgStatus === 'used' || tgStatus === 'failed' || tgStatus === 'expired') return;
    const id = tgLinkId;
    const t = window.setInterval(async () => {
      const res = await telegramLinkStatus(id) as any;
      if (res.error) return;
      setTgStatus(res.status ?? null);
      if (res.status === 'used') {
        const links = await loadIdentities(user!.id);
        setTgLink(links.telegram ?? null);
        setTgLinkId(null);
        setTgDeepLink(null);
        setTgError(null);
      }
      if (res.status === 'failed' || res.status === 'expired') {
        setTgError(res.reason || (res.status === 'expired' ? 'The code expired. Make a new one.' : 'The check did not pass.'));
      }
    }, 3000);
    return () => window.clearInterval(t);
  }, [tgLinkId, tgStatus, user]);

  const copyMemberId = () => {
    if (!profile?.member_id) return;
    navigator.clipboard?.writeText(profile.member_id).catch(() => {});
    hapticTap();
    push('Copied', 'success');
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1600);
  };

  const beginTelegramLink = async () => {
    const name = tgUsername.trim().replace(/^@/, '');
    if (name.length < 3) { push('Enter your Telegram username', 'error'); return; }
    setTgBusy(true);
    setTgError(null);
    const res = await startTelegramLink(name) as any;
    setTgBusy(false);
    if (res.error || !res.id || !res.deep_link) {
      setTgError(res.error || 'Could not start');
      push(res.error || 'Could not start', 'error');
      return;
    }
    setTgLinkId(res.id);
    setTgStatus('pending');
    setTgDeepLink(res.deep_link);
    // Open the bot.
    const native = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
    if (native) window.open(res.deep_link, '_system');
    else {
      const win = window.open(res.deep_link, '_blank');
      if (!win) window.location.href = res.deep_link;
    }
  };

  const doUnlinkTelegram = async () => {
    setTgBusy(true);
    const res = await unlinkTelegram() as any;
    setTgBusy(false);
    if (res.error) { push(res.error, 'error'); return; }
    setTgLink(null);
    push('Telegram account unlinked', 'success');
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
      <div className="page-glow" aria-hidden />
      <PageTitle title="You" className="relative pt-4 lg:px-0 lg:pt-6" />

      <div className="relative px-5 pt-4 lg:mx-0 lg:grid lg:max-w-none lg:grid-cols-[1.1fr_1fr] lg:items-start lg:gap-6 lg:px-0 lg:pt-6 xl:grid-cols-[1.3fr_1fr]">
        <div>
          {/* Identity — tapping the row or the camera badge opens Edit profile. */}
          <div className="card p-4">
            <div className="flex items-center gap-3.5">
              <Link to="/profile/edit" className="relative shrink-0 rounded-full" aria-label="Change profile photo">
                <Avatar src={userAvatar} name={profile?.full_name} email={profile?.email} size={64} ring />
                <span className="pointer-events-none absolute -bottom-0.5 -right-0.5 grid h-6 w-6 place-items-center rounded-full bg-solid text-onbrand ring-2 ring-surface">
                  <Camera size={12} />
                </span>
              </Link>

              <Link to="/profile/edit" className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[17px] font-semibold tracking-tight text-fg">
                    {profile?.full_name || 'MelaSeek user'}
                  </span>
                  {verified && <VerifiedBadge size={16} />}
                </span>
                {profile?.username ? (
                  <p className="mt-0.5 truncate text-[12.5px] text-muted">@{profile.username}</p>
                ) : (
                  <p className="mt-0.5 text-[12.5px] font-semibold text-accent">Add your MelaSeek ID</p>
                )}
                {profile?.bio ? (
                  <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-muted">{profile.bio}</p>
                ) : null}
              </Link>

              <Link
                to="/profile/edit"
                className="press grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface2 text-muted"
                aria-label="Edit profile"
              >
                <ChevronRight size={16} />
              </Link>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3 border-t border-hairline/[0.07] pt-3">
              <span className="text-[12px] text-muted">Member ID</span>
              <button
                type="button"
                onClick={copyMemberId}
                className="press inline-flex h-8 items-center gap-1.5 rounded-full bg-surface2 px-3 text-[12px] font-semibold text-fg"
                aria-label="Copy member ID"
              >
                <span className="tnum">ID {formatMemberId(profile?.member_id) || '—'}</span>
                {copiedId ? <Check size={12} className="text-ok" /> : <Copy size={12} className="text-muted" />}
              </button>
            </div>
          </div>

          {/* Wallet — the brand moment. Green gradient, white type, three
              labelled actions and a history icon. */}
          <div
            className="relative mt-2.5 overflow-hidden rounded-[20px] p-4 text-onbrand shadow-lift"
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
            <p className="relative mt-1 text-[11.5px] font-medium text-onbrand/75">Available · MelaSeek wallet</p>

            <div className="relative mt-4 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setWalletSheet('deposit')}
                aria-label="Deposit money"
                className="press inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-onink text-[11.5px] font-semibold"
                style={{ color: 'rgb(var(--brand-ink))' }}
              >
                <ArrowDownToLine size={13} /> Deposit
              </button>
              <button
                type="button"
                onClick={() => setWalletSheet('send')}
                aria-label="Send money"
                className="press inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-onbrand/15 text-[11.5px] font-semibold text-onbrand"
              >
                <Send size={13} /> Send
              </button>
              <button
                type="button"
                onClick={() => setWalletSheet('withdraw')}
                aria-label="Withdraw money"
                className="press inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-onbrand/15 text-[11.5px] font-semibold text-onbrand"
              >
                <ArrowUpFromLine size={13} /> Withdraw
              </button>
              <Link
                to="/wallet"
                aria-label="Wallet history"
                title="History"
                className="press grid h-10 w-10 shrink-0 place-items-center rounded-full bg-onbrand/15 text-onbrand"
              >
                <History size={16} />
              </Link>
            </div>
          </div>

          {/* Stats — text only, no icons. */}
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            {[
              { label: 'Orders', value: stats.orders, to: '/orders' },
              { label: 'Saved', value: stats.favs, to: '/favorites' }
            ].map((s) => (
              <Link key={s.label} to={s.to} className="press rounded-[20px] border border-edge bg-surface px-3 py-3">
                <span className="block text-[11px] font-medium text-muted">{s.label}</span>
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
                <r.icon size={18} className="shrink-0 text-fg" />
                <span className="flex-1 text-[14.5px] font-medium tracking-tight text-fg">{r.label}</span>
                <ChevronRight size={16} className="text-faint" />
              </Link>
            ))}
          </div>
        </div>

        <div>
          {/* Account details */}
          <div className="card mt-2.5 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[14px] font-semibold text-fg">Account details</p>
              <Link
                to="/profile/edit"
                className="press rounded-full bg-surface2 px-3 py-1 text-[12px] font-semibold text-accent"
              >
                Edit
              </Link>
            </div>
            <dl className="mt-2 divide-y divide-hairline/[0.07]">
              {detailRows.map((d) => (
                <div key={d.label} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-[12.5px] text-muted">{d.label}</dt>
                  <dd className="truncate text-[13px] font-medium text-fg">{d.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Telegram account link */}
          <div className="card mt-2.5 p-4">
            <p className="text-[14px] font-semibold text-fg">Telegram account</p>
            {tgLink ? (
              <div className="mt-2">
                <p className="text-[13px] font-medium text-fg">
                  @{tgLink.display_name || tgLink.external_id}
                </p>
                <p className="mt-0.5 text-[11.5px] text-muted">Telegram id {tgLink.external_id}</p>
                <button
                  type="button"
                  onClick={doUnlinkTelegram}
                  disabled={tgBusy}
                  className="press mt-3 inline-flex h-9 items-center rounded-full bg-surface2 px-4 text-[12px] font-semibold text-danger disabled:opacity-50"
                >
                  {tgBusy ? 'Working…' : 'Unlink'}
                </button>
              </div>
            ) : (
              <div className="mt-2">
                <p className="text-[11.5px] leading-snug text-muted">
                  Add your Telegram username, then confirm in the MelaSeek bot.
                </p>
                <input
                  type="text"
                  value={tgUsername}
                  onChange={(e) => setTgUsername(e.target.value)}
                  placeholder="@username"
                  className="mt-2 h-10 w-full rounded-xl bg-surface2 px-3 text-[13px] text-fg ring-1 ring-hairline/[0.08]"
                />
                <button
                  type="button"
                  onClick={beginTelegramLink}
                  disabled={tgBusy || !tgUsername.trim()}
                  className="press mt-2 inline-flex h-9 w-full items-center justify-center rounded-xl bg-solid text-[12px] font-semibold text-onbrand disabled:opacity-50"
                >
                  {tgBusy ? 'Starting…' : 'Verify with Telegram'}
                </button>
                {tgDeepLink && (
                  <button
                    type="button"
                    onClick={() => {
                      const native = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
                      if (native) window.open(tgDeepLink, '_system');
                      else { const w = window.open(tgDeepLink, '_blank'); if (!w) window.location.href = tgDeepLink; }
                    }}
                    className="press mt-2 inline-flex h-9 w-full items-center justify-center rounded-xl bg-surface2 text-[12px] font-semibold text-fg ring-1 ring-hairline/[0.08]"
                  >
                    Open @{TELEGRAM_BOT_USERNAME}
                  </button>
                )}
                {tgStatus && tgStatus !== 'used' && (
                  <p className="mt-2 text-[11.5px] text-muted">
                    {tgStatus === 'pending' && 'Waiting for you to open the bot…'}
                    {tgStatus === 'opened' && 'Waiting for Confirm in Telegram…'}
                  </p>
                )}
                {tgError && (
                  <p className="mt-2 text-[11.5px] text-danger break-words">{tgError}</p>
                )}
              </div>
            )}
          </div>

          {/* Settings — appearance lives at the bottom, not above the menus. */}
          <div className="card mt-2.5 p-4">
            <p className="text-[14px] font-semibold text-fg">Settings</p>
            <div className="mt-1 flex items-center justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium text-fg">Appearance: Light or Dark</p>
              </div>
              <span className="flex items-center gap-1 text-[11px] text-faint">
                {choice === 'dark' ? <Moon size={11} /> : <Sun size={11} />}
                {choice === 'dark' ? 'Dark' : 'Light'}
              </span>
            </div>
            <div className="mt-3">
              <Segmented<ThemeChoice>
                items={[
                  { key: 'light', label: 'Light' },
                  { key: 'dark', label: 'Dark' }
                ]}
                value={choice}
                onChange={setTheme}
                className="-mx-0 px-0"
              />
            </div>

            <div className="mt-3 flex items-center justify-between gap-3 border-t border-hairline/[0.07] pt-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-fg">Show my online status and last seen</p>
                <p className="mt-0.5 text-[11.5px] leading-snug text-muted">
                  {onlineOn
                    ? 'Others see when you are online.'
                    : 'Others only see "last seen recently".'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={onlineOn}
                aria-label="Show my online status and last seen"
                disabled={savingOnline}
                onClick={toggleOnline}
                className={cn(
                  'press relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50',
                  onlineOn ? 'bg-solid' : 'bg-surface3'
                )}
              >
                <span
                  className={cn(
                    'absolute left-1 top-1 h-5 w-5 rounded-full bg-raised shadow-soft transition-transform',
                    onlineOn ? 'translate-x-5' : 'translate-x-0'
                  )}
                />
              </button>
            </div>
          </div>

          <div className="card mt-2.5 overflow-hidden p-0">
            <Link to="/about" className="press flex items-center gap-3 border-b border-hairline/[0.07] px-4 py-3.5">
              <Info size={18} className="shrink-0 text-fg" />
              <span className="flex-1 text-[14.5px] font-medium text-fg">About MelaSeek</span>
              <ChevronRight size={16} className="text-faint" />
            </Link>
            {isAdmin && (
              <Link to="/admin" className="press flex items-center gap-3 border-b border-hairline/[0.07] px-4 py-3.5">
                <Shield size={18} className="shrink-0 text-fg" />
                <span className="flex-1 text-[14.5px] font-medium text-fg">Admin dashboard</span>
                <ChevronRight size={16} className="text-faint" />
              </Link>
            )}
            <button
              onClick={async () => { await signOut(); nav('/login', { replace: true }); }}
              className="press flex w-full items-center gap-3 px-4 py-3.5 text-left text-danger"
            >
              <LogOut size={18} className="shrink-0" />
              <span className="flex-1 text-[14.5px] font-medium">Log out</span>
            </button>
          </div>
        </div>
      </div>

      {walletSheet === 'deposit' && (
        <AutoDepositModal onClose={() => setWalletSheet('none')} onDone={() => { setWalletSheet('none'); refreshProfile(); }} />
      )}
      {walletSheet === 'send' && (
        <SendMoneyModal onClose={() => setWalletSheet('none')} onDone={() => { setWalletSheet('none'); refreshProfile(); }} />
      )}
      {walletSheet === 'withdraw' && (
        <WithdrawSheet onClose={() => setWalletSheet('none')} onDone={() => { setWalletSheet('none'); refreshProfile(); }} />
      )}
    </Screen>
  );
}
