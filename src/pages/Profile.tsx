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
  // Desktop: last 4 real wallet transactions and the library count.
  const [recentTx, setRecentTx] = useState<any[]>([]);
  const [libCount, setLibCount] = useState<number | null>(null);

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
      const [o, f, l, t] = await Promise.all([
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('favorites').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('my_products').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('wallet_transactions').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(4)
      ]);
      setStats({ orders: o.count ?? 0, favs: f.count ?? 0 });
      setLibCount(l.count ?? 0);
      setRecentTx((t.data as any[]) ?? []);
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

  /** A short label for one wallet transaction row (same wording as Wallet). */
  const txView = (t: any) => {
    const reason = String(t.reason ?? '').toLowerCase();
    const positive = t.type === 'credit' || t.type === 'refund';
    const p2p = (prefix: string, verb: string) => {
      const who = String(t.reason ?? '').slice(prefix.length).trim().split(' — ')[0].trim();
      return `${verb} ${who}`.trim();
    };
    const label = reason.startsWith('p2p sent')
      ? p2p('p2p sent — ', 'Sent to')
      : reason.startsWith('p2p received')
        ? p2p('p2p received — ', 'Received from')
        : reason.startsWith('escrow hold')
          ? 'Held in escrow'
          : reason.startsWith('escrow release')
            ? 'Escrow released'
            : reason.startsWith('escrow refund') || t.type === 'refund'
              ? 'Escrow refunded'
              : t.type === 'credit'
                ? 'Wallet credit'
                : t.type === 'purchase'
                  ? 'Payment'
                  : 'Wallet debit';
    return { label, positive, amount: Number(t.amount ?? 0), created_at: t.created_at };
  };

  const profileTiles = [
    { label: 'Orders', value: stats.orders, to: '/orders', icon: Receipt },
    { label: 'Favourites', value: stats.favs, to: '/favorites', icon: Heart },
    { label: 'My products', value: libCount, to: '/my-products', icon: Package }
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
      {/* ================= DESKTOP VIEW (>=1024px) ================= */}
      <div className="hidden desk:block">
        <div className="-mx-8 flex justify-center">
          <div className="w-full max-w-[1240px] px-6 py-8">
          <div className="grid grid-cols-[minmax(0,840px)_320px] items-start justify-center gap-8">
            {/* ---------- Main content, LEFT, 840px ---------- */}
            <main className="min-w-0 space-y-6">
              {/* Top row: wallet card + Recent activity — equal columns, 200px high, no gaps */}
              <div className="grid grid-cols-2 items-stretch gap-4">
                <div
                  className="relative flex h-[200px] flex-col overflow-hidden rounded-[20px] p-5 text-onbrand shadow-lift"
                  style={{ background: 'linear-gradient(135deg, rgb(var(--brand)) 0%, rgb(var(--brand-2)) 100%)' }}
                >
                  <WalletIcon
                    className="pointer-events-none absolute -right-4 -top-4 h-36 w-36 opacity-[0.16]"
                    strokeWidth={1.2}
                    aria-hidden
                  />
                  <div className="relative flex items-center justify-between">
                    <span className="flex items-center gap-2 text-[13px] font-medium text-onbrand/85">
                      <span className="grid h-7 w-7 place-items-center rounded-full bg-onbrand/15">
                        <WalletIcon size={14} />
                      </span>
                      Wallet balance
                    </span>
                    <button
                      onClick={toggleHidden}
                      aria-label={hidden ? 'Show balance' : 'Hide balance'}
                      className="grid h-8 w-8 place-items-center rounded-full bg-onbrand/15 text-onbrand transition-colors hover:bg-onbrand/25"
                    >
                      {hidden ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>

                  <p className="tnum relative mt-3 text-[32px] font-light leading-none tracking-tighter">
                    {hidden ? '••••••' : birr(profile?.balance ?? 0)}
                  </p>
                  <p className="relative mt-1 text-[12px] font-medium text-onbrand/75">Available · MelaSeek wallet</p>

                  <div className="relative mt-auto flex items-center gap-1.5 pt-3">
                    <button
                      type="button"
                      onClick={() => setWalletSheet('deposit')}
                      aria-label="Deposit money"
                      className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-onink text-[12px] font-semibold transition-transform duration-200 hover:-translate-y-0.5"
                      style={{ color: 'rgb(var(--brand-ink))' }}
                    >
                      <ArrowDownToLine size={13} /> Deposit
                    </button>
                    <button
                      type="button"
                      onClick={() => setWalletSheet('send')}
                      aria-label="Send money"
                      className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-onbrand/15 text-[12px] font-semibold text-onbrand transition-colors hover:bg-onbrand/25"
                    >
                      <Send size={13} /> Send
                    </button>
                    <button
                      type="button"
                      onClick={() => setWalletSheet('withdraw')}
                      aria-label="Withdraw money"
                      className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-onbrand/15 text-[12px] font-semibold text-onbrand transition-colors hover:bg-onbrand/25"
                    >
                      <ArrowUpFromLine size={13} /> Withdraw
                    </button>
                    <Link
                      to="/wallet"
                      aria-label="Wallet history"
                      title="History"
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-onbrand/15 text-onbrand transition-colors hover:bg-onbrand/25"
                    >
                      <History size={16} />
                    </Link>
                  </div>
                </div>

                {/* Recent activity: the last 4 real wallet transactions */}
                <section className="d-card flex h-[200px] flex-col overflow-hidden p-4" aria-label="Recent activity">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-[15px] font-semibold text-fg">Recent activity</h2>
                    <Link to="/wallet" className="text-[13px] font-semibold text-accent hover:opacity-80">View all</Link>
                  </div>
                  {recentTx.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center py-4 text-center">
                      <WalletIcon size={20} className="text-faint" />
                      <p className="mt-2 text-[13px] text-muted">No transactions yet</p>
                    </div>
                  ) : (
                    <ul className="mt-1.5 flex flex-1 flex-col justify-between divide-y divide-edge">
                      {recentTx.slice(0, 4).map((t) => {
                        const v = txView(t);
                        return (
                          <li key={t.id} className="flex items-center gap-2.5 py-1 first:pt-0 last:pb-0">
                            <span className={cn(
                              'grid h-7 w-7 shrink-0 place-items-center rounded-full',
                              v.positive ? 'bg-accent/10 text-accent' : 'bg-surface2 text-fg'
                            )}>
                              {v.positive ? <ArrowDownToLine size={13} /> : <ArrowUpFromLine size={13} />}
                            </span>
                            <span className="flex min-w-0 flex-1 items-baseline gap-2">
                              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{v.label}</span>
                              <span className="shrink-0 text-[11px] text-faint">
                                {new Date(v.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                              </span>
                            </span>
                            <span className={cn('tnum shrink-0 text-[13px] font-semibold', v.positive ? 'text-accent' : 'text-fg')}>
                              {v.positive ? '+' : '−'}{birr(v.amount)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>

              {/* Three small tiles: Orders, Favourites, My products */}
              <div className="grid grid-cols-3 gap-4">
                {profileTiles.map((t) => (
                  <Link
                    key={t.to}
                    to={t.to}
                    className="d-card d-lift flex items-center gap-4 p-5"
                  >
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                      <t.icon size={20} strokeWidth={2} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-muted">{t.label}</span>
                      <span className="tnum mt-0.5 block text-[26px] font-semibold leading-none tracking-tight text-fg">
                        {t.value ?? '—'}
                      </span>
                    </span>
                    <ChevronRight size={17} className="shrink-0 text-faint" />
                  </Link>
                ))}
              </div>

              {/* Account details: compact grouped rows, label + value close together */}
              <section className="d-card overflow-hidden">
                <div className="flex items-center justify-between px-6 py-4">
                  <h2 className="text-[16px] font-semibold text-fg">Account details</h2>
                  <Link to="/profile/edit" className="text-[14px] font-semibold text-accent hover:opacity-80">Edit</Link>
                </div>
                <dl className="divide-y divide-edge border-t border-edge">
                  {detailRows.map((d) => (
                    <div key={d.label} className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-4 px-6 py-3">
                      <dt className="text-[14px] text-muted">{d.label}</dt>
                      <dd className="min-w-0 truncate text-[14px] font-medium text-fg">{d.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              {/* Telegram account: compact grouped rows */}
              <section className="d-card overflow-hidden">
                <div className="flex items-center justify-between gap-4 px-6 py-4">
                  <h2 className="text-[16px] font-semibold text-fg">Telegram account</h2>
                  {tgLink && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-3 py-1 text-[13px] font-semibold text-accent">
                      Linked
                    </span>
                  )}
                </div>
                <div className="border-t border-edge">
                  {tgLink ? (
                    <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-4 px-6 py-3">
                      <span className="text-[14px] text-muted">Username</span>
                      <div className="flex min-w-0 items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className="truncate text-[14px] font-medium text-fg">@{tgLink.display_name || tgLink.external_id}</p>
                          <p className="text-[12px] text-muted">Telegram id {tgLink.external_id}</p>
                        </div>
                        <button
                          type="button"
                          onClick={doUnlinkTelegram}
                          disabled={tgBusy}
                          className="d-btn d-btn-ghost h-9 shrink-0 px-5 text-[13px] text-danger disabled:opacity-50"
                        >
                          {tgBusy ? 'Working…' : 'Unlink'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-[140px_minmax(0,1fr)] items-start gap-4 px-6 py-3">
                      <span className="pt-2.5 text-[14px] text-muted">Username</span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={tgUsername}
                            onChange={(e) => setTgUsername(e.target.value)}
                            placeholder="@username"
                            aria-label="Telegram username"
                            className="h-10 w-[220px] rounded-full bg-surface2 px-4 text-[14px] text-fg outline-none ring-1 ring-transparent placeholder:text-faint focus:ring-accent/40"
                          />
                          <button
                            type="button"
                            onClick={beginTelegramLink}
                            disabled={tgBusy || !tgUsername.trim()}
                            className="d-btn d-btn-primary h-10 px-5 text-[13px] disabled:opacity-50"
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
                              className="d-btn d-btn-ghost h-10 px-5 text-[13px]"
                            >
                              Open @{TELEGRAM_BOT_USERNAME}
                            </button>
                          )}
                        </div>
                        <p className="mt-2 text-[12.5px] leading-snug text-muted">
                          Add your Telegram username, then confirm in the MelaSeek bot.
                        </p>
                        {tgStatus && tgStatus !== 'used' && (
                          <p className="mt-1.5 text-[12.5px] text-muted">
                            {tgStatus === 'pending' && 'Waiting for you to open the bot…'}
                            {tgStatus === 'opened' && 'Waiting for Confirm in Telegram…'}
                          </p>
                        )}
                        {tgError && <p className="mt-1.5 break-words text-[12.5px] text-danger">{tgError}</p>}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Settings: compact grouped rows */}
              <section id="d-settings" className="d-card scroll-mt-24 overflow-hidden">
                <h2 className="px-6 py-4 text-[16px] font-semibold text-fg">Settings</h2>
                <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-4 border-t border-edge px-6 py-3">
                  <span className="text-[14px] text-muted">Appearance</span>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[14px] font-medium text-fg">{choice === 'dark' ? 'Dark' : 'Light'}</span>
                    <div className="flex items-center gap-1 rounded-full bg-surface2 p-1">
                      {([{ key: 'light', label: 'Light', icon: Sun }, { key: 'dark', label: 'Dark', icon: Moon }] as const).map((m) => (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => setTheme(m.key as ThemeChoice)}
                          aria-pressed={choice === m.key}
                          className={cn(
                            'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors',
                            choice === m.key ? 'bg-surface text-fg shadow-[0_1px_3px_rgba(0,0,0,0.08)]' : 'text-muted hover:text-fg'
                          )}
                        >
                          <m.icon size={13} /> {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-4 border-t border-edge px-6 py-3">
                  <span className="text-[14px] text-muted">Online status</span>
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-fg">{onlineOn ? 'Visible' : 'Hidden'}</p>
                      <p className="text-[12.5px] leading-snug text-muted">
                        {onlineOn ? 'Others see when you are online.' : 'Others only see "last seen recently".'}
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
                        'relative h-7 w-[48px] shrink-0 rounded-full transition-colors disabled:opacity-50',
                        onlineOn ? 'bg-accent' : 'bg-surface3'
                      )}
                    >
                      <span
                        className={cn(
                          'absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)] transition-transform',
                          onlineOn ? 'translate-x-5' : 'translate-x-0'
                        )}
                      />
                    </button>
                  </div>
                </div>
              </section>
            </main>

            {/* ---------- Thin profile + menu card, RIGHT, 320px, sticky ---------- */}
            <aside className="d-card sticky top-[88px] w-full p-5">
              <Link to="/profile/edit" className="flex flex-col items-center text-center">
                <Avatar src={userAvatar} name={profile?.full_name} email={profile?.email} size={80} ring />
                <span className="mt-3 flex items-center gap-1.5">
                  <span className="max-w-[200px] truncate text-[18px] font-semibold tracking-tight text-fg">
                    {profile?.full_name || 'MelaSeek user'}
                  </span>
                  {verified && <VerifiedBadge size={16} />}
                </span>
                {profile?.username ? (
                  <span className="mt-0.5 text-[13px] text-muted">@{profile.username}</span>
                ) : (
                  <span className="mt-0.5 text-[13px] font-semibold text-accent">Add your MelaSeek ID</span>
                )}
                {profile?.bio ? (
                  <span className="mt-1.5 line-clamp-2 text-[12.5px] leading-snug text-muted">{profile.bio}</span>
                ) : null}
              </Link>

              <button
                type="button"
                onClick={copyMemberId}
                className="mt-4 flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-surface2 px-3 text-[13px] font-semibold text-fg transition-colors hover:bg-surface3"
                aria-label="Copy member ID"
              >
                <span className="tnum">ID {formatMemberId(profile?.member_id) || '—'}</span>
                {copiedId ? <Check size={12} className="text-accent" /> : <Copy size={12} className="text-muted" />}
              </button>

              <nav className="mt-4 border-t border-edge pt-2" aria-label="Account">
                {[
                  { label: 'Wallet', icon: WalletIcon, to: '/wallet' },
                  { label: 'Orders', icon: Receipt, to: '/orders', count: stats.orders },
                  { label: 'My products', icon: Package, to: '/my-products' },
                  { label: 'Favourites', icon: Heart, to: '/favorites', count: stats.favs },
                  { label: 'Become a seller', icon: Store, to: '/become-seller' }
                ].map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-fg transition-colors hover:bg-surface2"
                  >
                    <item.icon size={18} className="shrink-0 text-muted" />
                    <span className="flex-1">{item.label}</span>
                    {typeof item.count === 'number' && (
                      <span className="tnum text-[13px] text-muted">{item.count}</span>
                    )}
                  </Link>
                ))}
                <button
                  type="button"
                  onClick={() => document.getElementById('d-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-medium text-fg transition-colors hover:bg-surface2"
                >
                  <Shield size={18} className="shrink-0 text-muted" />
                  <span className="flex-1">Settings</span>
                </button>
                <Link
                  to="/about"
                  className="flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-fg transition-colors hover:bg-surface2"
                >
                  <Info size={18} className="shrink-0 text-muted" />
                  <span className="flex-1">About</span>
                </Link>
                {isAdmin && (
                  <Link
                    to="/admin"
                    className="flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-fg transition-colors hover:bg-surface2"
                  >
                    <Shield size={18} className="shrink-0 text-muted" />
                    <span className="flex-1">Admin</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={async () => { await signOut(); nav('/login', { replace: true }); }}
                  className="mt-1 flex h-11 w-full items-center gap-3 rounded-xl border-t border-edge px-3 text-left text-[15px] font-medium text-danger transition-colors hover:bg-danger/10"
                >
                  <LogOut size={18} className="shrink-0" />
                  <span className="flex-1">Log out</span>
                </button>
              </nav>
            </aside>
          </div>
          </div>
        </div>
      </div>

      {/* Old desktop layout, kept hidden (replaced by the flipped layout above). */}
      <div className="hidden">
        <div className="d-page px-6 py-8">
          <div className="grid grid-cols-[260px_minmax(0,720px)] items-start justify-center gap-8">
            {/* Left sidebar: identity + menu */}
            <aside className="d-card sticky top-[88px] p-5">
              <Link to="/profile/edit" className="flex flex-col items-center text-center">
                <Avatar src={userAvatar} name={profile?.full_name} email={profile?.email} size={76} ring />
                <span className="mt-3 flex items-center gap-1.5">
                  <span className="max-w-[180px] truncate text-[17px] font-semibold tracking-tight text-fg">
                    {profile?.full_name || 'MelaSeek user'}
                  </span>
                  {verified && <VerifiedBadge size={16} />}
                </span>
                {profile?.username ? (
                  <span className="mt-0.5 text-[13px] text-muted">@{profile.username}</span>
                ) : (
                  <span className="mt-0.5 text-[13px] font-semibold text-accent">Add your MelaSeek ID</span>
                )}
              </Link>

              <button
                type="button"
                onClick={copyMemberId}
                className="mt-4 flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-surface2 px-3 text-[13px] font-semibold text-fg transition-colors hover:bg-surface3"
                aria-label="Copy member ID"
              >
                <span className="tnum">ID {formatMemberId(profile?.member_id) || '—'}</span>
                {copiedId ? <Check size={12} className="text-accent" /> : <Copy size={12} className="text-muted" />}
              </button>

              <nav className="mt-4 border-t border-edge pt-2" aria-label="Account">
                {[
                  { label: 'Wallet', icon: WalletIcon, to: '/wallet' },
                  { label: 'Orders', icon: Receipt, to: '/orders', count: stats.orders },
                  { label: 'My products', icon: Package, to: '/my-products' },
                  { label: 'Favourites', icon: Heart, to: '/favorites', count: stats.favs },
                  { label: 'Become a seller', icon: Store, to: '/become-seller' }
                ].map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-fg transition-colors hover:bg-surface2"
                  >
                    <item.icon size={18} className="shrink-0 text-muted" />
                    <span className="flex-1">{item.label}</span>
                    {typeof item.count === 'number' && (
                      <span className="tnum text-[13px] text-muted">{item.count}</span>
                    )}
                  </Link>
                ))}
                <button
                  type="button"
                  onClick={() => document.getElementById('d-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-medium text-fg transition-colors hover:bg-surface2"
                >
                  <Shield size={18} className="shrink-0 text-muted" />
                  <span className="flex-1">Settings</span>
                </button>
                <Link
                  to="/about"
                  className="flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-fg transition-colors hover:bg-surface2"
                >
                  <Info size={18} className="shrink-0 text-muted" />
                  <span className="flex-1">About</span>
                </Link>
                {isAdmin && (
                  <Link
                    to="/admin"
                    className="flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-fg transition-colors hover:bg-surface2"
                  >
                    <Shield size={18} className="shrink-0 text-muted" />
                    <span className="flex-1">Admin</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={async () => { await signOut(); nav('/login', { replace: true }); }}
                  className="mt-1 flex h-11 w-full items-center gap-3 rounded-xl border-t border-edge px-3 text-left text-[15px] font-medium text-danger transition-colors hover:bg-danger/10"
                >
                  <LogOut size={18} className="shrink-0" />
                  <span className="flex-1">Log out</span>
                </button>
              </nav>
            </aside>

            {/* Right column: balance card + grouped settings lists */}
            <div className="min-w-0 space-y-6">
              {/* Wallet — same card as mobile: green gradient, background wallet
                  icon, eye button and the four actions. Never wider than 560px. */}
              <div
                className="relative w-full max-w-[560px] overflow-hidden rounded-[20px] p-4 text-onbrand shadow-lift"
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
                    className="grid h-8 w-8 place-items-center rounded-full bg-onbrand/15 text-onbrand transition-colors hover:bg-onbrand/25"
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
                    className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-onink text-[11.5px] font-semibold transition-transform duration-200 hover:-translate-y-0.5"
                    style={{ color: 'rgb(var(--brand-ink))' }}
                  >
                    <ArrowDownToLine size={13} /> Deposit
                  </button>
                  <button
                    type="button"
                    onClick={() => setWalletSheet('send')}
                    aria-label="Send money"
                    className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-onbrand/15 text-[11.5px] font-semibold text-onbrand transition-colors hover:bg-onbrand/25"
                  >
                    <Send size={13} /> Send
                  </button>
                  <button
                    type="button"
                    onClick={() => setWalletSheet('withdraw')}
                    aria-label="Withdraw money"
                    className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-onbrand/15 text-[11.5px] font-semibold text-onbrand transition-colors hover:bg-onbrand/25"
                  >
                    <ArrowUpFromLine size={13} /> Withdraw
                  </button>
                  <Link
                    to="/wallet"
                    aria-label="Wallet history"
                    title="History"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-onbrand/15 text-onbrand transition-colors hover:bg-onbrand/25"
                  >
                    <History size={16} />
                  </Link>
                </div>
              </div>

              {/* Account details */}
              <section className="d-card overflow-hidden">
                <div className="flex items-center justify-between px-6 py-4">
                  <h2 className="text-[15px] font-semibold text-fg">Account details</h2>
                  <Link to="/profile/edit" className="text-[15px] font-semibold text-accent hover:opacity-80">Edit</Link>
                </div>
                <dl className="divide-y divide-edge border-t border-edge">
                  {detailRows.map((d) => (
                    <div key={d.label} className="flex items-center justify-between gap-6 px-6 py-3.5">
                      <dt className="text-[15px] text-muted">{d.label}</dt>
                      <dd className="min-w-0 truncate text-[15px] font-medium text-fg">{d.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              {/* Telegram account */}
              <section className="d-card px-6 py-4">
                <h2 className="text-[15px] font-semibold text-fg">Telegram account</h2>
                {tgLink ? (
                  <div className="mt-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-medium text-fg">@{tgLink.display_name || tgLink.external_id}</p>
                      <p className="mt-0.5 text-[13px] text-muted">Telegram id {tgLink.external_id}</p>
                    </div>
                    <button
                      type="button"
                      onClick={doUnlinkTelegram}
                      disabled={tgBusy}
                      className="d-btn d-btn-ghost h-10 shrink-0 px-5 text-[14px] text-danger disabled:opacity-50"
                    >
                      {tgBusy ? 'Working…' : 'Unlink'}
                    </button>
                  </div>
                ) : (
                  <div className="mt-3">
                    <p className="text-[13px] leading-snug text-muted">
                      Add your Telegram username, then confirm in the MelaSeek bot.
                    </p>
                    <div className="mt-3 flex items-center gap-2">
                      <input
                        type="text"
                        value={tgUsername}
                        onChange={(e) => setTgUsername(e.target.value)}
                        placeholder="@username"
                        aria-label="Telegram username"
                        className="h-11 w-[240px] rounded-full bg-surface2 px-4 text-[15px] text-fg outline-none ring-1 ring-transparent placeholder:text-faint focus:ring-accent/40"
                      />
                      <button
                        type="button"
                        onClick={beginTelegramLink}
                        disabled={tgBusy || !tgUsername.trim()}
                        className="d-btn d-btn-primary h-11 px-5 text-[14px] disabled:opacity-50"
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
                          className="d-btn d-btn-ghost h-11 px-5 text-[14px]"
                        >
                          Open @{TELEGRAM_BOT_USERNAME}
                        </button>
                      )}
                    </div>
                    {tgStatus && tgStatus !== 'used' && (
                      <p className="mt-2 text-[13px] text-muted">
                        {tgStatus === 'pending' && 'Waiting for you to open the bot…'}
                        {tgStatus === 'opened' && 'Waiting for Confirm in Telegram…'}
                      </p>
                    )}
                    {tgError && <p className="mt-2 break-words text-[13px] text-danger">{tgError}</p>}
                  </div>
                )}
              </section>

              {/* Settings: appearance + online status */}
              <section id="d-settings" className="d-card scroll-mt-24 overflow-hidden">
                <h2 className="px-6 pb-1 pt-4 text-[15px] font-semibold text-fg">Settings</h2>
                <div className="flex items-center justify-between gap-6 px-6 py-4">
                  <div>
                    <p className="text-[15px] font-medium text-fg">Appearance</p>
                    <p className="mt-0.5 text-[13px] text-muted">{choice === 'dark' ? 'Dark' : 'Light'}</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-full bg-surface2 p-1">
                    {([{ key: 'light', label: 'Light', icon: Sun }, { key: 'dark', label: 'Dark', icon: Moon }] as const).map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setTheme(m.key as ThemeChoice)}
                        aria-pressed={choice === m.key}
                        className={cn(
                          'inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[14px] font-medium transition-colors',
                          choice === m.key ? 'bg-surface text-fg shadow-[0_1px_3px_rgba(0,0,0,0.08)]' : 'text-muted hover:text-fg'
                        )}
                      >
                        <m.icon size={14} /> {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-6 border-t border-edge px-6 py-4">
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-fg">Online status</p>
                    <p className="mt-0.5 text-[13px] leading-snug text-muted">
                      {onlineOn ? 'Others see when you are online.' : 'Others only see "last seen recently".'}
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
                      'relative h-8 w-[52px] shrink-0 rounded-full transition-colors disabled:opacity-50',
                      onlineOn ? 'bg-accent' : 'bg-surface3'
                    )}
                  >
                    <span
                      className={cn(
                        'absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)] transition-transform',
                        onlineOn ? 'translate-x-5' : 'translate-x-0'
                      )}
                    />
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>

      {/* ================= MOBILE + TABLET VIEW (unchanged) ================= */}
      <div className="desk:hidden">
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
