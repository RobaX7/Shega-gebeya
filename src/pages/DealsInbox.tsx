import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, Loader2, MessageSquare, PenSquare, Users, Megaphone, MoreVertical,
  Pin, PinOff, BellOff, Bell, CheckCheck, Mail, Archive, ArchiveRestore,
  Trash2, LogOut, ChevronLeft, BadgeCheck, X,
} from 'lucide-react';
import Header from '@/components/Header';
import NewChatSheet from '@/components/chat/NewChatSheet';
import Avatar from '@/components/ui/Avatar';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { isVerifiedUser, resolveAvatar } from '@/lib/chat';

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
    ? c.other_user_name || (c.other_username ? `@${c.other_username}` : 'Shega user')
    : c.title || (c.kind === 'channel' ? 'Channel' : 'Group');

export default function DealsInbox() {
  const { user } = useAuth();
  const nav = useNavigate();
  const { push } = useToast();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [archivedView, setArchivedView] = useState(false);
  const [avatarUrls, setAvatarUrls] = useState<Record<string, string>>({});
  const [sheetOpen, setSheetOpen] = useState(false);
  const [actionChat, setActionChat] = useState<Conversation | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const pressTimer = useRef<number | null>(null);
  const reloadTimer = useRef<number | null>(null);

  const resolveAvatars = useCallback(async (rows: Conversation[]) => {
    const urls: Record<string, string> = {};
    await Promise.all(
      rows.map(async (c) => {
        const resolved = await resolveAvatar(c.kind === 'direct' ? c.other_user_avatar : c.avatar_url);
        if (resolved) urls[c.conversation_id] = resolved;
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

    const [{ data: msgs }, { data: profiles }] = await Promise.all([
      ids.length
        ? supabase
            .from('messages')
            .select('conversation_id, content, created_at, sender_id')
            .in('conversation_id', ids)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] as Array<Record<string, string>> }),
      otherIds.length
        ? supabase.from('profiles').select('*').in('id', otherIds)
        : Promise.resolve({ data: [] as Array<Record<string, any>> }),
    ]);

    const last = new Map<string, { content: string; created_at: string; sender_id: string }>();
    for (const m of ((msgs || []) as Array<{ conversation_id: string; content: string; created_at: string; sender_id: string }>)) {
      if (!last.has(m.conversation_id)) last.set(m.conversation_id, m);
    }

    return convRows
      .map((c) => {
        const kind = ((c.kind as string) || 'direct') as Conversation['kind'];
        const otherId = kind === 'direct' ? (c.buyer_id === user.id ? c.seller_id : c.buyer_id) : null;
        const p = ((profiles || []) as Array<Record<string, any>>).find((x) => x.id === otherId);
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
          other_user_name: (p?.full_name as string) ?? null,
          other_username: (p?.username as string) ?? null,
          other_user_avatar: (p?.avatar_url as string) ?? null,
          last_message: m?.content ?? null,
          last_sender_id: m?.sender_id ?? null,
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

    rows.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.last_message_at || 0).getTime() - new Date(a.last_message_at || 0).getTime();
    });

    setConversations(rows);
    setLoading(false);
    resolveAvatars(rows);
  }, [user, loadFallback, resolveAvatars]);

  const scheduleReload = useCallback(() => {
    if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
    reloadTimer.current = window.setTimeout(() => loadConversations(), 350);
  }, [loadConversations]);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    loadConversations();

    const channel = supabase
      .channel('inbox-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_prefs' }, scheduleReload)
      .subscribe();

    return () => {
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

  const markUnread = async (chat: Conversation) => {
    setBusy(true);
    const { data, error } = await supabase.rpc('mark_conversation_unread', { p_conversation: chat.conversation_id });
    setBusy(false);
    const res = data as { error?: string } | null;
    if (error || res?.error) return push(error?.message || res?.error || 'Could not mark unread', 'error');
    patchRow(chat.conversation_id, { unread_count: 1 });
    setActionChat(null);
    push('Marked as unread', 'success');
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
    setConfirmDelete(false);
    setActionChat(chat);
  };

  const startPress = (chat: Conversation) => {
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => openActions(chat), 500);
  };
  const cancelPress = () => {
    if (pressTimer.current) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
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
    <div className="min-h-screen bg-canvas nav-space text-fg">
      <div className="page-glow" aria-hidden />
      <Header />

      <div className="relative mx-auto max-w-2xl px-5 pt-4">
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

        {/* filters — iOS segmented control, white thumb on a grey track */}
        {!archivedView && (
          <div className="mt-3 flex rounded-full bg-surface2 p-0.5">
            {TABS.map((t) => {
              const active = scope === t.key;
              return (
                <button
                  key={t.key}
                  onClick={() => setScope(t.key)}
                  aria-pressed={active}
                  className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full text-[12.5px] transition-colors duration-200 ${
                    active ? 'bg-raised font-semibold text-fg shadow-sm' : 'font-medium text-muted'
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

      <div className="relative max-w-2xl mx-auto px-4 mt-3">
        {loading && conversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3">
            <Loader2 className="animate-spin text-accent" size={26} />
            <p className="text-[12px] font-semibold text-faint">Loading your chats…</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-14 text-center px-6">
            <div className="w-[76px] h-[76px] rounded-[20px] bg-surface ring-1 ring-hairline/[0.06] flex items-center justify-center mx-auto mb-4">
              {archivedView ? <Archive size={30} className="text-accent" /> : <MessageSquare size={30} className="text-accent" />}
            </div>
            <p className="font-extrabold text-fg text-[17px] tracking-tight">{emptyCopy.title}</p>
            <p className="text-[13px] text-muted mt-1.5 leading-relaxed">{emptyCopy.sub}</p>
            {!archivedView && scope === 'all' && (
              <button
                onClick={() => setSheetOpen(true)}
                className="mt-5 h-11 px-6 rounded-full bg-solid text-onbrand text-[14px] font-bold inline-flex items-center gap-2 shadow-float active:scale-95 transition"
              >
                <PenSquare size={16} /> Start a chat
              </button>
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
                    <SwipeRow
                      onDelete={() => { setConfirmDelete(false); openActions(chat); }}
                      onMute={() => setPref(chat, { muted: !chat.muted })}
                      onPin={() => setPref(chat, { pinned: !chat.pinned })}
                      onRead={() => { if (unread) markRead(chat); else markUnread(chat); }}
                      onLongPress={() => openActions(chat)}
                    >
                      <button
                        onClick={() => nav(`/chat/${chat.conversation_id}`)}
                        onContextMenu={(e) => { e.preventDefault(); openActions(chat); }}
                        className="flex w-full min-w-0 items-center gap-3.5 py-2.5 text-left active:bg-surface2/50"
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
                            <p className={`min-w-0 truncate text-[16px] tracking-tight ${unread ? 'font-semibold text-fg' : 'font-semibold text-fg'}`}>
                              {name}
                            </p>
                            {verified && (
                              <BadgeCheck size={14} className="shrink-0 text-accent" fill="rgb(var(--brand))" strokeWidth={1.5} color="rgb(var(--on-brand))" />
                            )}
                            {chat.pinned && <Pin size={11} className="shrink-0 text-faint" fill="currentColor" />}
                            {chat.muted && <BellOff size={11} className="shrink-0 text-faint" />}
                            <span className="flex-1" />
                            <span className="tnum shrink-0 text-[11.5px] text-faint">
                              {inboxTime(chat.last_message_at)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-start gap-2">
                            <p className={`line-clamp-2 min-w-0 flex-1 text-[15px] leading-snug ${unread ? 'text-fg' : 'text-muted'}`}>
                              {chat.last_sender_id === user?.id && chat.last_message ? 'You: ' : ''}
                              {chat.last_message || (isRoom(chat) ? 'No messages yet' : 'Say hello')}
                            </p>
                            {unread && (
                              <span className="tnum mt-0.5 grid h-5 min-w-[20px] shrink-0 place-items-center rounded-full bg-solid px-1.5 text-[10.5px] font-bold text-onbrand">
                                {chat.unread_count > 99 ? '99+' : chat.unread_count}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </SwipeRow>
                    {i !== filtered.length - 1 && <div className="ml-[72px] h-px bg-hairline/[0.07]" />}
                  </div>
                );
              })}
            </div>

            {archivedView && (
              <p className="mt-4 text-center text-[11.5px] text-faint">
                Swipe a chat to restore it to your inbox
              </p>
            )}
          </>
        )}
      </div>

      {!archivedView && (
        <button
          onClick={() => setSheetOpen(true)}
          aria-label="New chat"
          className="fixed bottom-[calc(var(--nav-h)+16px+env(safe-area-inset-bottom))] right-4 z-30 w-14 h-14 rounded-full bg-solid text-onbrand flex items-center justify-center shadow-float ring-4 ring-surface/60 active:scale-95 transition lg:right-[max(1rem,calc(50%-336px+1rem))]"
        >
          <PenSquare size={21} />
        </button>
      )}

      <NewChatSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onCreated={(conversationId) => nav(`/chat/${conversationId}`)}
      />

      {/* CHAT ACTIONS */}
      {actionChat && (
        <div className="fixed inset-0 z-[70] flex items-end">
          <div className="absolute inset-0 bg-scrim/55 backdrop-blur-[2px] fade-in" onClick={() => { setActionChat(null); setConfirmDelete(false); }} />
          <div className="relative w-full max-w-lg mx-auto bg-surface rounded-t-[30px] shadow-apple-lg sheet-in">
            <div className="w-10 h-1 rounded-full bg-hairline/40 mx-auto mt-2.5" />

            <div className="flex items-center gap-3 px-4 pt-3 pb-3">
              {isRoom(actionChat) && !avatarUrls[actionChat.conversation_id] ? (
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-solid text-onbrand">
                  {actionChat.kind === 'channel' ? <Megaphone size={18} /> : <Users size={18} />}
                </span>
              ) : (
                <Avatar src={avatarUrls[actionChat.conversation_id]} name={displayName(actionChat)} size={44} />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <p className="text-[15px] font-extrabold text-fg truncate">{displayName(actionChat)}</p>
                  {actionChat.kind === 'direct' && isVerifiedUser(actionChat.other_username) && (
                    <BadgeCheck size={15} className="text-accent shrink-0" fill="rgb(var(--brand))" strokeWidth={1.5} color="rgb(var(--on-brand))" />
                  )}
                </div>
                <p className="text-[11.5px] text-faint font-semibold truncate">
                  {actionChat.kind === 'direct'
                    ? actionChat.other_username ? `@${actionChat.other_username}` : 'Direct chat'
                    : actionChat.kind === 'channel' ? 'Channel' : 'Group'}
                </p>
              </div>
              <button
                onClick={() => { setActionChat(null); setConfirmDelete(false); }}
                aria-label="Close"
                className="w-9 h-9 rounded-full bg-surface2 flex items-center justify-center text-muted active:scale-95 shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {confirmDelete ? (
              <div className="px-4 pb-5 pt-1 safe-bottom">
                <p className="text-[15.5px] font-extrabold text-fg">{leafLabel(actionChat)}?</p>
                <p className="text-[12.5px] text-muted mt-1 leading-relaxed">
                  {isRoom(actionChat)
                    ? 'You will stop receiving messages from this chat. The room stays for everyone else.'
                    : 'The chat disappears from your inbox. Messages stay saved and the chat returns if they write again.'}
                </p>
                <div className="flex gap-2 mt-4">
                  <button
                    onClick={() => setConfirmDelete(false)}
                    className="flex-1 h-11 rounded-2xl bg-surface2 text-fg text-[14px] font-bold active:scale-[0.99]"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => deleteChat(actionChat)}
                    disabled={busy}
                    className="flex-1 h-11 rounded-2xl bg-danger-solid text-onink text-[14px] font-bold active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {busy ? <Loader2 size={16} className="animate-spin" /> : null}
                    {leafLabel(actionChat)}
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-2.5 pb-3 safe-bottom">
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
                  {actionChat.unread_count > 0 ? (
                    <ActionRow
                      icon={<CheckCheck size={18} />}
                      label="Mark as read"
                      onClick={() => markRead(actionChat)}
                      disabled={busy}
                    />
                  ) : (
                    <ActionRow
                      icon={<Mail size={18} />}
                      label="Mark as unread"
                      onClick={() => markUnread(actionChat)}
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
                <div className="mt-1.5 pt-1.5 border-t border-hairline/[0.07]">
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

/**
 * One inbox row with iPhone-style swipe actions.
 * Swipe left reveals Mute + Delete, swipe right reveals Pin + Read, and a
 * long press opens the full menu. No three-dot button anywhere.
 */
function SwipeRow({
  children, onDelete, onMute, onPin, onRead, onLongPress
}: {
  children: ReactNode;
  onDelete: () => void;
  onMute: () => void;
  onPin: () => void;
  onRead: () => void;
  onLongPress: () => void;
}) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const timer = useRef<number | null>(null);
  const REVEAL = 148;

  const clearTimer = () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
  };

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    start.current = { x: t.clientX, y: t.clientY, moved: false };
    clearTimer();
    timer.current = window.setTimeout(() => {
      if (start.current && !start.current.moved) onLongPress();
    }, 500);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!start.current) return;
    const t = e.touches[0];
    const moveX = t.clientX - start.current.x;
    const moveY = t.clientY - start.current.y;
    if (Math.abs(moveX) > 8 || Math.abs(moveY) > 8) {
      start.current.moved = true;
      clearTimer();
    }
    if (Math.abs(moveY) > Math.abs(moveX)) return;
    setDx(Math.max(-REVEAL, Math.min(REVEAL, moveX)));
  };

  const onTouchEnd = () => {
    clearTimer();
    setDx((current) => (current < -60 ? -REVEAL : current > 60 ? REVEAL : 0));
  };

  const close = () => setDx(0);

  return (
    <div className="relative overflow-hidden">
      {/* Revealed on swipe right */}
      <div className="absolute inset-y-0 left-0 flex items-stretch">
        <button onClick={() => { close(); onPin(); }} className="w-[74px] text-[12px] font-semibold text-fg">
          Pin
        </button>
        <button onClick={() => { close(); onRead(); }} className="w-[74px] text-[12px] font-semibold text-fg">
          Read
        </button>
      </div>
      {/* Revealed on swipe left */}
      <div className="absolute inset-y-0 right-0 flex items-stretch">
        <button onClick={() => { close(); onMute(); }} className="w-[74px] text-[12px] font-semibold text-fg">
          Mute
        </button>
        <button onClick={() => { close(); onDelete(); }} className="w-[74px] bg-danger-solid text-[12px] font-semibold text-onink">
          Delete
        </button>
      </div>
      <div
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        style={{ transform: `translateX(${dx}px)` }}
        className="relative bg-canvas transition-transform duration-200 ease-out"
      >
        {children}
      </div>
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
      className={`w-full flex items-center gap-3.5 px-2.5 py-2.5 rounded-2xl active:bg-surface2 transition text-left disabled:opacity-50 ${
        danger ? 'text-danger' : 'text-fg'
      }`}
    >
      <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${danger ? 'bg-danger/10' : 'bg-surface2 text-muted'}`}>
        {icon}
      </span>
      <span className="text-[14.5px] font-semibold">{label}</span>
    </button>
  );
}
