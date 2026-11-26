import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Loader2, MessageSquare } from 'lucide-react';
import Header from '@/components/Header';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { initials } from '@/lib/utils';

interface Conversation {
  conversation_id: string;
  other_user_id: string;
  other_user_name: string;
  other_user_avatar: string | null;
  other_username: string | null;
  last_message: string;
  last_message_at: string;
  unread_count: number;
}

export default function DealsInbox() {
  const { user } = useAuth();
  const nav = useNavigate();
  
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [avatarUrls, setAvatarUrls] = useState<Record<string, string>>({});

  const loadConversations = async () => {
    if (!user) return;
    setLoading(true);

    // Primary path: the aggregate RPC written with the deals feature.
    const { data, error } = await supabase.rpc('get_my_conversations');
    let rows: Conversation[] | null = !error && Array.isArray(data) ? (data as Conversation[]) : null;

    // Fallback: if that function is missing or errors on this deployment, build
    // the same list from the tables. Before this, an RPC error was swallowed and
    // the inbox always looked empty even when conversations existed.
    if (!rows) {
      const { data: convs } = await supabase
        .from('conversations')
        .select('id, buyer_id, seller_id, buyer_unread, seller_unread, last_message_at')
        .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
        .order('last_message_at', { ascending: false });

      if (convs) {
        const convRows = convs as Array<{
          id: string; buyer_id: string; seller_id: string;
          buyer_unread: number | null; seller_unread: number | null;
          last_message_at: string | null;
        }>;
        const convIds = convRows.map((c) => c.id);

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

        const otherIds = [...new Set(convRows.map((c) => (c.buyer_id === user.id ? c.seller_id : c.buyer_id)))];
        const { data: profiles } = otherIds.length
          ? await supabase.from('profiles').select('id, full_name, avatar_url').in('id', otherIds)
          : { data: [] as Array<{ id: string; full_name: string | null; avatar_url: string | null }> };

        rows = convRows.map((c) => {
          const otherId = c.buyer_id === user.id ? c.seller_id : c.buyer_id;
          const p = (profiles || []).find((x) => x.id === otherId);
          const last = lastByConv.get(c.id);
          return {
            conversation_id: c.id,
            other_user_id: otherId,
            other_user_name: p?.full_name || 'Shega user',
            other_user_avatar: p?.avatar_url || null,
            other_username: null,
            last_message: last?.content || 'No messages yet',
            last_message_at: c.last_message_at || (last?.created_at ?? new Date(0).toISOString()),
            unread_count: (c.buyer_id === user.id ? c.buyer_unread : c.seller_unread) || 0,
          };
        });
      } else {
        rows = [];
      }
    }

    {
      setConversations(rows);
      const newAvatarUrls: Record<string, string> = {};
      for (const c of rows) {
        if (c.other_user_avatar && !c.other_user_avatar.startsWith('http')) {
          const { data: r2 } = await supabase.functions.invoke('r2-download', { body: { fileKey: c.other_user_avatar } });
          if (r2?.downloadUrl) newAvatarUrls[c.other_user_id] = r2.downloadUrl;
        } else if (c.other_user_avatar) {
          newAvatarUrls[c.other_user_id] = c.other_user_avatar;
        }
      }
      setAvatarUrls(newAvatarUrls);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadConversations();
    const channel = supabase.channel('inbox-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => loadConversations())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const filtered = conversations.filter(c => {
    const name = (c.other_user_name || '').toLowerCase();
    const matchesSearch = name.includes(search.toLowerCase()) || 
                          (c.other_username ? c.other_username.toLowerCase().includes(search.toLowerCase()) : false);
    const matchesFilter = filter === 'all' || (filter === 'unread' && c.unread_count > 0);
    return matchesSearch && matchesFilter;
  });

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-24 font-outfit">
      <Header />
      
      {/* Removed sticky top-0 to prevent overlap */}
      <div className="pt-4 pb-2 px-4 lg:max-w-3xl lg:mx-auto">
        <h1 className="text-[24px] font-extrabold text-[#1d1d1f] mb-4">Shega Deals</h1>
        
        <div className="relative mb-4">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input 
            type="text" 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations..." 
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
            <p className="text-sm text-gray-500 mt-1">When you message a seller, it will appear here.</p>
          </div>
        ) : (
          <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
            {filtered.map((chat, i) => (
              <button 
                key={chat.conversation_id}
                onClick={() => nav(`/chat/${chat.conversation_id}`)}
                className={`w-full flex items-center gap-4 p-4 hover:bg-gray-50 transition text-left ${i !== filtered.length - 1 ? 'border-b border-gray-100' : ''}`}
              >
                <div className="w-14 h-14 rounded-full bg-[#eef8f3] text-[#178a49] flex items-center justify-center font-bold text-lg overflow-hidden shrink-0 border border-gray-200">
                  {avatarUrls[chat.other_user_id] ? (
                    <img src={avatarUrls[chat.other_user_id]} alt="" className="w-full h-full object-cover" />
                  ) : (
                    initials(chat.other_user_name)
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-center mb-0.5">
                    <p className="font-bold text-[15px] text-gray-900 truncate">{chat.other_user_name}</p>
                    <p className="text-[11px] text-gray-400 font-medium shrink-0">{new Date(chat.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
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
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
