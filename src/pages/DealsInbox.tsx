import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Loader2, MessageSquare, PenSquare, Users, Megaphone } from 'lucide-react';
import Header from '@/components/Header';
import NewChatSheet from '@/components/chat/NewChatSheet';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { initials } from '@/lib/utils';
import { resolveAvatar } from '@/lib/chat';

interface Conversation {
  conversation_id: string;
  other_user_id: string;
  other_user_name: string;
  other_user_avatar: string | null;
  other_username: string | null;
  last_message: string;
  last_message_at: string;
  unread_count: number;
  room?: boolean;
  room_kind?: 'group' | 'channel';
}

export default function DealsInbox() {
  const { user } = useAuth();
  const nav = useNavigate();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [avatarUrls, setAvatarUrls] = useState<Record<string, string>>({});
  const [sheetOpen, setSheetOpen] = useState(false);

  const loadConversations = async () => {
    if (!user) return;
    setLoading(true);

    // ---- 1:1 chats -------------------------------------------------------
    const { data, error } = await supabase.rpc('get_my_conversations');
    let rows: Conversation[] = !error && Array.isArray(data) ? (data as Conversation[]) : [];

    // Fallback: if that function is missing or errors on this deployment, build
    // the same list from the tables so the inbox is never silently empty.
    if (error || !Array.isArray(data)) {
      type ConvRow = {
        id: string; buyer_id: string | null; seller_id: string | null;
        buyer_unread: number | null; seller_unread: number | null;
        last_message_at: string | null; kind?: string | null;
      };

      const first = await supabase
        .from('conversations')
        .select('id, buyer_id, seller_id, buyer_unread, seller_unread, last_message_at, kind')
        .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
        .order('last_message_at', { ascending: false });

      let convs = (first.data as ConvRow[] | null);

      // Older deployments may not have conversations.kind yet.
      if (!convs) {
        const retry = await supabase
          .from('conversations')
          .select('id, buyer_id, seller_id, buyer_unread, seller_unread, last_message_at')
          .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
          .order('last_message_at', { ascending: false });
        convs = (retry.data as ConvRow[] | null);
      }

      if (convs) {
        const convRows = convs;
        const convIds = convRows.filter((c) => (c.kind || 'direct') === 'direct').map((c) => c.id);

        const { data: msgs } = convIds.length
          ? await supabase
              .from('messages')
              .select('conversation_id, content, created_at')
              .in('conversation_id', convIds)
              .order('created_at', { ascending: false })
          : { data: [] as Array<{ conversation_id: string; content: string; created_at: string }> };

        const lastByConv = new Map<string, { content: string; created_at: string }>();
        for (const m of (msgs || []) as Array<{ conversation_id: string; content: string; created_at: string }>) {
          if (!lastByConv.has(m.conversation_id)) lastByConv.set(m.conversation_id, m);
        }

        const otherIds = [...new Set(
          convRows
            .filter((c) => (c.kind || 'direct') === 'direct')
            .map((c) => (c.buyer_id === user.id ? c.seller_id : c.buyer_id))
            .filter((x): x is string => !!x)
        )];
        const { data: profiles } = otherIds.length
          ? await supabase.from('profiles').select('id, full_name, avatar_url').in('id', otherIds)
          : { data: [] as Array<{ id: string; full_name: string | null; avatar_url: string | null }> };

        rows = convRows
          .filter((c) => (c.kind || 'direct') === 'direct')
          .map((c) => {
            const otherId = c.buyer_id === user.id ? c.seller_id : c.buyer_id;
            const p = (profiles || []).find((x) => x.id === otherId);
            const last = lastByConv.get(c.id);
            return {
              conversation_id: c.id,
              other_user_id: otherId || '',
              other_user_name: p?.full_name || 'Shega user',
              other_user_avatar: p?.avatar_url || null,
              other_username: null,
              last_message: last?.content || 'No messages yet',
              last_message_at: c.last_message_at || (last?.created_at ?? new Date(0).toISOString()),
              unread_count: (c.buyer_id === user.id ? c.buyer_unread : c.seller_unread) || 0,
            };
          });
      }
    }

    // ---- groups & channels ----------------------------------------------
    const { data: memberships, error: memErr } = await supabase
      .from('conversation_members')
      .select('conversation_id, unread_count')
      .eq('user_id', user.id);

    if (!memErr && memberships?.length) {
      const memRows = memberships as Array<{ conversation_id: string; unread_count: number | null }>;
      const roomIds = memRows
        .map((m) => m.conversation_id)
        .filter((cid) => !rows.some((r) => r.conversation_id === cid));

      if (roomIds.length) {
        const { data: rooms } = await supabase
          .from('conversations')
          .select('*')
          .in('id', roomIds);
        const { data: roomMsgs } = await supabase
          .from('messages')
          .select('conversation_id, content, created_at')
          .in('conversation_id', roomIds)
          .order('created_at', { ascending: false });

        const lastByRoom = new Map<string, { content: string; created_at: string }>();
        for (const m of (roomMsgs || []) as Array<{ conversation_id: string; content: string; created_at: string }>) {
          if (!lastByRoom.has(m.conversation_id)) lastByRoom.set(m.conversation_id, m);
        }

        for (const room of (rooms || []) as Array<{
          id: string; title: string | null; avatar_url: string | null;
          kind: string | null; buyer_id: string | null; seller_id: string | null;
          last_message_at: string | null;
        }>) {
          const mem = memRows.find((m) => m.conversation_id === room.id);
          const last = lastByRoom.get(room.id);
          const otherId = room.buyer_id === user.id ? room.seller_id : room.buyer_id;
          rows.push({
            conversation_id: room.id,
            other_user_id: otherId || '',
            other_user_name: room.title || (room.kind === 'channel' ? 'Channel' : 'Group'),
            other_user_avatar: room.avatar_url,
            other_username: null,
            last_message: last?.content || 'No messages yet',
            last_message_at: room.last_message_at || last?.created_at || new Date(0).toISOString(),
            unread_count: mem?.unread_count || 0,
            room: true,
            room_kind: (room.kind === 'channel' ? 'channel' : 'group'),
          });
        }
      }
    }

    rows.sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime());
    setConversations(rows);

    const urls: Record<string, string> = {};
    await Promise.all(
      rows.map(async (c) => {
        const key = c.room ? c.conversation_id : c.other_user_id;
        const resolved = await resolveAvatar(c.other_user_avatar);
        if (resolved) urls[key] = resolved;
      })
    );
    setAvatarUrls(urls);
    setLoading(false);
  };

  useEffect(() => {
    loadConversations();
    const channel = supabase.channel('inbox-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => loadConversations())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => loadConversations())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const filtered = conversations.filter((c) => {
    const name = (c.other_user_name || '').toLowerCase();
    const matchesSearch =
      name.includes(search.toLowerCase()) ||
      (c.other_username ? c.other_username.toLowerCase().includes(search.toLowerCase()) : false);
    const matchesFilter = filter === 'all' || (filter === 'unread' && c.unread_count > 0);
    return matchesSearch && matchesFilter;
  });

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-24 font-outfit">
      <Header />

      <div className="pt-4 pb-2 px-4 lg:max-w-3xl lg:mx-auto">
        <h1 className="text-[24px] font-extrabold text-[#1d1d1f] tracking-tight">Shega Deals</h1>
        <p className="text-[12.5px] text-gray-400 font-medium mb-4">
          Chats, groups and channels — all escrow protected
        </p>

        <div className="relative mb-4">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations…"
            className="w-full h-12 pl-11 pr-4 rounded-full bg-white border border-gray-200 outline-none focus:border-[#178a49] shadow-sm text-[15px]"
          />
        </div>

        <div className="flex bg-gray-200/50 p-1 rounded-full w-fit">
          <button onClick={() => setFilter('all')} className={`px-6 py-2 rounded-full text-[13px] font-bold transition ${filter === 'all' ? 'bg-white text-[#1d1d1f] shadow-sm' : 'text-gray-500'}`}>All</button>
          <button onClick={() => setFilter('unread')} className={`px-6 py-2 rounded-full text-[13px] font-bold transition ${filter === 'unread' ? 'bg-white text-[#1d1d1f] shadow-sm' : 'text-gray-500'}`}>Unread</button>
        </div>
      </div>

      <div className="px-4 mt-2 max-w-3xl mx-auto">
        {loading && conversations.length === 0 ? (
          <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#178a49]" size={32} /></div>
        ) : filtered.length === 0 ? (
          <div className="mt-16 text-center">
            <div className="w-20 h-20 rounded-3xl bg-white border border-gray-100 shadow-sm flex items-center justify-center mx-auto mb-4">
              <MessageSquare size={32} className="text-gray-300" />
            </div>
            <p className="font-bold text-gray-800 text-lg">No conversations</p>
            <p className="text-sm text-gray-500 mt-1">Start a chat, group or channel to begin.</p>
            <button
              onClick={() => setSheetOpen(true)}
              className="mt-5 h-11 px-6 rounded-full bg-[#178a49] text-white text-[14px] font-bold inline-flex items-center gap-2 shadow-[0_8px_20px_rgba(23,138,73,0.28)] active:scale-95 transition"
            >
              <PenSquare size={16} /> Start a chat
            </button>
          </div>
        ) : (
          <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
            {filtered.map((chat, i) => {
              const key = chat.room ? chat.conversation_id : chat.other_user_id;
              return (
                <button
                  key={chat.conversation_id}
                  onClick={() => nav(`/chat/${chat.conversation_id}`)}
                  className={`w-full flex items-center gap-4 p-4 hover:bg-gray-50 transition text-left ${i !== filtered.length - 1 ? 'border-b border-gray-100' : ''}`}
                >
                  <div className="relative shrink-0">
                    <div className={`w-14 h-14 rounded-full flex items-center justify-center font-bold text-lg overflow-hidden border border-gray-200 ${chat.room ? 'bg-brand-600 text-white' : 'bg-[#eef8f3] text-[#178a49]'}`}>
                      {avatarUrls[key] ? (
                        <img src={avatarUrls[key]} alt="" className="w-full h-full object-cover" />
                      ) : chat.room ? (
                        chat.room_kind === 'channel' ? <Megaphone size={20} /> : <Users size={20} />
                      ) : (
                        initials(chat.other_user_name)
                      )}
                    </div>
                    {chat.room && (
                      <span className="absolute -right-0.5 -bottom-0.5 w-5 h-5 rounded-full bg-white flex items-center justify-center shadow-sm">
                        {chat.room_kind === 'channel'
                          ? <Megaphone size={11} className="text-gray-500" />
                          : <Users size={11} className="text-gray-500" />}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-center mb-0.5">
                      <p className="font-bold text-[15px] text-gray-900 truncate">{chat.other_user_name}</p>
                      <p className="text-[11px] text-gray-400 font-medium shrink-0">
                        {new Date(chat.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                    <p className={`text-[13px] truncate ${chat.unread_count > 0 ? 'text-gray-900 font-semibold' : 'text-gray-500'}`}>
                      {chat.last_message}
                    </p>
                  </div>
                  {chat.unread_count > 0 && (
                    <div className="w-6 h-6 rounded-full bg-[#178a49] text-white flex items-center justify-center text-[11px] font-bold shrink-0 shadow-sm">
                      {chat.unread_count}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* NEW CHAT FAB */}
      <button
        onClick={() => setSheetOpen(true)}
        aria-label="New chat"
        className="fixed bottom-24 right-4 z-30 w-14 h-14 rounded-full bg-gradient-to-br from-[#25b46a] to-[#127a41] text-white flex items-center justify-center shadow-[0_10px_24px_rgba(23,138,73,0.4)] active:scale-95 transition lg:right-[max(1rem,calc(50%-640px+1rem))]"
      >
        <PenSquare size={22} />
      </button>

      <NewChatSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onCreated={(conversationId) => nav(`/chat/${conversationId}`)}
      />
    </div>
  );
}
