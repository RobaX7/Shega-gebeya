import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  BellOff, Camera, Check, Copy, Flag, Loader2, LogOut, MessageCircle, Search,
  ShieldOff, Tag, UserPlus, X, AtSign, ChevronRight, AlertCircle, MoreHorizontal,
} from 'lucide-react';
import { Screen, TopBar } from '@/components/ui/Screen';
import Avatar from '@/components/ui/Avatar';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import Skeleton from '@/components/ui/Skeleton';
import Sheet from '@/components/ui/Sheet';
import ExpandableBio from '@/components/ui/ExpandableBio';
import ImageCropper from '@/components/ui/ImageCropper';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { isVerifiedUser, resolveAvatar } from '@/lib/chat';
import { resolveAvatarSources } from '@/lib/profile';
import { formatMemberId } from '@/lib/utils';
import { hapticSuccess, hapticTap } from '@/lib/haptics';
import { uploadBlobToR2 } from '@/lib/imageUpload';
import { validateImageFile } from '@/lib/image';

interface Member {
  id: string;
  full_name: string | null;
  username: string | null;
  member_id: string | null;
  avatar_url: string | null;
  is_verified?: boolean;
  role: string;
}

interface Details {
  id: string;
  kind: 'direct' | 'group' | 'channel';
  title: string | null;
  description: string | null;
  handle: string | null;
  avatar_url: string | null;
  owner_id: string | null;
  buyer_id: string | null;
  seller_id: string | null;
  my_role: string | null;
  can_manage: boolean;
  member_count: number;
  members: Member[];
  other: {
    id: string;
    full_name: string | null;
    username: string | null;
    member_id: string | null;
    bio: string | null;
    avatar_url: string | null;
    is_verified?: boolean;
  } | null;
}

/**
 * One details screen for the three chat kinds.
 *
 * Private: the person's profile and safety actions.
 * Group: description, roster, add/remove members, leave — owner/admin only.
 * Channel: handle, description, subscribers, leave.
 *
 * The photo pipeline is the same circular crop + WebP upload as the profile.
 * Every management action is also checked by the database
 * (`can_manage_conversation`), not just hidden in the UI.
 */
