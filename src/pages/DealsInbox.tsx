import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, Loader2, MessageSquare, PenSquare, Users, Megaphone, MoreVertical,
  Pin, PinOff, BellOff, Bell, CheckCheck, Mail, Archive, ArchiveRestore,
  Trash2, LogOut, ChevronLeft, BadgeCheck, X, Inbox,
} from 'lucide-react';
import Header from '@/components/Header';
import NewChatSheet from '@/components/chat/NewChatSheet';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { initials } from '@/lib/utils';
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
    ? { title: 'No archived chats', sub: 'Archived chats stay here until you restore them.' }
    : scope === 'unread'
      ? { title: 'You are all caught up', sub: 'New messages will show up here.' }
      : scope === 'groups'
        ? { title: 'No groups yet', sub: 'Create a group to talk with several people at once.' }
        : scope === 'channels'
          ? { title: 'No channels yet', sub: 'Create a channel to broadcast to your followers.' }
          : { title: 'No conversations', sub: 'Start a chat, group or channel to begin.' };

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-24 font-outfit">
      <Header />

      <div className="pt-4 pb-2 px-4 lg:max-w-3xl lg:mx-auto">
        {archivedView ? (
          <div className="flex items-center gap-2 mb-4">
            <button
              onClick={() => setArchivedView(false)}
              aria-label="Back"
              className="w-9 h-9 -ml-1 rounded-full flex items-center justify-center text-gray-700 active:bg-black/5"
            >
              <ChevronLeft size={24} />
            </button>
            <div>
              <h1 className="text-[22px] font-extrabold text-[#1d1d1f] tracking-tight leading-tight">Archived</h1>
              <p className="text-[12px] text-gray-400 font-medium">
                {archivedCount} {archivedCount === 1 ? 'chat' : 'chats'}
              </p>
            </div>
          </div>
        ) : (
          <>
            <h1 className="text-[24px] font-extrabold text-[#1d1d1f] tracking-tight">Shega Deals</h1>
            <p className="text-[12.5px] text-gray-400 font-medium mb-4">
              Chats, groups and channels — all escrow protected
            </p>
          </>
        )}

        <div className="relative mb-4">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={archivedView ? 'Search archived chats…' : 'Search conversations…'}
            className="w-full h-12 pl-11 pr-11 rounded-full bg-white border border-gray-200 outline-none focus:border-[#178a49] shadow-sm text-[15px]"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {!archivedView && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex bg-gray-200/50 p-1 rounded-full overflow-x-auto no-scrollbar">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setScope(t.key)}
                  className={`relative px-4 py-2 rounded-full text-[13px] font-bold transition whitespace-nowrap ${
                    scope === t.key ? 'bg-white text-[#1d1d1f] shadow-sm' : 'text-gray-500'
                  }`}
                >
                  {t.label}
                  {t.key === 'unread' && unreadTotal > 0 && (
                    <span className="ml-1 inline-flex min-w-[16px] h-4 px-1 items-center justify-center rounded-full bg-[#178a49] text-white text-[10px] leading-none">
                      {unreadTotal}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {archivedCount > 0 && (
              <button
                onClick={() => { setArchivedView(true); setSearch(''); }}
                aria-label="Archived chats"
                className="relative shrink-0 w-10 h-10 rounded-full bg-white border border-gray-200 text-gray-600 flex items-center justify-center shadow-sm active:scale-95"
              >
                <Archive size={17} />
                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#178a49] text-white text-[10px] font-bold flex items-center justify-center">
                  {archivedCount}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="px-4 mt-2 max-w-3xl mx-auto">
        {loading && conversations.length === 0 ? (
          <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#178a49]" size={32} /></div>
        ) : filtered.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-white border border-gray-100 shadow-sm flex items-center justify-center mx-auto mb-4">
              {archivedView ? <Archive size={32} className="text-gray-300" /> : <MessageSquare size={32} className="text-gray-300" />}
            </div>
            <p className="font-bold text-gray-800 text-lg">{emptyCopy.title}</p>
            <p className="text-sm text-gray-500 mt-1">{emptyCopy.sub}</p>
            {!archivedView && scope === 'all' && (
              <button
                onClick={() => setSheetOpen(true)}
                className="mt-5 h-11 px-6 rounded-full bg-[#178a49] text-white text-[14px] font-bold inline-flex items-center gap-2 shadow-[0_8px_20px_rgba(23,138,73,0.28)] active:scale-95 transition"
              >
                <PenSquare size={16} /> Start a chat
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
            {filtered.map((chat, i) => {
              const name = displayName(chat);
              const verified = chat.kind === 'direct' && isVerifiedUser(chat.other_username);
              const unread = chat.unread_count > 0;

              return (
                <div
                  key={chat.conversation_id}
                  className={i !== filtered.length - 1 ? 'border-b border-gray-100' : ''}
                >
                  <div className="flex items-center">
                    <button
                      onClick={() => nav(`/chat/${chat.conversation_id}`)}
                      onPointerDown={() => startPress(chat)}
                      onPointerUp={cancelPress}
                      onPointerLeave={cancelPress}
                      onPointerCancel={cancelPress}
                      onContextMenu={(e) => { e.preventDefault(); openActions(chat); }}
                      className="flex-1 min-w-0 flex items-center gap-4 p-4 pr-1 hover:bg-gray-50 transition text-left"
                    >
                      <div className="relative shrink-0">
                        <div className={`w-14 h-14 rounded-full flex items-center justify-center font-bold text-lg overflow-hidden border border-gray-200 ${isRoom(chat) ? 'bg-brand-600 text-white' : 'bg-[#eef8f3] text-[#178a49]'}`}>
                          {avatarUrls[chat.conversation_id] ? (
                            <img src={avatarUrls[chat.conversation_id]} alt="" className="w-full h-full object-cover" />
                          ) : isRoom(chat) ? (
                            chat.kind === 'channel' ? <Megaphone size={20} /> : <Users size={20} />
                          ) : (
                            initials(name)
                          )}
                        </div>
                        {isRoom(chat) && (
                          <span className="absolute -right-0.5 -bottom-0.5 w-5 h-5 rounded-full bg-white flex items-center justify-center shadow-sm">
                            {chat.kind === 'channel'
                              ? <Megaphone size={11} className="text-gray-500" />
                              : <Users size={11} className="text-gray-500" />}
                          </span>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-center gap-2 mb-0.5">
                          <div className="flex items-center gap-1 min-w-0">
                            <p className="font-bold text-[15px] text-gray-900 truncate">{name}</p>
                            {verified && (
                              <BadgeCheck
                                size={15}
                                className="text-brand-600 shrink-0"
                                fill="#178a49"
                                strokeWidth={1.5}
                                color="#fff"
                              />
                            )}
                            {chat.pinned && <Pin size={12} className="text-gray-400 shrink-0" />}
                            {chat.muted && <BellOff size={12} className="text-gray-400 shrink-0" />}
                          </div>
                          <p className="text-[11px] text-gray-400 font-medium shrink-0">
                            {inboxTime(chat.last_message_at)}
                          </p>
                        </div>
                        <p className={`text-[13px] truncate ${unread ? 'text-gray-900 font-semibold' : 'text-gray-500'}`}>
                          {chat.last_sender_id === user?.id && chat.last_message ? 'You: ' : ''}
                          {chat.last_message || 'No messages yet'}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 pr-2 shrink-0">
                      {unread && (
                        <div className="min-w-6 h-6 px-1.5 rounded-full bg-[#178a49] text-white flex items-center justify-center text-[11px] font-bold shadow-sm">
                          {chat.unread_count}
                        </div>
                      )}
                      <button
                        onClick={() => openActions(chat)}
                        aria-label={`Options for ${name}`}
                        className="w-9 h-9 rounded-full flex items-center justify-center text-gray-400 active:bg-gray-100"
                      >
                        <MoreVertical size={17} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {archivedView && filtered.length > 0 && (
          <p className="text-center text-[11.5px] text-gray-400 mt-4 flex items-center justify-center gap-1.5">
            <Inbox size={13} /> Swipe nothing — tap ⋮ to restore a chat
          </p>
        )}
      </div>

      {!archivedView && (
        <button
          onClick={() => setSheetOpen(true)}
          aria-label="New chat"
          className="fixed bottom-24 right-4 z-30 w-14 h-14 rounded-full bg-gradient-to-br from-[#25b46a] to-[#127a41] text-white flex items-center justify-center shadow-[0_10px_24px_rgba(23,138,73,0.4)] active:scale-95 transition lg:right-[max(1rem,calc(50%-640px+1rem))]"
        >
          <PenSquare size={22} />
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
          <div className="absolute inset-0 bg-black/35 fade-in" onClick={() => { setActionChat(null); setConfirmDelete(false); }} />
          <div className="relative w-full bg-white rounded-t-[28px] shadow-apple-lg sheet-in">
            <div className="flex items-center gap-3 px-5 pt-4 pb-3 border-b border-gray-100">
              <div className="w-11 h-11 rounded-full bg-[#eef8f3] text-[#178a49] flex items-center justify-center font-bold overflow-hidden shrink-0">
                {avatarUrls[actionChat.conversation_id] ? (
                  <img src={avatarUrls[actionChat.conversation_id]} alt="" className="w-full h-full object-cover" />
                ) : isRoom(actionChat) ? (
                  actionChat.kind === 'channel' ? <Megaphone size={18} /> : <Users size={18} />
                ) : (
                  initials(displayName(actionChat))
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <p className="text-[15px] font-bold text-gray-900 truncate">{displayName(actionChat)}</p>
                  {actionChat.kind === 'direct' && isVerifiedUser(actionChat.other_username) && (
                    <BadgeCheck size={15} className="text-brand-600 shrink-0" fill="#178a49" strokeWidth={1.5} color="#fff" />
                  )}
                </div>
                <p className="text-[11.5px] text-gray-400 truncate">
                  {actionChat.kind === 'direct'
                    ? actionChat.other_username ? `@${actionChat.other_username}` : 'Direct chat'
                    : actionChat.kind === 'channel' ? 'Channel' : 'Group'}
                </p>
              </div>
              <button
                onClick={() => { setActionChat(null); setConfirmDelete(false); }}
                aria-label="Close"
                className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            {confirmDelete ? (
              <div className="px-5 py-5 safe-bottom">
                <p className="text-[15px] font-bold text-gray-900">
                  {leafLabel(actionChat)}?
                </p>
                <p className="text-[12.5px] text-gray-500 mt-1">
                  {isRoom(actionChat)
                    ? 'You will stop receiving messages from this chat. The room stays for everyone else.'
                    : 'The chat disappears from your inbox. Messages stay saved and the chat returns if they write again.'}
                </p>
                <div className="flex gap-2 mt-4">
                  <button
                    onClick={() => setConfirmDelete(false)}
                    className="flex-1 h-11 rounded-2xl bg-gray-100 text-gray-700 text-[14px] font-bold active:scale-[0.99]"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => deleteChat(actionChat)}
                    disabled={busy}
                    className="flex-1 h-11 rounded-2xl bg-red-500 text-white text-[14px] font-bold active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {busy ? <Loader2 size={16} className="animate-spin" /> : null}
                    {leafLabel(actionChat)}
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-3 py-3 space-y-0.5 safe-bottom">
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
                <ActionRow
                  icon={isRoom(actionChat) ? <LogOut size={18} /> : <Trash2 size={18} />}
                  label={leafLabel(actionChat)}
                  onClick={() => setConfirmDelete(true)}
                  disabled={busy}
                  danger
                />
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
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`w-full flex items-center gap-3.5 px-3 py-3 rounded-2xl active:bg-gray-50 transition text-left disabled:opacity-50 ${
        danger ? 'text-red-500' : 'text-gray-800'
      }`}
    >
      <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${danger ? 'bg-red-50' : 'bg-gray-100 text-gray-600'}`}>
        {icon}
      </span>
      <span className="text-[14.5px] font-semibold">{label}</span>
    </button>
  );
}
