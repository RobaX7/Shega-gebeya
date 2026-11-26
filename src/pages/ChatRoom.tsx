import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Send, Loader2, Package } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { initials } from '@/lib/utils';

interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
}

export default function ChatRoom() {
  const { id } = useParams(); // conversation_id
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();
  
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  
  const [otherUser, setOtherUser] = useState<{ name: string; avatar: string | null; id: string } | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  
  const bottomRef = useRef<HTMLDivElement>(null);

  // Scroll to bottom
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!id || !user) return;

    // Kept in this effect's scope so the realtime handler can clear the right
    // unread counter without re-fetching the conversation on every message.
    let conv: { buyer_id: string; seller_id: string } | null = null;

    const loadChat = async () => {
      setLoading(true);
      
      // 1. Mark messages as read
      await supabase.from('messages').update({ is_read: true }).eq('conversation_id', id).neq('sender_id', user.id);
      
      // Reset unread counter for this user
      const { data: convRow } = await supabase.from('conversations').select('buyer_id, seller_id').eq('id', id).single();
      conv = convRow;
      if (conv) {
        if (conv.buyer_id === user.id) {
          await supabase.from('conversations').update({ buyer_unread: 0 }).eq('id', id);
        } else {
          await supabase.from('conversations').update({ seller_unread: 0 }).eq('id', id);
        }
        
        // Get other user details
        const otherId = conv.buyer_id === user.id ? conv.seller_id : conv.buyer_id;
        const { data: profile } = await supabase.from('profiles').select('full_name, avatar_url').eq('id', otherId).single();
        if (profile) {
          setOtherUser({ name: profile.full_name, avatar: profile.avatar_url, id: otherId });
          if (profile.avatar_url && !profile.avatar_url.startsWith('http')) {
             const { data: r2 } = await supabase.functions.invoke('r2-download', { body: { fileKey: profile.avatar_url } });
             if (r2?.downloadUrl) setAvatarUrl(r2.downloadUrl);
          } else if (profile.avatar_url) {
             setAvatarUrl(profile.avatar_url);
          }
        }
      }

      // 2. Load messages
      const { data: msgs } = await supabase
        .from('messages')
        .select('*')
        .eq('conversation_id', id)
        .order('created_at', { ascending: true });
        
      setMessages(msgs || []);
      setLoading(false);
    };

    loadChat();

    // 3. Real-time listener for new messages
    const channel = supabase.channel(`chat-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` }, (payload) => {
        setMessages((prev) => [...prev, payload.new as Message]);
        
        // Mark as read instantly if we are looking at the screen
        if (payload.new.sender_id !== user.id) {
           supabase.from('messages').update({ is_read: true }).eq('id', payload.new.id);
           if (conv) {
             if (conv.buyer_id === user.id) supabase.from('conversations').update({ buyer_unread: 0 }).eq('id', id);
             else supabase.from('conversations').update({ seller_unread: 0 }).eq('id', id);
           }
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [id, user]);

  const sendMessage = async () => {
    if (!text.trim() || !user || !id) return;
    setSending(true);
    const msgContent = text.trim();
    setText(''); // clear instantly for UX

    // Insert message
    const { error } = await supabase.from('messages').insert({
      conversation_id: id,
      sender_id: user.id,
      content: msgContent
    });

    if (error) {
      push('Failed to send message', 'error');
      setText(msgContent); // restore
    } else {
      // Update conversation last_message_at and increment unread for the other person
      const { data: conv } = await supabase.from('conversations').select('buyer_id').eq('id', id).single();
      if (conv) {
        if (conv.buyer_id === user.id) {
           await supabase.rpc('increment_seller_unread', { conv_id: id });
        } else {
           await supabase.rpc('increment_buyer_unread', { conv_id: id });
        }
        await supabase.from('conversations').update({ last_message_at: new Date().toISOString() }).eq('id', id);
      }
    }
    setSending(false);
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col font-outfit fixed inset-0 z-50">
      
      {/* HEADER */}
      <header className="bg-white/90 backdrop-blur-xl border-b border-gray-100 px-4 py-3 flex items-center gap-3 shrink-0 shadow-sm safe-top">
        <button onClick={() => nav('/deals')} className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center text-gray-600 active:scale-95 transition">
          <ArrowLeft size={20} />
        </button>
        <div className="w-10 h-10 rounded-full bg-[#eef8f3] text-[#178a49] flex items-center justify-center font-bold overflow-hidden border border-gray-200 shrink-0">
           {avatarUrl ? <img src={avatarUrl} className="w-full h-full object-cover" /> : initials(otherUser?.name)}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-[15px] text-gray-900 truncate">{otherUser?.name || 'Loading...'}</p>
          <p className="text-[11px] text-[#178a49] font-semibold">Online</p>
        </div>
      </header>

      {/* MESSAGES AREA */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-[#f8fafc]">
        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-[#178a49]" size={24} /></div>
        ) : messages.length === 0 ? (
          <div className="text-center py-10">
             <div className="w-16 h-16 rounded-2xl bg-white shadow-sm flex items-center justify-center mx-auto mb-3">
                <Package size={24} className="text-gray-300" />
             </div>
             <p className="text-sm font-bold text-gray-500">No messages yet.</p>
             <p className="text-xs text-gray-400 mt-1">Send a message to start negotiating!</p>
          </div>
        ) : (
          messages.map((msg, i) => {
            const isMe = msg.sender_id === user?.id;
            const showAvatar = i === 0 || messages[i-1].sender_id !== msg.sender_id;

            return (
              <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 shadow-sm text-[14px] leading-relaxed ${
                  isMe 
                    ? 'bg-[#178a49] text-white rounded-tr-sm' 
                    : 'bg-white text-gray-900 border border-gray-100 rounded-tl-sm'
                }`}>
                  {msg.content}
                  <div className={`text-[10px] mt-1 text-right ${isMe ? 'text-green-100/70' : 'text-gray-400'}`}>
                    {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* INPUT AREA */}
      <div className="bg-white border-t border-gray-100 p-3 pb-6 shrink-0 safe-bottom">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
            placeholder="Message..."
            className="flex-1 h-12 px-5 rounded-full bg-gray-50 border border-gray-200 focus:border-[#178a49] outline-none text-[15px]"
          />
          <button 
            onClick={sendMessage}
            disabled={!text.trim() || sending}
            className="w-12 h-12 rounded-full bg-[#178a49] text-white flex items-center justify-center shadow-md disabled:opacity-50 active:scale-95 transition shrink-0"
          >
            {sending ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} className="-ml-1" />}
          </button>
        </div>
      </div>

    </div>
  );
}
