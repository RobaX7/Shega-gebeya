import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search, MessageSquare, PenSquare, Users, Megaphone, X,
  Pin, PinOff, BellOff, Bell, CheckCheck, Archive, ArchiveRestore,
  Trash2, LogOut, ChevronLeft, Loader2, Tag,
} from 'lucide-react';
import { markDealsPromoSeen } from '@/lib/dealsPromo';
import NewChatSheet from '@/components/chat/NewChatSheet';
import ChatRoom from '@/pages/ChatRoom';
import Avatar from '@/components/ui/Avatar';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import Skeleton from '@/components/ui/Skeleton';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { isVerifiedUser, timeAgo } from '@/lib/chat';
import useNow from '@/lib/useNow';
import { getCachedProfile, loadProfiles, primeProfiles, resolveAvatarSources } from '@/lib/profile';
import { hapticTap } from '@/lib/haptics';
import { cachedInbox, saveInbox } from '@/lib/chatCache';

type Scope = 'all' | 'unread' | 'groups' | 'channels';

interface Conversation {
  conversation_id: string;
  kind: 'direct' | 'group' | 'channel';
  title: string | null;
  avatar_url: string | null;
  owner_id: string | null;
  buyer_id: string | null;
  seller_id: string | null;
  other_user_id: string | null;
  other_user_name: string | null;
  other_username: string | null;
  other_user_avatar: string | null;
  last_message: string | null;
  last_sender_id: string | null;
  /** Whether the recipient opened my last message — filled in client-side. */
  last_is_read?: boolean | null;
  /** When they opened it (null until the read_at migration is applied). */
  last_read_at?: string | null;
  last_message_at: string | null;
  unread_count: number;
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  visible: boolean;
}

const TABS: Array<{ key: Scope; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'groups', label: 'Groups' },
  { key: 'channels', label: 'Channels' },
];

const inboxTime = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
};

const displayName = (c: Conversation) =>
  c.kind === 'direct'
    ? c.other_user_name || (c.other_username ? `@${c.other_username}` : 'MelaSeek user')
    : c.title || (c.kind === 'channel' ? 'Channel' : 'Group');

/**
 * The row preview, in Instagram/TikTok language.
 *
 * - my own last message: the receipt, never the words ("Sent just now" →
 *   "Seen just now"). A room has many readers, so a room only ever says Sent.
 * - their messages, unread: the exact message when one just arrived, then the
 *   count — "2 New messages" — capped at "4+ New messages".
 * - already read: the ordinary snippet.
 */
const previewLine = (chat: Conversation, now: number, me?: string) => {
  const mine = !!me && chat.last_sender_id === me && !!chat.last_message;
  if (mine) {
    const seen = chat.kind === 'direct' && !!chat.last_is_read;
    // Measure the read when we know it; the send time is only the fallback.
    const at = seen ? chat.last_read_at || chat.last_message_at : chat.last_message_at;
    return `${seen ? 'Seen' : 'Sent'} ${timeAgo(at, now)}`;
  }
  if (chat.unread_count >= 4) return '4+ New messages';
  if (chat.unread_count >= 2) return `${chat.unread_count} New messages`;
  return chat.last_message || (chat.kind === 'direct' ? 'Say hello' : 'No messages yet');
};

