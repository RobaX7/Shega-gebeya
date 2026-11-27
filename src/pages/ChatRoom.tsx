import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ChevronLeft, Send, Loader2, Check, CheckCheck, Paperclip, Smile, MoreVertical,
  BadgeCheck, AtSign, RefreshCw, Tag, Users, Lock, X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { initials } from '@/lib/utils';
import { chatDay, chatTime, isVerifiedUser, resolveAvatar } from '@/lib/chat';
import DealPanel from '@/components/DealPanel';

interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  is_read?: boolean | null;
  pending?: boolean;
}

interface Conv {
  id: string;
  buyer_id: string | null;
  seller_id: string | null;
  kind?: string | null;
  title?: string | null;
  avatar_url?: string | null;
  owner_id?: string | null;
}

interface Member {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  role: string;
}

const EMOJIS = [
  '👍', '❤️', '😂', '🙏', '🔥', '😍', '😊', '👌',
  '🙌', '💯', '✅', '🎉', '💰', '🛒', '📦', '🚚',
  '😅', '😮', '😢', '🤝', '👋', '⭐', '⚡', '💬',
];

export default function ChatRoom() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { push } = useToast();

  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const [conv, setConv] = useState<Conv | null>(null);
  const [otherUser, setOtherUser] = useState<{ id: string; name: string; username: string | null } | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [senderNames, setSenderNames] = useState<Record<string, string>>({});

  const [menuOpen, setMenuOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);

  const listRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const firstLoad = useRef(true);

  const kind = conv?.kind || 'direct';
  const isRoom = kind === 'group' || kind === 'channel';
  const isChannel = kind === 'channel';
  const canPost = !isChannel || (!!conv && conv.owner_id === user?.id);

  const loadMessages = useCallback(async () => {
    if (!id) return;
    const { data } = await supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', id)
      .order('created_at', { ascending: true });
    setMessages((data as Message[]) || []);
  }, [id]);

  const loadConversation = useCallback(async () => {
    if (!id || !user) return;
    const { data, error } = await supabase.from('conversations').select('*').eq('id', id).maybeSingle();
    if (error || !data) {
      push(error?.message ? `Could not open chat: ${error.message}` : 'Conversation not found', 'error');
      nav('/deals');
      return;
    }
    const row = data as Conv;
    setConv(row);

    if ((row.kind || 'direct') === 'direct') {
      const otherId = row.buyer_id === user.id ? row.seller_id : row.buyer_id;
      if (otherId) {
        const { data: p } = await supabase.from('profiles').select('*').eq('id', otherId).maybeSingle();
        if (p) {
          setOtherUser({
            id: otherId,
            name: p.full_name || 'Shega user',
            username: (p as { username?: string | null }).username ?? null,
          });
          setAvatarUrl(await resolveAvatar(p.avatar_url));
        }
      }
    } else {
      setAvatarUrl(await resolveAvatar(row.avatar_url));
      const { data: roster } = await supabase.rpc('get_conversation_members', { p_conversation: id });
      const rows = (roster as { members?: Member[] } | null)?.members;
      if (Array.isArray(rows)) setMembers(rows);
    }

    await supabase.rpc('mark_conversation_read', { p_conversation: id });
  }, [id, user, nav, push]);

  useEffect(() => {
    if (!id || !user) return;
    let cancelled = false;
    firstLoad.current = true;
    setLoading(true);

    (async () => {
      await loadConversation();
      await loadMessages();
      if (!cancelled) setLoading(false);
    })();

    const channel = supabase
      .channel(`chat-${id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` },
        (payload) => {
          const row = payload.new as Message;
          setMessages((prev) => {
            if (prev.some((m) => m.id === row.id)) return prev;
            const temp = prev.find(
              (m) => m.pending && m.sender_id === row.sender_id && m.content === row.content
            );
            if (temp) return prev.map((m) => (m.id === temp.id ? row : m));
            return [...prev, row];
          });
          if (row.sender_id !== user.id) {
            supabase.rpc('mark_conversation_read', { p_conversation: id });
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` },
        (payload) => {
          const row = payload.new as Message;
          // The other side read the thread: turn my single tick into a double tick.
          setMessages((prev) =>
            prev.map((m) => (m.id === row.id ? { ...m, is_read: row.is_read } : m))
          );
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [id, user, loadConversation, loadMessages]);

  // Coming back from the background should never show a stale thread.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadMessages();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadMessages]);

  useEffect(() => {
    if (!isRoom) return;
    const missing = [...new Set(messages.map((m) => m.sender_id))].filter((sid) => !senderNames[sid]);
    if (!missing.length) return;
    (async () => {
      const { data } = await supabase.from('profiles').select('id, full_name').in('id', missing);
      if (!data) return;
      setSenderNames((prev) => {
        const next = { ...prev };
        for (const p of data as Array<{ id: string; full_name: string | null }>) {
          next[p.id] = p.full_name || 'Member';
        }
        return next;
      });
    })();
  }, [messages, isRoom, senderNames]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 280;
    if (firstLoad.current || nearBottom) {
      bottomRef.current?.scrollIntoView({ behavior: firstLoad.current ? 'auto' : 'smooth', block: 'end' });
      firstLoad.current = false;
    }
  }, [messages]);

  const sendMessage = async (raw?: string) => {
    const body = (raw ?? text).trim();
    if (!body || !user || !id || sending) return;

    if (raw === undefined) setText('');
    setEmojiOpen(false);
    setAttachOpen(false);

    const temp: Message = {
      id: `temp-${Date.now()}`,
      conversation_id: id,
      sender_id: user.id,
      content: body,
      created_at: new Date().toISOString(),
      pending: true,
    };
    setMessages((prev) => [...prev, temp]);
    setSending(true);

    const { data, error } = await supabase.rpc('send_chat_message', {
      p_conversation: id,
      p_content: body,
    });
    setSending(false);

    const res = data as { error?: string; id?: string; created_at?: string } | null;
    const failure = error?.message || res?.error;
    if (failure) {
      setMessages((prev) => prev.filter((m) => m.id !== temp.id));
      if (raw === undefined) setText(body);
      push(failure, 'error');
      return;
    }

    setMessages((prev) =>
      prev.map((m) =>
        m.id === temp.id
          ? { ...m, id: res?.id || m.id, created_at: res?.created_at || m.created_at, pending: false }
          : m
      )
    );
  };

  const title = isRoom ? conv?.title || 'Untitled chat' : otherUser?.name || 'Loading...';
  const subtitle = isRoom
    ? `${members.length || 1} ${members.length === 1 ? 'member' : 'members'}`
    : otherUser?.username
      ? `@${otherUser.username}`
      : 'Direct chat';
  const otherVerified = !isRoom && isVerifiedUser(otherUser?.username);

  const activeDealPanel =
    conv && user && !isRoom && conv.buyer_id && conv.seller_id ? (
      <DealPanel
        conversationId={conv.id}
        me={user.id}
        buyerId={conv.buyer_id}
        sellerId={conv.seller_id}
        offerOpen={offerOpen}
        onOfferClose={() => setOfferOpen(false)}
      />
    ) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col font-outfit overflow-hidden bg-[#f1f7f3]"
      style={{ height: '100dvh' }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.55]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(23,138,73,0.16) 1px, transparent 0)',
          backgroundSize: '22px 22px',
        }}
      />

      {/* HEADER */}
      <header className="relative shrink-0 bg-white/85 backdrop-blur-xl border-b border-black/[0.06] safe-top">
        <div className="flex items-center gap-1.5 px-2 py-2">
          <button
            onClick={() => nav('/deals')}
            aria-label="Back"
            className="w-10 h-10 rounded-full flex items-center justify-center text-[#0f172a] active:scale-95 active:bg-black/5 transition"
          >
            <ChevronLeft size={26} strokeWidth={2.2} />
          </button>

          <div className="relative shrink-0">
            <div className="w-11 h-11 rounded-full overflow-hidden bg-brand-50 text-brand-600 flex items-center justify-center font-bold text-[15px] ring-1 ring-black/5">
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
              ) : isRoom ? (
                <Users size={19} />
              ) : (
                initials(otherUser?.name)
              )}
            </div>

          </div>

          <button
            onClick={() => isRoom && setMembersOpen(true)}
            className="flex-1 min-w-0 text-left pl-1"
          >
            <div className="flex items-center gap-1">
              <p className="font-extrabold text-[16px] tracking-tight text-[#0f172a] truncate">{title}</p>
              {otherVerified && <BadgeCheck size={17} className="text-brand-600 shrink-0" fill="#178a49" strokeWidth={1.5} color="#fff" />}
              {isChannel && <Lock size={12} className="text-gray-400 shrink-0" />}
            </div>
            <p className="text-[11.5px] font-semibold text-gray-400">
              {subtitle}
            </p>
          </button>

          <div className="relative">
            <button
              onClick={() => { setMenuOpen((v) => !v); setAttachOpen(false); setEmojiOpen(false); }}
              aria-label="More"
              className="w-10 h-10 rounded-full flex items-center justify-center text-[#0f172a] active:scale-95 active:bg-black/5 transition"
            >
              <MoreVertical size={20} />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-1 top-12 z-20 w-56 rounded-2xl bg-white shadow-apple-lg border border-black/5 p-1.5 sheet-in">
                  {isRoom && (
                    <button
                      onClick={() => { setMembersOpen(true); setMenuOpen(false); }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold text-gray-700 active:bg-gray-50"
                    >
                      <Users size={16} className="text-brand-600" /> Members
                    </button>
                  )}
                  {!isRoom && conv?.seller_id === user?.id && (
                    <button
                      onClick={() => { setOfferOpen(true); setMenuOpen(false); }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold text-gray-700 active:bg-gray-50"
                    >
                      <Tag size={16} className="text-brand-600" /> Make an offer
                    </button>
                  )}
                  {otherUser?.username && (
                    <button
                      onClick={() => {
                        navigator.clipboard?.writeText(`@${otherUser.username}`).catch(() => {});
                        push('Username copied', 'success');
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold text-gray-700 active:bg-gray-50"
                    >
                      <AtSign size={16} className="text-brand-600" /> Copy @{otherUser.username}
                    </button>
                  )}
                  <button
                    onClick={() => { loadMessages(); setMenuOpen(false); }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold text-gray-700 active:bg-gray-50"
                  >
                    <RefreshCw size={16} className="text-brand-600" /> Refresh chat
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* MESSAGES */}
      <div
        ref={listRef}
        className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4"
      >
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="animate-spin text-brand-600" size={26} />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-8">
            <div className="w-16 h-16 rounded-full bg-white shadow-apple flex items-center justify-center mb-4">
              <Send size={22} className="text-brand-400" />
            </div>
            <p className="text-[14px] font-bold text-gray-700">No messages yet</p>
            <p className="text-[12.5px] text-gray-400 mt-1">
              {canPost ? 'Say hello to get the conversation started.' : 'Only admins can post here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2 max-w-3xl mx-auto">
            {messages.map((msg, i) => {
              const isMe = msg.sender_id === user?.id;
              const day = chatDay(msg.created_at);
              const prevDay = i > 0 ? chatDay(messages[i - 1].created_at) : null;
              const showName = isRoom && !isMe;

              return (
                <div key={msg.id}>
                  {day !== prevDay && (
                    <div className="flex justify-center py-3">
                      <span className="px-3.5 py-1 rounded-full bg-white/80 backdrop-blur text-[11.5px] font-semibold text-gray-500 shadow-apple">
                        {day}
                      </span>
                    </div>
                  )}

                  <div className={`flex ${isMe ? 'justify-end' : 'justify-start'} fade-in`}>
                    <div
                      className={`max-w-[78%] px-3.5 py-2 text-[14.5px] leading-[1.45] shadow-apple ${
                        isMe
                          ? 'bg-gradient-to-br from-[#1fa05a] to-[#137a41] text-white rounded-[18px] rounded-tr-[7px]'
                          : 'bg-white text-[#0f172a] rounded-[18px] rounded-tl-[7px]'
                      } ${msg.pending ? 'opacity-70' : ''}`}
                    >
                      {showName && (
                        <p className="text-[11.5px] font-bold text-brand-600 mb-0.5">
                          {senderNames[msg.sender_id] || 'Member'}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      <div
                        className={`flex items-center justify-end gap-1 mt-0.5 text-[10.5px] ${
                          isMe ? 'text-white/70' : 'text-gray-400'
                        }`}
                      >
                        {chatTime(msg.created_at)}
                        {isMe &&
                          (msg.is_read ? (
                            <CheckCheck
                              size={14}
                              strokeWidth={2.4}
                              className="text-white/85"
                            />
                          ) : (
                            <Check
                              size={14}
                              strokeWidth={2.4}
                              className={msg.pending ? 'text-white/40' : 'text-white/70'}
                            />
                          ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} className="h-1" />
          </div>
        )}
      </div>

      {/* ESCROW / OFFER CARD */}
      <div className="relative shrink-0">{activeDealPanel}</div>

      {/* COMPOSER */}
      <div className="relative shrink-0 bg-white/90 backdrop-blur-xl border-t border-black/[0.06] px-2.5 pt-2 pb-2 safe-bottom">
        {!canPost ? (
          <p className="text-center text-[12px] font-semibold text-gray-400 py-2">
            Only admins can post in this channel
          </p>
        ) : (
          <>
            {attachOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setAttachOpen(false)} />
                <div className="absolute left-2 bottom-[calc(100%-4px)] z-20 w-60 rounded-2xl bg-white shadow-apple-lg border border-black/5 p-1.5 sheet-in">
                  {conv?.seller_id === user?.id && (
                    <button
                      onClick={() => { setOfferOpen(true); setAttachOpen(false); }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold text-gray-700 active:bg-gray-50"
                    >
                      <span className="w-8 h-8 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center">
                        <Tag size={15} />
                      </span>
                      Custom offer
                    </button>
                  )}
                  {!isRoom && conv?.buyer_id === user?.id && (
                    <button
                      onClick={() => { sendMessage('Can you send me an offer?'); setAttachOpen(false); }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold text-gray-700 active:bg-gray-50"
                    >
                      <span className="w-8 h-8 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center">
                        <Tag size={15} />
                      </span>
                      Request an offer
                    </button>
                  )}
                  {isRoom && (
                    <button
                      onClick={() => { setMembersOpen(true); setAttachOpen(false); }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold text-gray-700 active:bg-gray-50"
                    >
                      <span className="w-8 h-8 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center">
                        <Users size={15} />
                      </span>
                      Members
                    </button>
                  )}
                  {!isRoom && conv?.seller_id !== user?.id && conv?.buyer_id !== user?.id && (
                    <p className="px-3 py-2.5 text-[12px] text-gray-400">No actions available</p>
                  )}
                </div>
              </>
            )}

            {emojiOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setEmojiOpen(false)} />
                <div className="absolute left-2 right-2 bottom-[calc(100%-4px)] z-20 rounded-3xl bg-white shadow-apple-lg border border-black/5 p-3 sheet-in">
                  <div className="grid grid-cols-8 gap-1">
                    {EMOJIS.map((e) => (
                      <button
                        key={e}
                        onClick={() => setText((t) => t + e)}
                        className="h-9 rounded-xl text-[20px] active:bg-gray-100"
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="flex items-center gap-1">
              <button
                onClick={() => { setAttachOpen((v) => !v); setEmojiOpen(false); }}
                aria-label="Attach"
                className="w-10 h-10 rounded-full flex items-center justify-center text-gray-500 active:scale-95 active:bg-black/5 transition"
              >
                <Paperclip size={21} strokeWidth={1.9} />
              </button>

              <div className="flex-1 relative min-w-0">
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); sendMessage(); }
                  }}
                  placeholder="Type a message…"
                  className="w-full h-11 pl-4 pr-10 rounded-full bg-[#f1f3f6] border border-transparent focus:border-brand-200 focus:bg-white outline-none text-[15px] text-[#0f172a] placeholder:text-gray-400 transition"
                />
                <button
                  onClick={() => { setEmojiOpen((v) => !v); setAttachOpen(false); }}
                  aria-label="Emoji"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-gray-400 active:bg-gray-100"
                >
                  <Smile size={19} strokeWidth={1.9} />
                </button>
              </div>

              <button
                onClick={() => sendMessage()}
                disabled={!text.trim()}
                aria-label="Send"
                className="w-11 h-11 rounded-full flex items-center justify-center text-white bg-gradient-to-br from-[#25b46a] to-[#127a41] shadow-[0_6px_18px_rgba(23,138,73,0.38)] disabled:opacity-40 disabled:shadow-none active:scale-95 transition shrink-0"
              >
                <Send size={19} strokeWidth={2.1} className="-ml-0.5" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* MEMBERS */}
      {membersOpen && (
        <div className="fixed inset-0 z-[60] flex items-end">
          <div className="absolute inset-0 bg-black/30 fade-in" onClick={() => setMembersOpen(false)} />
          <div className="relative w-full max-h-[70vh] bg-white rounded-t-[28px] shadow-apple-lg sheet-in flex flex-col">
            <div className="flex items-center justify-between px-5 pt-4 pb-2">
              <div>
                <p className="text-[17px] font-extrabold tracking-tight">{conv?.title || 'Members'}</p>
                <p className="text-[12px] text-gray-400 font-medium">
                  {members.length} {members.length === 1 ? 'member' : 'members'}
                </p>
              </div>
              <button
                onClick={() => setMembersOpen(false)}
                className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-500"
              >
                <X size={17} />
              </button>
            </div>
            <div className="overflow-y-auto px-3 pb-6 safe-bottom">
              {members.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-2 py-2.5">
                  <div className="w-11 h-11 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center font-bold overflow-hidden">
                    {m.avatar_url ? (
                      <img src={m.avatar_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      initials(m.full_name)
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-bold text-gray-900 truncate">{m.full_name || 'Member'}</p>
                    <p className="text-[11.5px] text-gray-400 truncate">
                      {m.username ? `@${m.username}` : 'Shega user'}
                    </p>
                  </div>
                  {m.role === 'owner' && (
                    <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 text-[10px] font-bold">
                      Owner
                    </span>
                  )}
                  {m.id === user?.id && (
                    <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 text-[10px] font-bold">
                      You
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
