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
    const { data, error } = await supabase.rpc('get_my_conversations');
    
    if (!error && data) {
      setConversations(data as Conversation[]);
      const newAvatarUrls: Record<string, string> = {};
      for (const c of data as Conversation[]) {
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
    const matchesSearch = c.other_user_name.toLowerCase().includes(search.toLowerCase()) || 
                          (c.other_username && c.other_username.toLowerCase().includes(search.toLowerCase()));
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