export default function DealsInbox() {
  const { user } = useAuth();
  const nav = useNavigate();
  const { push } = useToast();

  const [selectedId, setSelectedId] = useState<string | null>(() => {
    try { return new URLSearchParams(window.location.search).get('chat'); } catch { return null; }
  });
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const [offerIntent, setOfferIntent] = useState<boolean>(() => {
    try { return new URLSearchParams(window.location.search).get('new') === 'deal'; } catch { return false; }
  });

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (selectedId) url.searchParams.set('chat', selectedId);
      else url.searchParams.delete('chat');
      url.searchParams.delete('new');
      window.history.replaceState({}, '', url);
    } catch { /* ignore */ }
  }, [selectedId]);

  // Opening Deals uses up the one-time "New" badge.
  useEffect(() => { markDealsPromoSeen(); }, []);

  // The list paints from the device cache on the first frame; the server
  // refreshes it in the background without a skeleton.
  const [conversations, setConversations] = useState<Conversation[]>(
    () => cachedInbox<Conversation[]>(user?.id ?? '') ?? []
  );
  const [loading, setLoading] = useState(() => !cachedInbox<Conversation[]>(user?.id ?? ''));
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [archivedView, setArchivedView] = useState(false);
  const [avatarUrls, setAvatarUrls] = useState<Record<string, string>>({});
  const [sheetOpen, setSheetOpen] = useState<boolean>(offerIntent);
  const [actionChat, setActionChat] = useState<Conversation | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  // Rows say "Sent 3 min ago" / "Seen just now", so the list needs a clock.
  const now = useNow();

  const reloadTimer = useRef<number | null>(null);
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);

  const scopeIndex = TABS.findIndex((t) => t.key === scope);

  const changeScope = (next: Scope) => {
    if (next === scope) return;
    hapticTap();
    setScope(next);
  };

  const resolveAvatars = useCallback(async (rows: Conversation[]) => {
    const urls: Record<string, string> = {};
    await Promise.all(
      rows.map(async (c) => {
        const { src } = await resolveAvatarSources(
          c.kind === 'direct' ? c.other_user_avatar : c.avatar_url
        );
        if (src) urls[c.conversation_id] = src;
      })
    );
    setAvatarUrls((prev) => ({ ...prev, ...urls }));
  }, []);

  /** Fallback used only when the inbox RPC has not been deployed yet. */
  const loadFallback = useCallback(async () => {
    if (!user) return [] as Conversation[];
    const { data } = await supabase
      .from('conversations')
      .select('*')
      .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id},owner_id.eq.${user.id}`)
      .order('last_message_at', { ascending: false });

    const { data: memberships } = await supabase
      .from('conversation_members')
      .select('conversation_id, unread_count')
      .eq('user_id', user.id);

    const memRows = (memberships || []) as Array<{ conversation_id: string; unread_count: number | null }>;
    const map = new Map<string, Record<string, any>>();
    for (const row of ((data || []) as Array<Record<string, any>>)) map.set(row.id as string, row);

    if (memRows.length) {
      const missing = memRows.map((m) => m.conversation_id).filter((id) => !map.has(id));
      if (missing.length) {
        const { data: rooms } = await supabase.from('conversations').select('*').in('id', missing);
        for (const row of ((rooms || []) as Array<Record<string, any>>)) map.set(row.id as string, row);
      }
    }

    const convRows = [...map.values()];
    const ids = convRows.map((c) => c.id as string);
    const otherIds = [
      ...new Set(
        convRows
          .filter((c) => ((c.kind as string) || 'direct') === 'direct')
          .map((c) => (c.buyer_id === user.id ? c.seller_id : c.buyer_id))
          .filter((x): x is string => !!x)
      ),
    ];

    const { data: msgs } = ids.length
      ? await supabase
          .from('messages')
          .select('conversation_id, content, created_at, sender_id, is_read, read_at')
          .in('conversation_id', ids)
          .order('created_at', { ascending: false })
      : { data: [] as Array<Record<string, string>> };

    // Same shared source of truth as every other screen.
    await loadProfiles(otherIds);

    const last = new Map<string, { content: string; created_at: string; sender_id: string; is_read?: boolean | null; read_at?: string | null }>();
    for (const m of ((msgs || []) as Array<{ conversation_id: string; content: string; created_at: string; sender_id: string; is_read?: boolean | null; read_at?: string | null }>)) {
      if (!last.has(m.conversation_id)) last.set(m.conversation_id, m);
    }

    return convRows
      .map((c) => {
        const kind = ((c.kind as string) || 'direct') as Conversation['kind'];
        const otherId = kind === 'direct' ? (c.buyer_id === user.id ? c.seller_id : c.buyer_id) : null;
        const p = getCachedProfile(otherId);
        const m = last.get(c.id as string);
        const mem = memRows.find((x) => x.conversation_id === c.id);
        return {
          conversation_id: c.id as string,
          kind,
          title: (c.title as string) ?? null,
          avatar_url: (c.avatar_url as string) ?? null,
          owner_id: (c.owner_id as string) ?? null,
          buyer_id: (c.buyer_id as string) ?? null,
          seller_id: (c.seller_id as string) ?? null,
          other_user_id: (otherId as string) ?? null,
          other_user_name:
            (p?.full_name as string | undefined) ??
            ((c.buyer_id === user.id ? c.seller_name : c.buyer_name) as string | null) ??
            null,
          other_username: (p?.username as string) ?? null,
          other_user_avatar:
            (p?.avatar_url as string | undefined) ??
            ((c.buyer_id === user.id ? c.seller_avatar_url : c.buyer_avatar_url) as string | null) ??
            null,
          last_message: m?.content ?? null,
          last_sender_id: m?.sender_id ?? null,
          last_is_read: m?.is_read ?? null,
          last_read_at: m?.read_at ?? null,
          last_message_at: (c.last_message_at as string) || m?.created_at || null,
          unread_count:
            kind === 'direct'
              ? ((c.buyer_id === user.id ? c.buyer_unread : c.seller_unread) as number) || 0
              : mem?.unread_count || 0,
          pinned: false,
          muted: false,
          archived: false,
          visible: true,
        } satisfies Conversation;
      })
      .sort((a, b) => new Date(b.last_message_at || 0).getTime() - new Date(a.last_message_at || 0).getTime());
  }, [user]);

  const loadConversations = useCallback(async () => {
    if (!user) return;
    const { data, error } = await supabase.rpc('get_deals_inbox');
    const payload = data as { conversations?: Conversation[]; error?: string } | null;

    let rows: Conversation[];
    if (!error && payload && Array.isArray(payload.conversations)) {
      rows = payload.conversations;
    } else {
      rows = await loadFallback();
    }

    // The inbox RPC predates read receipts, so fill in the one bit it cannot
    // know: did the other side open my last message? Without it the row can
    // only say "Sent" forever.
    const needRead = rows
      .filter((r) => r.last_sender_id === user.id && r.last_is_read === undefined)
      .map((r) => r.conversation_id);
    if (needRead.length) {
      const { data: lastRows } = await supabase
        .from('messages')
        .select('conversation_id, is_read, read_at, created_at')
        .in('conversation_id', needRead)
        .order('created_at', { ascending: false })
        .limit(needRead.length * 10);
      const seen = new Map<string, { read: boolean; readAt: string | null }>();
      for (const m of ((lastRows || []) as Array<{ conversation_id: string; is_read: boolean | null; read_at?: string | null }>)) {
        if (!seen.has(m.conversation_id)) {
          seen.set(m.conversation_id, { read: !!m.is_read, readAt: m.read_at ?? null });
        }
      }
      if (seen.size) {
        rows = rows.map((r) => {
          const hit = seen.get(r.conversation_id);
          return hit ? { ...r, last_is_read: hit.read, last_read_at: hit.readAt } : r;
        });
      }
    }

    rows.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.last_message_at || 0).getTime() - new Date(a.last_message_at || 0).getTime();
    });

    // The inbox already has the real name and picture (its RPC is SECURITY
    // DEFINER). Seed the one shared cache with it, so the chat header and the
    // profile page open with the right person instantly.
    primeProfiles(
      rows
        .filter((c) => c.kind === 'direct' && !!c.other_user_id)
        .map((c) => ({
          id: c.other_user_id as string,
          full_name: c.other_user_name,
          username: c.other_username,
          avatar_url: c.other_user_avatar,
        }))
    );

    setConversations(rows);
    setLoading(false);
    saveInbox(user.id, rows);
    resolveAvatars(rows);
  }, [user, loadFallback, resolveAvatars]);

  const scheduleReload = useCallback(() => {
    if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
    reloadTimer.current = window.setTimeout(() => loadConversations(), 350);
  }, [loadConversations]);

  useEffect(() => {
    if (!user) return;
    // Only a device that has never opened the inbox shows the skeleton.
    if (!cachedInbox<Conversation[]>(user.id)) setLoading(true);
    void loadConversations();

    // A return from another app refreshes the rows in place.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadConversations();
    };
    document.addEventListener('visibilitychange', onVisible);

    const channel = supabase
      .channel('inbox-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_prefs' }, scheduleReload)
      .subscribe((status) => {
        // One reload after a reconnect picks up everything that arrived while
        // the socket was down.
        if (status === 'SUBSCRIBED') scheduleReload();
      });

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
      if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
    };
  }, [user, loadConversations, scheduleReload]);

  const archivedCount = useMemo(
    () => conversations.filter((c) => c.visible && c.archived).length,
    [conversations]
  );
  const unreadTotal = useMemo(
    () => conversations.filter((c) => c.visible && !c.archived).reduce((n, c) => n + (c.unread_count > 0 ? 1 : 0), 0),
    [conversations]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (!c.visible) return false;
      if (archivedView ? !c.archived : c.archived) return false;

      if (!archivedView) {
        if (scope === 'unread' && c.unread_count <= 0) return false;
        if (scope === 'groups' && c.kind !== 'group') return false;
        if (scope === 'channels' && c.kind !== 'channel') return false;
      }

      if (!q) return true;
      return (
        displayName(c).toLowerCase().includes(q) ||
        (c.other_username || '').toLowerCase().includes(q) ||
        (c.last_message || '').toLowerCase().includes(q)
      );
    });
  }, [conversations, search, scope, archivedView]);

  const patchRow = (id: string, patch: Partial<Conversation>) =>
    setConversations((prev) => prev.map((c) => (c.conversation_id === id ? { ...c, ...patch } : c)));

  const setPref = async (
    chat: Conversation,
    patch: { pinned?: boolean; muted?: boolean; archived?: boolean; visible?: boolean }
  ) => {
    setBusy(true);
    const { data, error } = await supabase.rpc('set_chat_pref', {
      p_conversation: chat.conversation_id,
      p_pinned: patch.pinned ?? null,
      p_muted: patch.muted ?? null,
      p_archived: patch.archived ?? null,
      p_visible: patch.visible ?? null,
    });
    setBusy(false);

    const res = data as { error?: string } | null;
    if (error || res?.error) {
      push(error?.message || res?.error || 'Could not update this chat', 'error');
      return;
    }

    patchRow(chat.conversation_id, patch);
    setActionChat((prev) => (prev && prev.conversation_id === chat.conversation_id ? { ...prev, ...patch } : prev));

    if (patch.archived === true) push('Chat archived', 'success');
    if (patch.archived === false) push('Chat restored', 'success');
    if (patch.muted === true) push('Chat muted', 'success');
    if (patch.muted === false) push('Chat unmuted', 'success');
    if (patch.pinned === true) push('Chat pinned', 'success');
    if (patch.pinned === false) push('Chat unpinned', 'success');
  };

  const markRead = async (chat: Conversation) => {
    setBusy(true);
    const { error } = await supabase.rpc('mark_conversation_read', { p_conversation: chat.conversation_id });
    setBusy(false);
    if (error) return push(error.message, 'error');
    patchRow(chat.conversation_id, { unread_count: 0 });
    setActionChat(null);
  };

  const deleteChat = async (chat: Conversation) => {
    setBusy(true);
    const { data, error } = await supabase.rpc('delete_conversation_for_me', {
      p_conversation: chat.conversation_id,
    });
    setBusy(false);
    const res = data as { error?: string; left?: boolean } | null;
    if (error || res?.error) return push(error?.message || res?.error || 'Could not delete this chat', 'error');

    setConversations((prev) => prev.filter((c) => c.conversation_id !== chat.conversation_id));
    setActionChat(null);
    setConfirmDelete(false);
    push(res?.left ? 'You left the chat' : 'Chat deleted', 'success');
  };

  const openActions = (chat: Conversation) => {
    hapticTap();
    setConfirmDelete(false);
    setActionChat(chat);
  };

  const startPress = (chat: Conversation) => {
    longPressed.current = false;
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => {
      longPressed.current = true;
      openActions(chat);
    }, 480);
  };
  const cancelPress = () => {
    if (pressTimer.current) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };

  // Horizontal swipe anywhere on the page changes tab. Gestures that begin
  // inside a horizontal scroller, or that are mostly vertical, are ignored;
  // a 40px minimum stops accidental tab changes while scrolling the list.
  const swipe = useRef<{ x: number; y: number; blocked: boolean } | null>(null);

  const onTouchStart = (e: React.TouchEvent) => {
    const target = e.target as Element;
    const blocked = !!target.closest('.overflow-x-auto, [data-no-swipe]');
    const t = e.touches[0];
    swipe.current = { x: t.clientX, y: t.clientY, blocked: blocked || archivedView };
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || start.blocked) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    const nextIndex = dx < 0
      ? Math.min(TABS.length - 1, scopeIndex + 1)
      : Math.max(0, scopeIndex - 1);
    if (nextIndex !== scopeIndex) changeScope(TABS[nextIndex].key);
  };

  const isRoom = (c: Conversation) => c.kind === 'group' || c.kind === 'channel';
  const leafLabel = (c: Conversation) => (isRoom(c) ? 'Leave chat' : 'Delete chat');

  const emptyCopy = archivedView
    ? { title: 'Nothing archived', sub: 'Chats you archive stay here until you restore them.' }
    : scope === 'unread'
      ? { title: 'You are all caught up', sub: 'New messages will land here.' }
      : scope === 'groups'
        ? { title: 'No groups yet', sub: 'Create a group to talk with several people at once.' }
        : scope === 'channels'
          ? { title: 'No channels yet', sub: 'Create a channel to broadcast to your followers.' }
          : { title: 'No conversations', sub: 'Start a chat, group or channel to begin.' };

  return (
    <div
      className="min-h-screen bg-canvas nav-space text-fg desk:min-h-0 desk:h-[calc(100vh-72px)] desk:overflow-hidden desk:pb-0"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="page-glow desk:hidden" aria-hidden />

      <div className="lg:flex lg:items-start lg:gap-0 desk:h-full">
        <div className="lg:sticky lg:top-0 lg:h-screen lg:w-[380px] lg:shrink-0 lg:border-r lg:border-hairline/[0.08] lg:flex lg:flex-col lg:overflow-hidden desk:h-full desk:w-[340px] desk:border-edge desk:bg-surface/50">
          <div className="relative mx-auto max-w-2xl px-5 pt-4 lg:mx-0 lg:max-w-none lg:px-3 lg:pt-3 lg:shrink-0 desk:px-4 desk:pt-5">
        {archivedView ? (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setArchivedView(false)}
              aria-label="Back"
              className="press -ml-2 grid h-9 w-9 place-items-center rounded-full text-fg"
            >
              <ChevronLeft size={23} />
            </button>
            <h1 className="min-w-0 truncate text-[30px] font-semibold leading-none tracking-tight text-fg">Archived</h1>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-[30px] font-semibold leading-none tracking-tight text-fg">Deals</h1>
              <p className="mt-1 truncate text-[12.5px] text-muted">Chats, groups and channels</p>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {archivedCount > 0 && (
                <button
                  onClick={() => { setArchivedView(true); setSearch(''); }}
                  aria-label="Archived chats"
                  className="press relative grid h-10 w-10 place-items-center rounded-full text-fg"
                >
                  <Archive size={18} />
                  <span className="tnum absolute right-1 top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-solid px-1 text-[10px] font-bold text-onbrand">
                    {archivedCount}
                  </span>
                </button>
              )}
              <button
                onClick={() => setSheetOpen(true)}
                aria-label="New chat"
                className="press grid h-10 w-10 place-items-center rounded-full text-fg"
              >
                <PenSquare size={19} />
              </button>
            </div>
          </div>
        )}

        {/* search — iOS style field */}
        <div className="relative mt-4">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search"
            className="h-9 w-full rounded-[12px] bg-surface2 pl-9 pr-9 text-[14px] text-fg outline-none placeholder:text-faint"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="press absolute right-2.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full bg-surface3 text-muted"
            >
              <X size={11} />
            </button>
          )}
        </div>

        {/* filters — sliding capsule behind the active tab only */}
        {!archivedView && (
          <div className="relative mt-3 flex rounded-full bg-surface2 p-0.5" role="tablist">
            <span
              aria-hidden
              className="pointer-events-none absolute bottom-0.5 left-0.5 top-0.5 rounded-full bg-raised shadow-sm transition-transform duration-300 ease-spring"
              style={{ width: `calc((100% - 4px) / ${TABS.length})`, transform: `translateX(${scopeIndex * 100}%)` }}
            />
            {TABS.map((t) => {
              const active = scope === t.key;
              return (
                <button
                  key={t.key}
                  onClick={() => changeScope(t.key)}
                  aria-pressed={active}
                  role="tab"
                  className={`relative z-10 flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full text-[12.5px] transition-colors duration-200 ${
                    active ? 'font-semibold text-fg' : 'font-medium text-muted'
                  }`}
                >
                  {t.label}
                  {t.key === 'unread' && unreadTotal > 0 && (
                    <span className="tnum text-[10px] font-semibold text-accent">{unreadTotal}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
          </div>

          <div className="relative mx-auto mt-3 max-w-2xl px-5 lg:mx-0 lg:max-w-none lg:mt-0 lg:px-3 lg:flex-1 lg:min-h-0 lg:overflow-y-auto desk:px-2 desk:pb-4">
        {loading && conversations.length === 0 ? (
          <div className="space-y-1">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3.5 py-2.5">
                <Skeleton className="h-[52px] w-[52px] shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className="h-2.5 w-10" />
                  </div>
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-14 px-6 text-center">
            <div className="mx-auto mb-4 flex h-[76px] w-[76px] items-center justify-center rounded-[20px] bg-surface ring-1 ring-hairline/[0.06]">
              {archivedView ? <Archive size={30} className="text-accent" /> : <MessageSquare size={30} className="text-accent" />}
            </div>
            <p className="text-[17px] font-semibold tracking-tight text-fg">{emptyCopy.title}</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{emptyCopy.sub}</p>
            {!archivedView && scope === 'all' && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={() => { setOfferIntent(false); setSheetOpen(true); }}
                  className="press inline-flex h-11 items-center gap-2 rounded-full bg-solid px-6 text-[14px] font-semibold text-onbrand"
                >
                  <PenSquare size={16} /> Start a chat
                </button>
                <button
                  onClick={() => { setOfferIntent(true); setSheetOpen(true); }}
                  className="press inline-flex h-11 items-center gap-2 rounded-full bg-accent/10 px-6 text-[14px] font-semibold text-accent ring-1 ring-accent/25"
                >
                  <Tag size={16} /> Make an offer
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div>
              {filtered.map((chat, i) => {
                const name = displayName(chat);
                const verified = chat.kind === 'direct' && isVerifiedUser(chat.other_username);
                const unread = chat.unread_count > 0;

                return (
                  <div key={chat.conversation_id}>
                    <button
                      onClick={() => {
                        if (longPressed.current) { longPressed.current = false; return; }
                        if (isDesktop) setSelectedId(chat.conversation_id);
                        else nav(`/chat/${chat.conversation_id}`);
                      }}
                      onContextMenu={(e) => { e.preventDefault(); openActions(chat); }}
                      onTouchStart={() => startPress(chat)}
                      onTouchMove={cancelPress}
                      onTouchEnd={cancelPress}
                      onTouchCancel={cancelPress}
                      className={`flex w-full min-w-0 items-center gap-3.5 rounded-[14px] px-2 py-2.5 text-left transition-colors active:bg-surface2/50 ${isDesktop ? (selectedId === chat.conversation_id ? 'bg-accent/10' : 'hover:bg-surface2/60') : ''}`}
                    >
                      <div className="relative shrink-0">
                        {isRoom(chat) && !avatarUrls[chat.conversation_id] ? (
                          <span className="grid h-[52px] w-[52px] place-items-center rounded-full bg-accent/10 text-accent">
                            {chat.kind === 'channel' ? <Megaphone size={20} /> : <Users size={20} />}
                          </span>
                        ) : (
                          <Avatar src={avatarUrls[chat.conversation_id]} name={name} size={52} />
                        )}
                        {isRoom(chat) && (
                          <span className="absolute -bottom-0.5 -right-0.5 grid h-[18px] w-[18px] place-items-center rounded-full bg-surface ring-1 ring-hairline/10">
                            {chat.kind === 'channel'
                              ? <Megaphone size={9} className="text-accent" />
                              : <Users size={9} className="text-accent" />}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="min-w-0 truncate text-[16px] font-semibold tracking-tight text-fg">
                            {name}
                          </p>
                          {verified && <VerifiedBadge size={15} />}
                          {chat.pinned && <Pin size={11} className="shrink-0 text-faint" fill="currentColor" />}
                          {chat.muted && <BellOff size={11} className="shrink-0 text-faint" />}
                          <span className="flex-1" />
                          <span className="tnum shrink-0 text-[11.5px] text-faint">
                            {inboxTime(chat.last_message_at)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-start gap-2">
                          <p
                            className={`line-clamp-2 min-w-0 flex-1 text-[15px] leading-snug ${
                              chat.unread_count >= 2 && chat.last_sender_id !== user?.id
                                ? 'font-semibold text-fg'
                                : unread && chat.last_sender_id !== user?.id
                                  ? 'text-fg'
                                  : 'text-muted'
                            }`}
                          >
                            {previewLine(chat, now, user?.id)}
                          </p>
                          {unread && (
                            <span className="tnum mt-0.5 grid h-5 min-w-[20px] shrink-0 place-items-center rounded-full bg-solid px-1.5 text-[10.5px] font-bold text-onbrand">
                              {chat.unread_count > 99 ? '99+' : chat.unread_count}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                    {i !== filtered.length - 1 && <div className="ml-[72px] h-px bg-hairline/[0.07]" />}
                  </div>
                );
              })}
            </div>

            {archivedView && (
              <p className="mt-4 text-center text-[11.5px] text-faint">
                Long-press a chat to restore it or delete it
              </p>
            )}
          </>
        )}
          </div>
        </div>
        <div className="hidden lg:flex lg:flex-1 lg:h-screen lg:sticky lg:top-0 lg:flex-col lg:overflow-hidden desk:h-full desk:min-w-0 desk:bg-canvas">
          {selectedId ? (
            <ChatRoom key={selectedId} embedded embeddedId={selectedId} onClose={() => setSelectedId(null)} />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center px-8">
              <div className="grid h-28 w-28 place-items-center rounded-full bg-surface ring-1 ring-hairline/[0.08]">
                <MessageSquare size={44} className="text-accent" />
              </div>
              <div>
                <p className="text-[22px] font-semibold tracking-tight text-fg">Select a chat to start messaging</p>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted max-w-[340px] mx-auto">Pick a conversation on the left to read and reply.</p>
              </div>
            </div>
          )}
        </div>
      </div>

      <NewChatSheet
        open={sheetOpen}
        offer={offerIntent}
        onClose={() => { setSheetOpen(false); setOfferIntent(false); }}
        onCreated={(conversationId, _kind, offer) => {
          if (offer) {
            setSheetOpen(false);
            setOfferIntent(false);
            nav(`/chat/${conversationId}?offer=1`);
          } else if (isDesktop) {
            setSelectedId(conversationId);
          } else {
            nav(`/chat/${conversationId}`);
          }
        }}
      />

      {/* LONG-PRESS ACTIONS */}
      {actionChat && (
        <div className="fixed inset-0 z-[70] flex items-end">
          <div className="absolute inset-0 bg-scrim/55 backdrop-blur-[2px] fade-in" onClick={() => { setActionChat(null); setConfirmDelete(false); }} />
          <div className="relative mx-auto w-full max-w-lg rounded-t-[30px] bg-surface shadow-apple-lg sheet-in">
            <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-hairline/40" />

            <div className="flex items-center gap-3 px-4 pb-3 pt-3">
              {isRoom(actionChat) && !avatarUrls[actionChat.conversation_id] ? (
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-solid text-onbrand">
                  {actionChat.kind === 'channel' ? <Megaphone size={18} /> : <Users size={18} />}
                </span>
              ) : (
                <Avatar src={avatarUrls[actionChat.conversation_id]} name={displayName(actionChat)} size={44} />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <p className="truncate text-[15px] font-semibold text-fg">{displayName(actionChat)}</p>
                  {actionChat.kind === 'direct' && isVerifiedUser(actionChat.other_username) && (
                    <VerifiedBadge size={16} />
                  )}
                </div>
                <p className="truncate text-[11.5px] font-medium text-faint">
                  {actionChat.kind === 'direct'
                    ? actionChat.other_username ? `@${actionChat.other_username}` : 'Direct chat'
                    : actionChat.kind === 'channel' ? 'Channel' : 'Group'}
                </p>
              </div>
              <button
                onClick={() => { setActionChat(null); setConfirmDelete(false); }}
                aria-label="Close"
                className="press grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface2 text-muted"
              >
                <X size={16} />
              </button>
            </div>

            {confirmDelete ? (
              <div className="safe-bottom px-4 pb-5 pt-1">
                <p className="text-[15.5px] font-semibold text-fg">{leafLabel(actionChat)}?</p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                  {isRoom(actionChat)
                    ? 'You will stop receiving messages from this chat. The room stays for everyone else.'
                    : 'The chat disappears from your inbox. Messages stay saved and the chat returns if they write again.'}
                </p>
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={() => setConfirmDelete(false)}
                    className="press h-11 flex-1 rounded-2xl bg-surface2 text-[14px] font-semibold text-fg"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => deleteChat(actionChat)}
                    disabled={busy}
                    className="press flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-danger-solid text-[14px] font-semibold text-onink disabled:opacity-60"
                  >
                    {busy ? <Loader2 size={16} className="animate-spin" /> : null}
                    {leafLabel(actionChat)}
                  </button>
                </div>
              </div>
            ) : (
              <div className="safe-bottom px-2.5 pb-3">
                <div className="space-y-0.5">
                  <ActionRow
                    icon={actionChat.pinned ? <PinOff size={18} /> : <Pin size={18} />}
                    label={actionChat.pinned ? 'Unpin from top' : 'Pin to top'}
                    onClick={() => { setPref(actionChat, { pinned: !actionChat.pinned }); setActionChat(null); }}
                    disabled={busy}
                  />
                  <ActionRow
                    icon={actionChat.muted ? <Bell size={18} /> : <BellOff size={18} />}
                    label={actionChat.muted ? 'Unmute notifications' : 'Mute notifications'}
                    onClick={() => { setPref(actionChat, { muted: !actionChat.muted }); setActionChat(null); }}
                    disabled={busy}
                  />
                  {actionChat.unread_count > 0 && (
                    <ActionRow
                      icon={<CheckCheck size={18} />}
                      label="Mark as read"
                      onClick={() => markRead(actionChat)}
                      disabled={busy}
                    />
                  )}
                  <ActionRow
                    icon={actionChat.archived ? <ArchiveRestore size={18} /> : <Archive size={18} />}
                    label={actionChat.archived ? 'Unarchive chat' : 'Archive chat'}
                    onClick={() => { setPref(actionChat, { archived: !actionChat.archived }); setActionChat(null); }}
                    disabled={busy}
                  />
                </div>
                <div className="mt-1.5 border-t border-hairline/[0.07] pt-1.5">
                  <ActionRow
                    icon={isRoom(actionChat) ? <LogOut size={18} /> : <Trash2 size={18} />}
                    label={leafLabel(actionChat)}
                    onClick={() => setConfirmDelete(true)}
                    disabled={busy}
                    danger
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ActionRow({
  icon, label, onClick, disabled, danger,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`press flex w-full items-center gap-3.5 rounded-2xl px-2.5 py-2.5 text-left transition active:bg-surface2 disabled:opacity-50 ${
        danger ? 'text-danger' : 'text-fg'
      }`}
    >
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${danger ? 'bg-danger/10' : 'bg-surface2 text-muted'}`}>
        {icon}
      </span>
      <span className="text-[14.5px] font-medium">{label}</span>
    </button>
  );
}
