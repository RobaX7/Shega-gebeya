import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  MessageCircle, Tag, BellOff, ShieldOff, Flag, Copy, Check, CheckCircle2,
  Loader2, X, AlertCircle
} from 'lucide-react';
import { Screen, TopBar } from '@/components/ui/Screen';
import Avatar from '@/components/ui/Avatar';
import Skeleton from '@/components/ui/Skeleton';
import ExpandableBio from '@/components/ui/ExpandableBio';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { resolveAvatarSources, useProfile } from '@/lib/profile';
import { isVerifiedUser } from '@/lib/chat';
import { formatMemberId } from '@/lib/utils';
import { hapticSuccess, hapticTap } from '@/lib/haptics';


/**
 * The public profile other people see. Only avatar, display name, username,
 * member ID and bio — never email, wallet or role. The data comes from the
 * `get_public_profile` RPC, which does not even return those columns.
 */
export default function UserProfile() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();

  // Same shared source of truth as the chat header and the inbox.
  const { profile: person, loading, error, retry } = useProfile(id);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [avatarFallback, setAvatarFallback] = useState<string | null>(null);
  const [viewer, setViewer] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (!person?.avatar_url) return;
    let alive = true;
    void resolveAvatarSources(person.avatar_url).then(({ src, fallbackSrc }) => {
      if (!alive) return;
      if (src) setAvatar(src);
      if (fallbackSrc) setAvatarFallback(fallbackSrc);
    });
    return () => {
      alive = false;
    };
  }, [person?.avatar_url]);

  // "Unblock" only when *I* blocked them. Never because they blocked me, and
  // never because an RLS-empty read looked like a row.
  useEffect(() => {
    if (!id) return;
    let alive = true;
    void supabase.rpc('get_block_state', { p_user: id }).then(({ data }) => {
      if (!alive) return;
      const res = data as { i_blocked?: boolean } | null;
      setBlocked(res?.i_blocked === true);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  const copyId = () => {
    if (!person?.member_id) return;
    navigator.clipboard?.writeText(person.member_id).catch(() => {});
    hapticTap();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const openChat = async (withOffer = false) => {
    if (!person) return;
    setBusy(withOffer ? 'offer' : 'message');
    const { data, error: rpcError } = await supabase.rpc('start_direct_conversation', { p_user: person.id });
    setBusy(null);
    const res = data as { error?: string; conversation_id?: string; id?: string } | string | null;
    if (rpcError) return push(rpcError.message, 'error');
    if (res && typeof res === 'object' && res.error) return push(res.error, 'error');
    const conversationId = typeof res === 'string' ? res : res?.conversation_id || res?.id;
    if (!conversationId) return push('Could not open that chat', 'error');
    nav(`/chat/${conversationId}${withOffer ? '?offer=1' : ''}`);
  };

  const mute = async () => {
    if (!person) return;
    setBusy('mute');
    const { data } = await supabase.rpc('start_direct_conversation', { p_user: person.id });
    const res = data as { conversation_id?: string; id?: string } | string | null;
    const conversationId = typeof res === 'string' ? res : res?.conversation_id || res?.id;
    if (!conversationId) { setBusy(null); return push('Could not mute this person', 'error'); }
    const { error: prefError } = await supabase.rpc('set_chat_pref', {
      p_conversation: conversationId,
      p_pinned: null,
      p_muted: true,
      p_archived: null,
      p_visible: null
    });
    setBusy(null);
    if (prefError) return push(prefError.message, 'error');
    push('Notifications muted', 'success');
  };

  const toggleBlock = async () => {
    if (!person) return;
    setBusy('block');
    const fn = blocked ? 'unblock_user' : 'block_user';
    const { error: rpcError } = await supabase.rpc(fn, { p_user: person.id });
    setBusy(null);
    if (rpcError) return push(rpcError.message, 'error');
    setBlocked(!blocked);
    hapticSuccess();
    push(blocked ? 'Person unblocked' : 'Person blocked', 'success');
  };

  const report = async () => {
    if (!person) return;
    setBusy('report');
    const { error: rpcError } = await supabase.rpc('report_user', {
      p_user: person.id,
      p_reason: 'Reported from profile'
    });
    setBusy(null);
    if (rpcError) return push(rpcError.message, 'error');
    push('Thanks — our team will review this', 'success');
  };

  if (loading && !person) {
    return (
      <Screen>
        <TopBar title="Profile" />
        <div className="mx-auto flex max-w-lg flex-col items-center px-5 pt-8">
          <Skeleton className="h-24 w-24 rounded-full" />
          <Skeleton className="mt-4 h-5 w-40" />
          <Skeleton className="mt-2 h-3.5 w-24" />
          <div className="mt-8 w-full space-y-2">
            <Skeleton className="h-12 w-full rounded-[16px]" />
            <Skeleton className="h-12 w-full rounded-[16px]" />
          </div>
        </div>
      </Screen>
    );
  }

  if (person?.is_deleted) {
    return (
      <Screen>
        <TopBar title="Profile" />
        <div className="mx-auto max-w-sm px-6 pt-20 text-center">
          <AlertCircle size={26} className="mx-auto text-muted" />
          <p className="mt-3 text-[16px] font-semibold text-fg">Deleted account</p>
          <p className="mt-1 text-[13px] text-muted">This account no longer exists.</p>
          <button
            onClick={() => nav(-1)}
            className="press mt-5 h-11 rounded-full bg-surface2 px-6 text-[14px] font-semibold text-fg"
          >
            Go back
          </button>
        </div>
      </Screen>
    );
  }

  if (error || !person) {
    return (
      <Screen>
        <TopBar title="Profile" />
        <div className="mx-auto max-w-sm px-6 pt-20 text-center">
          <AlertCircle size={26} className="mx-auto text-danger" />
          <p className="mt-3 text-[16px] font-semibold text-fg">Profile unavailable</p>
          <p className="mt-1 text-[13px] text-muted">
            {error || 'That account could not be found.'}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2">
            <button
              onClick={() => retry()}
              className="press h-11 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand"
            >
              Retry
            </button>
            <button
              onClick={() => nav(-1)}
              className="press h-11 rounded-full bg-surface2 px-6 text-[14px] font-semibold text-fg"
            >
              Go back
            </button>
          </div>
        </div>
      </Screen>
    );
  }

  const name = person.full_name || 'MelaSeek user';
  // Server flag first; the official usernames still verify on deployments
  // whose payload predates the column.
  const verified = person.is_verified ?? isVerifiedUser(person.username);

  return (
    <Screen>
      <div className="desk:hidden"><TopBar title="Profile" /></div>
      <div className="mx-auto w-full max-w-lg px-5 pb-10 desk:max-w-[760px] desk:px-6 desk:pt-8 desk:pb-16">
        {/* Identity is centred on the screen's axis: photo, name, handle, ID
            and bio all share the same centre line. The name gets an invisible
            spacer the same size as the badge so the *text* stays on that axis
            instead of being pushed left by the badge. */}
        <div className="flex flex-col items-center pt-2 text-center">
          <button
            type="button"
            onClick={() => avatar && setViewer(true)}
            className="press rounded-full"
            aria-label="View profile picture"
          >
            <Avatar src={avatar} fallbackSrc={avatarFallback} name={name} size={92} ring />
          </button>

          <h1 className="mt-3 flex max-w-full min-w-0 items-center justify-center gap-1.5 text-[21px] font-semibold leading-tight tracking-tight text-fg">
            {verified && (
              <span aria-hidden="true" className="h-5 w-5 shrink-0" />
            )}
            <span className="truncate">{name}</span>
            {verified && <VerifiedBadge size={20} />}
          </h1>

          {person.username && (
            <p className="mt-1 max-w-full truncate text-[13.5px] text-muted">@{person.username}</p>
          )}

          {person.member_id && (
            <button
              type="button"
              onClick={copyId}
              className="press mt-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-surface2 px-3 text-[12px] font-semibold text-fg"
              aria-label="Copy member ID"
            >
              <span className="tnum">ID {formatMemberId(person.member_id)}</span>
              {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} className="text-muted" />}
            </button>
          )}
        </div>

        {person.bio && (
          <ExpandableBio
            text={person.bio}
            className="mt-4 text-center text-[13.5px] leading-relaxed text-muted"
          />
        )}

        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={() => openChat(false)}
            disabled={!!busy || person.id === user?.id}
            className="press flex h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-solid text-[14px] font-semibold text-onbrand disabled:opacity-50"
          >
            {busy === 'message' ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={17} />}
            Message
          </button>
          <button
            type="button"
            onClick={() => openChat(true)}
            disabled={!!busy || person.id === user?.id}
            className="press flex h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-surface2 text-[14px] font-semibold text-fg disabled:opacity-50"
          >
            {busy === 'offer' ? <Loader2 size={16} className="animate-spin" /> : <Tag size={16} />}
            Make an offer
          </button>
        </div>

        <div className="card mt-4 overflow-hidden p-0">
          <SafetyRow
            icon={<BellOff size={17} />}
            label="Mute notifications"
            onClick={mute}
            busy={busy === 'mute'}
          />
          <SafetyRow
            icon={<ShieldOff size={17} />}
            label={blocked ? 'Unblock' : 'Block'}
            onClick={toggleBlock}
            busy={busy === 'block'}
            danger={!blocked}
          />
          <SafetyRow
            icon={<Flag size={17} />}
            label="Report"
            onClick={report}
            busy={busy === 'report'}
            danger
            last
          />
        </div>

        {blocked && (
          <p className="mt-3 flex items-center justify-center gap-1.5 text-[12px] text-muted">
            <CheckCircle2 size={13} className="text-ok" /> You blocked this person
          </p>
        )}
      </div>

      {viewer && avatar && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-scrim/90 p-4" onClick={() => setViewer(false)}>
          <button
            type="button"
            onClick={() => setViewer(false)}
            className="press absolute right-4 top-[calc(env(safe-area-inset-top)+1rem)] grid h-10 w-10 place-items-center rounded-full bg-surface/90 text-fg"
            aria-label="Close"
          >
            <X size={18} />
          </button>
          <img src={avatar} alt={name} className="max-h-full max-w-full rounded-[24px] object-contain" />
        </div>
      )}
    </Screen>
  );
}

function SafetyRow({
  icon, label, onClick, busy, danger, last
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  busy?: boolean;
  danger?: boolean;
  last?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={`press flex w-full items-center gap-3 px-4 py-3.5 text-left disabled:opacity-50 ${
        last ? '' : 'border-b border-hairline/[0.07]'
      } ${danger ? 'text-danger' : 'text-fg'}`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="flex-1 text-[14.5px] font-medium">{label}</span>
      {busy && <Loader2 size={15} className="animate-spin" />}
    </button>
  );
}
