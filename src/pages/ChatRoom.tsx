import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ChevronLeft, Send, Loader2, Check, CheckCheck, Paperclip, Smile, MoreVertical,
  BadgeCheck, AtSign, RefreshCw, Tag, Users, Lock, X, Search, Sparkles,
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

const GROUP_GAP = 5 * 60 * 1000;

const sameRun = (a?: Message, b?: Message) => {
  if (!a || !b) return false;
  if (a.sender_id !== b.sender_id) return false;
  return Math.abs(new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) < GROUP_GAP;
};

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
  const [memberQuery, setMemberQuery] = useState('');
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

  const closePopovers = () => {
    setMenuOpen(false);
    setAttachOpen(false);
    setEmojiOpen(false);
  };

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

  const title = isRoom ? conv?.title || 'Untitled chat' : otherUser?.name || 'Loading…';
  const subtitle = isRoom
    ? `${members.length || 1} ${members.length === 1 ? 'member' : 'members'}`
    : otherUser?.username
      ? `@${otherUser.username}`
      : 'Direct chat';
  const otherVerified = !isRoom && isVerifiedUser(otherUser?.username);

  const filteredMembers = members.filter((m) => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return true;
    return (m.full_name || '').toLowerCase().includes(q) || (m.username || '').toLowerCase().includes(q);
  });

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
      className="fixed inset-0 z-50 flex flex-col font-outfit overflow-hidden bg-[#eef3ef]"
      style={{ height: '100dvh' }}
    >
      {/* wallpaper */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(70% 45% at 8% 0%, rgba(23,138,73,0.13), transparent 62%),' +
            'radial-gradient(60% 40% at 100% 100%, rgba(23,138,73,0.10), transparent 60%),' +
            'radial-gradient(45% 30% at 100% 0%, rgba(31,157,85,0.06), transparent 60%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(15,60,36,0.10) 1px, transparent 0)',
          backgroundSize: '26px 26px',
          maskImage: 'linear-gradient(to bottom, transparent, black 35%, black 65%, transparent)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 35%, black 65%, transparent)',
        }}
      />

      {/* HEADER */}
      <header className="relative shrink-0 bg-white/80 backdrop-blur-2xl border-b border-black/[0.06] shadow-[0_1px_18px_rgba(15,60,36,0.05)] safe-top">
        <div className="flex items-center gap-1 px-1.5 py-2">
          <button
            onClick={() => nav('/deals')}
            aria-label="Back"
            className="w-9 h-10 rounded-full flex items-center justify-center text-[#0f172a] active:scale-95 active:bg-black/5 transition"
          >
            <ChevronLeft size={25} strokeWidth={2.2} />
          </button>

          <button
            onClick={() => isRoom && setMembersOpen(true)}
            className="flex flex-1 min-w-0 items-center gap-2.5 text-left"
          >
            <div className="relative shrink-0">
              <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-brand-100 to-brand-50 text-brand-700 flex items-center justify-center font-bold text-[14px] ring-[1.5px] ring-white shadow-[0_2px_8px_rgba(15,60,36,0.12)]">
                {avatarUrl ? (
                  <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                ) : isRoom ? (
                  isChannel ? <MegaphoneIcon /> : <Users size={18} />
                ) : (
                  initials(otherUser?.name)
                )}
              </div>
              {isChannel && (
                <span className="absolute -right-0.5 -bottom-0.5 w-4 h-4 rounded-full bg-white flex items-center justify-center shadow-sm">
                  <Lock size={8} className="text-gray-500" strokeWidth={2.6} />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <p className="font-extrabold text-[15.5px] tracking-tight text-[#0f172a] truncate">{title}</p>
                {otherVerified && (
                  <BadgeCheck size={16} className="text-brand-600 shrink-0" fill="#178a49" strokeWidth={1.5} color="#fff" />
                )}
              </div>
              <p className="text-[11.5px] font-semibold text-gray-400 truncate">
                {subtitle}
                {isChannel && canPost && <span className="text-gray-300"> · you can post</span>}
              </p>
            </div>
          </button>

          <button
            onClick={() => { setMenuOpen((v) => !v); setAttachOpen(false); setEmojiOpen(false); }}
            aria-label="Chat options"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition active:scale-95 ${
              menuOpen ? 'bg-brand-50 text-brand-700' : 'text-[#0f172a] active:bg-black/5'
            }`}
          >
            <MoreVertical size={19} />
          </button>
        </div>
      </header>

      {/* MESSAGES */}
      <div
        ref={listRef}
        className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4 no-scrollbar"
      >
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="animate-spin text-brand-600" size={24} />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-8">
            <div className="w-20 h-20 rounded-[26px] bg-white/80 backdrop-blur shadow-[0_10px_30px_rgba(15,60,36,0.10)] flex items-center justify-center mb-5 ring-1 ring-black/5">
              {isRoom ? <Users size={26} className="text-brand-600" /> : <Sparkles size={26} className="text-brand-600" />}
            </div>
            <p className="text-[16px] font-extrabold tracking-tight text-[#0f172a]">
              {isRoom ? `Welcome to ${title}` : 'No messages yet'}
            </p>
            <p className="text-[13px] text-gray-500 mt-1.5 leading-relaxed max-w-[260px]">
              {canPost ? 'Send the first message to get things started.' : 'Only admins can post in this channel.'}
            </p>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto">
            {messages.map((msg, i) => {
              const isMe = msg.sender_id === user?.id;
              const day = chatDay(msg.created_at);
              const prevDay = i > 0 ? chatDay(messages[i - 1].created_at) : null;
              const prev = messages[i - 1];
              const next = messages[i + 1];
              const firstInRun = !sameRun(prev, msg) || day !== prevDay;
              const lastInRun = !sameRun(next, msg);
              const showSender = isRoom && !isMe && firstInRun;

              return (
                <div key={msg.id} className={firstInRun ? 'mt-2.5' : 'mt-[3px]'}>
                  {day !== prevDay && (
                    <div className="flex justify-center py-3">
                      <span className="px-3 py-1 rounded-full bg-white/70 backdrop-blur-md text-[11px] font-bold text-gray-500 ring-1 ring-black/[0.04] shadow-sm">
                        {day}
                      </span>
                    </div>
                  )}

                  <div className={`flex items-end gap-2 ${isMe ? 'justify-end' : 'justify-start'} ${!lastInRun ? '' : 'fade-in'}`}>
                    {isRoom && !isMe && (
                      <div className="w-6 shrink-0">
                        {lastInRun ? (
                          <div className="w-6 h-6 rounded-full bg-white/80 text-[9px] font-bold text-brand-700 flex items-center justify-center ring-1 ring-black/5">
                            {initials(senderNames[msg.sender_id] || 'M')}
                          </div>
                        ) : null}
                      </div>
                    )}

                    <div
                      className={`max-w-[80%] px-3.5 py-2 text-[14.5px] leading-[1.45] transition shadow-[0_1px_2px_rgba(15,60,36,0.06),0_6px_18px_-12px_rgba(15,60,36,0.35)] ${
                        isMe
                          ? 'bg-gradient-to-br from-[#23a95f] to-[#127a41] text-white'
                          : 'bg-white/95 text-[#0f172a] ring-1 ring-black/[0.03]'
                      } ${
                        isMe
                          ? `rounded-[19px] rounded-br-[7px] ${firstInRun ? '' : 'rounded-tr-[7px]'}`
                          : `rounded-[19px] rounded-bl-[7px] ${firstInRun ? '' : 'rounded-tl-[7px]'}`
                      } ${msg.pending ? 'opacity-70' : ''}`}
                    >
                      {showSender && (
                        <p className="text-[11.5px] font-bold text-brand-600 mb-0.5">
                          {senderNames[msg.sender_id] || 'Member'}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      <div
                        className={`flex items-center justify-end gap-1 mt-0.5 text-[10.5px] font-medium tabular-nums ${
                          isMe ? 'text-white/65' : 'text-gray-400'
                        }`}
                      >
                        {chatTime(msg.created_at)}
                        {isMe &&
                          (msg.is_read ? (
                            <CheckCheck size={13.5} strokeWidth={2.6} className="text-white/90" />
                          ) : (
                            <Check
                              size={13.5}
                              strokeWidth={2.6}
                              className={msg.pending ? 'text-white/35' : 'text-white/65'}
                            />
                          ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} className="h-2" />
          </div>
        )}
      </div>

      {/* ESCROW / OFFER CARD */}
      <div className="relative shrink-0">{activeDealPanel}</div>

      {/* COMPOSER */}
      <div className="relative shrink-0 bg-white/85 backdrop-blur-2xl border-t border-black/[0.06] px-2.5 pt-2 pb-2 safe-bottom">
        {!canPost ? (
          <p className="text-center text-[12px] font-semibold text-gray-400 py-2.5 flex items-center justify-center gap-1.5">
            <Lock size={12} /> Only admins can post in this channel
          </p>
        ) : (
          <div className="flex items-end gap-1.5 max-w-3xl mx-auto">
            <button
              onClick={() => { setAttachOpen((v) => !v); setEmojiOpen(false); setMenuOpen(false); }}
              aria-label="Attach"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition active:scale-95 shrink-0 ${
                attachOpen ? 'bg-brand-50 text-brand-700' : 'text-gray-500 active:bg-black/5'
              }`}
            >
              <Paperclip size={20} strokeWidth={1.9} />
            </button>

            <div className="flex-1 min-w-0 relative">
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); sendMessage(); }
                }}
                placeholder="Message"
                className="w-full h-11 pl-4 pr-11 rounded-full bg-[#f1f4f2] ring-1 ring-black/[0.04] focus:ring-2 focus:ring-brand-500/35 focus:bg-white outline-none text-[15px] text-[#0f172a] placeholder:text-gray-400 transition"
              />
              <button
                onClick={() => { setEmojiOpen((v) => !v); setAttachOpen(false); setMenuOpen(false); }}
                aria-label="Emoji"
                className={`absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center transition ${
                  emojiOpen ? 'text-brand-700 bg-brand-50' : 'text-gray-400 active:bg-black/5'
                }`}
              >
                <Smile size={19} strokeWidth={1.9} />
              </button>
            </div>

            <button
              onClick={() => sendMessage()}
              disabled={!text.trim()}
              aria-label="Send"
              className="w-11 h-11 rounded-full flex items-center justify-center text-white bg-gradient-to-br from-[#25b46a] to-[#127a41] shadow-[0_8px_20px_-6px_rgba(23,138,73,0.55)] disabled:opacity-35 disabled:shadow-none active:scale-95 transition shrink-0"
            >
              {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} strokeWidth={2.2} className="-ml-0.5" />}
            </button>
          </div>
        )}
      </div>

      {/* ---------- portalled popovers (never clipped or overlapped by the thread) ---------- */}
      {menuOpen && createPortal(
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0" onClick={() => setMenuOpen(false)} />
          <div
            className="absolute right-2 w-[248px] rounded-[22px] bg-white shadow-[0_20px_50px_-12px_rgba(15,60,36,0.28),0_2px_8px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.05] p-1.5 sheet-in"
            style={{ top: 'calc(env(safe-area-inset-top) + 58px)' }}
          >
            <p className="px-3 pt-1.5 pb-2 text-[10.5px] font-bold uppercase tracking-wider text-gray-400 truncate">
              {title}
            </p>
            {isRoom && (
              <MenuRow icon={<Users size={16} />} label="Members" onClick={() => { setMembersOpen(true); setMenuOpen(false); }} />
            )}
            {!isRoom && conv?.seller_id === user?.id && (
              <MenuRow icon={<Tag size={16} />} label="Make an offer" onClick={() => { setOfferOpen(true); setMenuOpen(false); }} />
            )}
            {otherUser?.username && (
              <MenuRow
                icon={<AtSign size={16} />}
                label={`Copy @${otherUser.username}`}
                onClick={() => {
                  navigator.clipboard?.writeText(`@${otherUser.username}`).catch(() => {});
                  push('Username copied', 'success');
                  setMenuOpen(false);
                }}
              />
            )}
            <MenuRow
              icon={<RefreshCw size={16} />}
              label="Refresh chat"
              onClick={() => { loadMessages(); setMenuOpen(false); }}
            />
          </div>
        </div>,
        document.body
      )}

      {attachOpen && createPortal(
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0" onClick={() => setAttachOpen(false)} />
          <div
            className="absolute left-2 right-2 sm:right-auto sm:w-64 rounded-[22px] bg-white shadow-[0_20px_50px_-12px_rgba(15,60,36,0.28),0_2px_8px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.05] p-1.5 sheet-in"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 68px)' }}
          >
            {conv?.seller_id === user?.id && (
              <MenuRow
                icon={<Tag size={16} />}
                label="Send a custom offer"
                hint="Escrow protected"
                onClick={() => { setOfferOpen(true); setAttachOpen(false); }}
              />
            )}
            {!isRoom && conv?.buyer_id === user?.id && (
              <MenuRow
                icon={<Tag size={16} />}
                label="Request an offer"
                onClick={() => { sendMessage('Can you send me an offer?'); setAttachOpen(false); }}
              />
            )}
            {!isRoom && conv?.seller_id === user?.id && (
              <MenuRow
                icon={<Sparkles size={16} />}
                label="Ask for a review"
                onClick={() => { sendMessage('If everything looks good, please confirm the deal so the escrow can release.'); setAttachOpen(false); }}
              />
            )}
            {isRoom && (
              <MenuRow icon={<Users size={16} />} label="Members" onClick={() => { setMembersOpen(true); setAttachOpen(false); }} />
            )}
            {!isRoom && conv?.seller_id !== user?.id && conv?.buyer_id !== user?.id && (
              <p className="px-3 py-2.5 text-[12px] text-gray-400">No actions available</p>
            )}
          </div>
        </div>,
        document.body
      )}

      {emojiOpen && createPortal(
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0" onClick={() => setEmojiOpen(false)} />
          <div
            className="absolute left-2 right-2 sm:left-auto sm:w-[340px] rounded-[24px] bg-white shadow-[0_20px_50px_-12px_rgba(15,60,36,0.28),0_2px_8px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.05] p-2.5 sheet-in"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 68px)' }}
          >
            <div className="grid grid-cols-8 gap-0.5">
              {EMOJIS.map((e) => (
                <button
                  key={e}
                  onClick={() => setText((t) => t + e)}
                  className="h-10 rounded-xl text-[21px] active:bg-gray-100 transition"
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MEMBERS */}
      {membersOpen && (
        <div className="fixed inset-0 z-[85] flex items-end">
          <div className="absolute inset-0 bg-black/35 backdrop-blur-[2px] fade-in" onClick={() => setMembersOpen(false)} />
          <div className="relative w-full max-w-lg mx-auto max-h-[78vh] bg-[#f7f9f8] rounded-t-[28px] shadow-apple-lg sheet-in flex flex-col">
            <div className="w-10 h-1 rounded-full bg-gray-300 mx-auto mt-2.5 shrink-0" />
            <div className="flex items-center gap-3 px-4 pt-3 pb-2.5">
              <div className="w-11 h-11 rounded-full overflow-hidden bg-gradient-to-br from-brand-100 to-brand-50 text-brand-700 flex items-center justify-center shrink-0">
                {avatarUrl ? <img src={avatarUrl} alt="" className="w-full h-full object-cover" /> : <Users size={19} />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-extrabold tracking-tight truncate">{conv?.title || 'Members'}</p>
                <p className="text-[11.5px] text-gray-400 font-semibold">
                  {members.length} {members.length === 1 ? 'member' : 'members'}
                </p>
              </div>
              <button
                onClick={() => setMembersOpen(false)}
                className="w-9 h-9 rounded-full bg-white ring-1 ring-black/5 flex items-center justify-center text-gray-500 active:scale-95"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="px-4 pb-2">
              <div className="relative">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                  placeholder="Search members"
                  className="w-full h-10 pl-10 pr-4 rounded-full bg-white ring-1 ring-black/[0.05] outline-none focus:ring-2 focus:ring-brand-500/30 text-[14px]"
                />
              </div>
            </div>

            <div className="overflow-y-auto px-3 pb-6 safe-bottom">
              {filteredMembers.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-2 py-2.5 rounded-2xl active:bg-white">
                  <div className="w-10 h-10 rounded-full bg-white ring-1 ring-black/5 text-brand-700 flex items-center justify-center font-bold text-[13px] overflow-hidden shrink-0">
                    {m.avatar_url ? <img src={m.avatar_url} alt="" className="w-full h-full object-cover" /> : initials(m.full_name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <p className="text-[14px] font-bold text-gray-900 truncate">{m.full_name || 'Member'}</p>
                      {isVerifiedUser(m.username) && (
                        <BadgeCheck size={14} className="text-brand-600 shrink-0" fill="#178a49" strokeWidth={1.5} color="#fff" />
                      )}
                    </div>
                    <p className="text-[11.5px] text-gray-400 truncate">
                      {m.username ? `@${m.username}` : 'Shega user'}
                    </p>
                  </div>
                  {m.role === 'owner' && (
                    <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 text-[10px] font-bold">Owner</span>
                  )}
                  {m.id === user?.id && (
                    <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 text-[10px] font-bold">You</span>
                  )}
                </div>
              ))}
              {filteredMembers.length === 0 && (
                <p className="text-center text-[12.5px] text-gray-400 py-8">No member matches that search.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MegaphoneIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 11 18-5v12L3 14v-3z" />
      <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
    </svg>
  );
}

function MenuRow({
  icon, label, hint, onClick,
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-2xl text-left active:bg-brand-50/70 transition"
    >
      <span className="w-8 h-8 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold text-gray-800 truncate">{label}</span>
        {hint && <span className="block text-[10.5px] text-gray-400 font-medium">{hint}</span>}
      </span>
    </button>
  );
}