export default function ChatDetails() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();

  const [details, setDetails] = useState<Details | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [avatarFallback, setAvatarFallback] = useState<string | null>(null);
  const [memberAvatars, setMemberAvatars] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [viewer, setViewer] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Member[]>([]);
  const [searching, setSearching] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const { data, error: rpcError } = await supabase.rpc('get_chat_details', { p_conversation: id });
    const res = data as (Details & { error?: string }) | null;
    if (rpcError || !res || res.error) {
      setError(rpcError?.message || res?.error || 'Could not load this chat');
      setLoading(false);
      return;
    }
    setDetails(res);
    setName(res.title || '');
    setDescription(res.description || '');
    // A direct chat has no room photo: the profile photo is the person's own
    // picture. `avatar_url` already carries it, but read `other` first so an
    // older deployment returns the right photo too.
    const photo =
      res.kind === 'direct' ? res.other?.avatar_url ?? res.avatar_url : res.avatar_url;
    const sources = await resolveAvatarSources(photo);
    setAvatar(sources.src);
    setAvatarFallback(sources.fallbackSrc);
    setLoading(false);

    const urls: Record<string, string> = {};
    await Promise.all((res.members || []).map(async (m) => {
      const url = await resolveAvatar(m.avatar_url);
      if (url) urls[m.id] = url;
    }));
    setMemberAvatars(urls);

    if (res.kind === 'direct' && res.other?.id) {
      // "Unblock" only when I am the blocker. A row where they blocked me, or
      // an empty RLS read, must never look like my own block.
      const { data: blockState } = await supabase.rpc('get_block_state', { p_user: res.other.id });
      setBlocked((blockState as { i_blocked?: boolean } | null)?.i_blocked === true);
    }
  }, [id, user?.id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!addOpen) return;
    const q = query.trim();
    if (q.length < 2) { setResults([]); return; }
    let alive = true;
    setSearching(true);
    const t = window.setTimeout(async () => {
      const { data } = await supabase.rpc('search_users', { p_query: q });
      if (!alive) return;
      const rows = (data as { users?: Member[] } | null)?.users ?? [];
      setResults(rows);
      setSearching(false);
    }, 300);
    return () => { alive = false; window.clearTimeout(t); };
  }, [query, addOpen]);

  const copy = (value?: string | null) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    hapticTap();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const saveEdit = async () => {
    if (!details) return;
    setBusy('edit');
    const { data, error: rpcError } = await supabase.rpc('update_chat_details', {
      p_conversation: details.id,
      p_title: name.trim(),
      p_description: description.trim() || null
    });
    setBusy(null);
    const res = data as { error?: string } | null;
    if (rpcError || res?.error) return push(rpcError?.message || res?.error || 'Could not save', 'error');
    push('Details updated', 'success');
    setEditOpen(false);
    load();
  };

  const savePhoto = async ({ full }: { full: Blob }) => {
    if (!details || !user) return;
    setBusy('photo');
    try {
      const { fileKey: key } = await uploadBlobToR2(full, `${user.id}/rooms/${Date.now()}-photo.webp`, 'image/webp');
      const { data, error: rpcError } = await supabase.rpc('update_chat_details', {
        p_conversation: details.id,
        p_avatar_key: key
      });
      const res = data as { error?: string } | null;
      if (rpcError || res?.error) throw new Error(rpcError?.message || res?.error);
      setCropFile(null);
      await load();
      hapticSuccess();
      push('Photo updated', 'success');
    } catch (e: any) {
      push(e?.message || 'Could not update the photo', 'error');
    } finally {
      setBusy(null);
    }
  };

  const addMember = async (person: Member) => {
    if (!details) return;
    setBusy(person.id);
    const { data, error: rpcError } = await supabase.rpc('add_conversation_members', {
      p_conversation: details.id,
      p_user_ids: [person.id]
    });
    setBusy(null);
    const res = data as { error?: string } | null;
    if (rpcError || res?.error) return push(rpcError?.message || res?.error || 'Could not add', 'error');
    push(`${person.full_name || 'Member'} added`, 'success');
    setAddOpen(false);
    setQuery('');
    load();
  };

  const removeMember = async (person: Member) => {
    if (!details) return;
    setBusy(person.id);
    const { data, error: rpcError } = await supabase.rpc('remove_conversation_member', {
      p_conversation: details.id,
      p_user: person.id
    });
    setBusy(null);
    const res = data as { error?: string } | null;
    if (rpcError || res?.error) return push(rpcError?.message || res?.error || 'Could not remove', 'error');
    push('Member removed', 'success');
    load();
  };

  const mute = async () => {
    if (!details) return;
    setBusy('mute');
    const { error: prefError } = await supabase.rpc('set_chat_pref', {
      p_conversation: details.id,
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
    if (!details?.other) return;
    setBusy('block');
    const { error: rpcError } = await supabase.rpc(blocked ? 'unblock_user' : 'block_user', {
      p_user: details.other.id
    });
    setBusy(null);
    if (rpcError) return push(rpcError.message, 'error');
    setBlocked(!blocked);
    push(blocked ? 'Person unblocked' : 'Person blocked', 'success');
  };

  const report = async () => {
    if (!details?.other) return;
    setBusy('report');
    const { error: rpcError } = await supabase.rpc('report_user', {
      p_user: details.other.id,
      p_reason: 'Reported from chat details'
    });
    setBusy(null);
    if (rpcError) return push(rpcError.message, 'error');
    push('Thanks — our team will review this', 'success');
  };

  const leave = async () => {
    if (!details) return;
    setBusy('leave');
    const { data, error: rpcError } = await supabase.rpc('delete_conversation_for_me', {
      p_conversation: details.id
    });
    setBusy(null);
    const res = data as { error?: string } | null;
    if (rpcError || res?.error) return push(rpcError?.message || res?.error || 'Could not leave', 'error');
    hapticSuccess();
    push(details.kind === 'channel' ? 'You left the channel' : 'You left the group', 'success');
    nav('/deals', { replace: true });
  };

  if (loading) {
    return (
      <Screen>
        <TopBar title="Details" />
        <div className="mx-auto flex max-w-lg flex-col items-center px-5 pt-8">
          <Skeleton className="h-24 w-24 rounded-full" />
          <Skeleton className="mt-4 h-5 w-44" />
          <Skeleton className="mt-2 h-3.5 w-28" />
          <div className="mt-8 w-full space-y-2">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full rounded-[20px]" />)}
          </div>
        </div>
      </Screen>
    );
  }

  if (error || !details) {
    return (
      <Screen>
        <TopBar title="Details" />
        <div className="mx-auto max-w-sm px-6 pt-20 text-center">
          <AlertCircle size={26} className="mx-auto text-danger" />
          <p className="mt-3 text-[16px] font-semibold text-fg">Details unavailable</p>
          <p className="mt-1 text-[13px] text-muted">{error || 'This chat could not be found.'}</p>
          <button onClick={() => nav(-1)} className="press mt-5 h-11 rounded-full bg-surface2 px-6 text-[14px] font-semibold text-fg">
            Go back
          </button>
        </div>
      </Screen>
    );
  }

  const isDirect = details.kind === 'direct';
  const isChannel = details.kind === 'channel';
  const roomName = details.other?.full_name || details.title || (isChannel ? 'Channel' : 'Group');
  const other = details.other;
  const otherVerified =
    isDirect && (other?.is_verified ?? isVerifiedUser(other?.username));
  // A private profile photo belongs to that person: here it is view-only.
  const canChangePhoto = !isDirect && details.can_manage;

  return (
    <Screen>
      <TopBar title={isDirect ? 'Profile' : isChannel ? 'Channel info' : 'Group info'} />

      <div className="mx-auto w-full max-w-lg px-5 pb-12">
        <div className="flex flex-col items-center pt-2 text-center">
          <button
            type="button"
            onClick={() => {
              if (!isDirect && details.can_manage) fileRef.current?.click();
              else if (avatar) setViewer(avatar);
            }}
            className="press relative rounded-full"
            aria-label={canChangePhoto ? 'Change photo' : 'View photo'}
          >
            <Avatar src={avatar} fallbackSrc={avatarFallback} name={roomName} size={96} ring />
            {canChangePhoto && (
              <span className="absolute -bottom-0.5 -right-0.5 grid h-8 w-8 place-items-center rounded-full bg-solid text-onbrand ring-[3px] ring-canvas">
                {busy === 'photo' ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} strokeWidth={2.2} />}
              </span>
            )}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.currentTarget.value = '';
              if (!f) return;
              const invalid = validateImageFile(f);
              if (invalid) return push(invalid, 'error');
              setCropFile(f);
            }}
          />

          <h1 className="mt-3 flex max-w-full items-center justify-center gap-1.5 text-[22px] font-semibold tracking-tight text-fg">
            <span className="truncate">{roomName}</span>
            {otherVerified && (
              <span className="shrink-0"><VerifiedBadge size={20} /></span>
            )}
          </h1>

          {isDirect && other?.username && (
            <p className="mt-0.5 text-[13.5px] text-muted">@{other.username}</p>
          )}

          {isChannel && details.handle && (
            <button
              type="button"
              onClick={() => copy(`@${details.handle}`)}
              className="press mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-accent"
            >
              <AtSign size={13} />{details.handle}
            </button>
          )}

          {!isDirect && (
            <p className="mt-1 text-[12.5px] text-muted">
              {details.member_count} {isChannel
                ? details.member_count === 1 ? 'subscriber' : 'subscribers'
                : details.member_count === 1 ? 'member' : 'members'}
            </p>
          )}

          {isDirect && other?.member_id && (
            <button
              type="button"
              onClick={() => copy(other.member_id)}
              className="press mt-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-surface2 px-3 text-[12px] font-semibold text-fg"
            >
              <span className="tnum">ID {formatMemberId(other.member_id)}</span>
              {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} className="text-muted" />}
            </button>
          )}

          {(isDirect ? other?.bio : details.description) && (
            <ExpandableBio
              text={isDirect ? other?.bio : details.description}
              className="mt-3 max-w-[40ch] text-[13.5px] leading-relaxed text-muted"
            />
          )}
        </div>

        {/* -------- direct actions -------- */}
        {isDirect && other && (
          <>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => nav(`/chat/${details.id}`)}
                className="press flex h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-solid text-[14px] font-semibold text-onbrand"
              >
                <MessageCircle size={17} /> Message
              </button>
              <button
                type="button"
                onClick={() => nav(`/chat/${details.id}?offer=1`)}
                className="press flex h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-surface2 text-[14px] font-semibold text-fg"
              >
                <Tag size={16} /> Send offer
              </button>
            </div>

            <div className="card mt-4 overflow-hidden p-0">
              <Row icon={<BellOff size={17} />} label="Mute notifications" onClick={mute} busy={busy === 'mute'} />
              <Row icon={<ShieldOff size={17} />} label={blocked ? 'Unblock' : 'Block'} onClick={toggleBlock} busy={busy === 'block'} danger={!blocked} />
              <Row icon={<Flag size={17} />} label="Report" onClick={report} busy={busy === 'report'} danger last />
            </div>
          </>
        )}

        {/* -------- room management -------- */}
        {!isDirect && (
          <>
            {details.can_manage && (
              <div className="card mt-4 overflow-hidden p-0">
                <Row icon={<Camera size={17} />} label="Change photo" onClick={() => fileRef.current?.click()} />
                <Row
                  icon={<MoreHorizontal size={17} />}
                  label={isChannel ? 'Edit name and description' : 'Edit name and description'}
                  onClick={() => setEditOpen(true)}
                />
                {!isChannel && (
                  <Row icon={<UserPlus size={17} />} label="Add members" onClick={() => setAddOpen(true)} last />
                )}
                {isChannel && (
                  <Row icon={<BellOff size={17} />} label="Mute notifications" onClick={mute} busy={busy === 'mute'} last />
                )}
              </div>
            )}

            {isChannel && !details.can_manage && (
              <div className="card mt-4 overflow-hidden p-0">
                <Row icon={<BellOff size={17} />} label="Mute notifications" onClick={mute} busy={busy === 'mute'} last />
              </div>
            )}

            {!isChannel && (
              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between px-1">
                  <p className="text-[13px] font-semibold text-fg">
                    Members <span className="tnum font-normal text-muted">{details.members.length}</span>
                  </p>
                  {details.can_manage && (
                    <button
                      onClick={() => setAddOpen(true)}
                      className="press inline-flex items-center gap-1 text-[12.5px] font-semibold text-accent"
                    >
                      <UserPlus size={13} /> Add
                    </button>
                  )}
                </div>
                <div className="card overflow-hidden p-0">
                  {details.members.map((m, i) => (
                    <div
                      key={m.id}
                      className={`flex items-center gap-3 px-3 py-2.5 ${i !== details.members.length - 1 ? 'border-b border-hairline/[0.07]' : ''}`}
                    >
                      <button
                        onClick={() => nav(`/u/${m.id}`)}
                        className="press flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <Avatar src={memberAvatars[m.id]} name={m.full_name} size={40} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-[14px] font-semibold text-fg">{m.full_name || 'Member'}</span>
                            {m.role === 'owner' && (
                              <span className="shrink-0 rounded-full bg-accent/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-accent">Owner</span>
                            )}
                            {m.role === 'admin' && (
                              <span className="shrink-0 rounded-full bg-surface2 px-1.5 py-0.5 text-[9.5px] font-semibold text-muted">Admin</span>
                            )}
                            {m.id === user?.id && (
                              <span className="shrink-0 rounded-full bg-surface2 px-1.5 py-0.5 text-[9.5px] font-semibold text-muted">You</span>
                            )}
                          </span>
                          <span className="mt-0.5 block truncate text-[11.5px] text-muted">
                            {m.username ? `@${m.username}` : 'MelaSeek user'}
                          </span>
                        </span>
                      </button>
                      {details.can_manage && m.role !== 'owner' && m.id !== user?.id && (
                        <button
                          onClick={() => removeMember(m)}
                          disabled={busy === m.id}
                          aria-label={`Remove ${m.full_name || 'member'}`}
                          className="press grid h-8 w-8 shrink-0 place-items-center rounded-full text-faint"
                        >
                          {busy === m.id ? <Loader2 size={14} className="animate-spin" /> : <X size={15} />}
                        </button>
                      )}
                      {m.id !== user?.id && (
                        <ChevronRight size={14} className="shrink-0 text-faint" aria-hidden />
                      )}
                    </div>
                  ))}
                  {details.members.length === 0 && (
                    <p className="px-4 py-6 text-center text-[12.5px] text-muted">No members yet.</p>
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setLeaveOpen(true)}
              className="press mt-4 flex h-[46px] w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold text-danger"
            >
              <LogOut size={16} /> {isChannel ? 'Leave channel' : 'Leave group'}
            </button>
          </>
        )}
      </div>

      {/* edit name / description */}
      <Sheet open={editOpen} onClose={() => setEditOpen(false)} title={isChannel ? 'Edit channel' : 'Edit group'}>
        <label className="block">
          <span className="mb-1.5 block text-[12.5px] font-semibold text-fg">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} className="inp" maxLength={60} />
        </label>
        <label className="mt-4 block">
          <span className="mb-1.5 flex items-center justify-between text-[12.5px] font-semibold text-fg">
            Description
            <span className="tnum text-[11px] font-normal text-faint">{description.length}/500</span>
          </span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value.slice(0, 500))}
            rows={4}
            className="inp h-auto resize-none py-3 leading-relaxed"
            placeholder="What is this chat about?"
          />
        </label>
        <button
          onClick={saveEdit}
          disabled={busy === 'edit' || name.trim().length < 2}
          className="press mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-solid text-[14px] font-semibold text-onbrand disabled:opacity-50"
        >
          {busy === 'edit' && <Loader2 size={16} className="animate-spin" />}
          Save changes
        </button>
      </Sheet>

      {/* add members */}
      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Add members">
        <div className="relative">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, @username or email"
            className="inp pl-10"
          />
        </div>
        <div className="mt-3 max-h-[46vh] space-y-1 overflow-y-auto">
          {searching && <div className="flex justify-center py-6"><Loader2 size={18} className="animate-spin text-accent" /></div>}
          {!searching && query.trim().length >= 2 && results.length === 0 && (
            <p className="py-6 text-center text-[12.5px] text-muted">No one matches that search.</p>
          )}
          {results.map((p) => {
            const already = details.members.some((m) => m.id === p.id);
            return (
              <button
                key={p.id}
                disabled={already || busy === p.id}
                onClick={() => addMember(p)}
                className="press flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left disabled:opacity-50"
              >
                <Avatar src={memberAvatars[p.id]} name={p.full_name} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-fg">{p.full_name || 'MelaSeek user'}</span>
                  <span className="block truncate text-[11.5px] text-muted">{p.username ? `@${p.username}` : 'MelaSeek user'}</span>
                </span>
                {already ? <span className="text-[11.5px] text-muted">Added</span> : <UserPlus size={16} className="text-accent" />}
              </button>
            );
          })}
        </div>
      </Sheet>

      {/* leave confirm */}
      <Sheet open={leaveOpen} onClose={() => setLeaveOpen(false)} title={isChannel ? 'Leave channel?' : 'Leave group?'}>
        <p className="text-[13px] leading-relaxed text-muted">
          {isChannel
            ? 'You will stop receiving posts from this channel. You can join again later.'
            : 'You will stop receiving messages from this group. Other members keep the chat.'}
        </p>
        <div className="mt-4 flex gap-2">
          <button onClick={() => setLeaveOpen(false)} className="press h-12 flex-1 rounded-full bg-surface2 text-[14px] font-semibold text-fg">
            Stay
          </button>
          <button
            onClick={leave}
            disabled={busy === 'leave'}
            className="press flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-danger-solid text-[14px] font-semibold text-onink disabled:opacity-60"
          >
            {busy === 'leave' ? <Loader2 size={16} className="animate-spin" /> : null}
            {isChannel ? 'Leave' : 'Leave group'}
          </button>
        </div>
      </Sheet>

      {cropFile && (
        <ImageCropper
          file={cropFile}
          title={isChannel ? 'Channel photo' : 'Group photo'}
          outputSize={512}
          round
          onCancel={() => setCropFile(null)}
          onSave={savePhoto}
        />
      )}

      {viewer && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-scrim/90 p-4" onClick={() => setViewer(null)}>
          <button
            onClick={() => setViewer(null)}
            aria-label="Close"
            className="press absolute right-4 top-[calc(env(safe-area-inset-top)+1rem)] grid h-10 w-10 place-items-center rounded-full bg-surface/90 text-fg"
          >
            <X size={18} />
          </button>
          <img src={viewer} alt={roomName} className="max-h-full max-w-full rounded-[24px] object-contain" />
        </div>
      )}
    </Screen>
  );
}

function Row({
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
