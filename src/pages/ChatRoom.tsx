import {
  Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import {
  ChevronLeft, ChevronDown, Send, Loader2, Plus, Smile, MoreVertical, Copy,
  AtSign, RefreshCw, Tag, Users, Lock, X, Search, Sparkles, UserRound, Reply,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import Avatar from '@/components/ui/Avatar';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { initials } from '@/lib/utils';
import { chatDay, chatTime, isVerifiedUser, timeAgo } from '@/lib/chat';
import useNow from '@/lib/useNow';
import {
  resolveAvatarSources, useProfile, getCachedProfile, loadProfiles, primeProfiles,
} from '@/lib/profile';
import { usePresenceLabel } from '@/lib/presence';
import { SUPPORT_HANDLES } from '@/lib/support';
import { REVIEWS_ENABLED } from '@/lib/features';
import DealPanel from '@/components/DealPanel';
import Skeleton from '@/components/ui/Skeleton';
import ChatKickoff from '@/components/ui/ChatKickoff';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import Emoji, { EmojiText, EMOJI_SET, QUICK_REACTIONS } from '@/components/ui/Emoji';
import {
  cachedConv, cachedMessages, cachedUi, saveConv, saveMessages, saveUi, type CachedUi,
} from '@/lib/chatCache';
import { logMount } from '@/lib/bootLog';
import { isNearBottom, nextUnseen, unseenLabel } from '@/lib/chatScroll';

interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  is_read?: boolean | null;
  /** Set by mark_conversation_read; absent until that migration is applied. */
  read_at?: string | null;
  /** The message this bubble quotes; absent until the reply migration lands. */
  reply_to_id?: string | null;
  pending?: boolean;
}

interface Reaction {
  message_id: string;
  user_id: string;
  emoji: string;
}

interface Conv {
  id: string;
  buyer_id: string | null;
  seller_id: string | null;
  kind?: string | null;
  title?: string | null;
  avatar_url?: string | null;
  owner_id?: string | null;
  buyer_name?: string | null;
  seller_name?: string | null;
  buyer_avatar_url?: string | null;
  seller_avatar_url?: string | null;
}

interface Member {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  role: string;
}

// The picker and the reaction tray share one artwork-backed set, so no emoji
// in this app is ever drawn by the Android system font.
const EMOJIS = EMOJI_SET;

const GROUP_GAP = 5 * 60 * 1000;
// Swipe-to-reply: how far the bubble has to travel, and how far it can travel.
const REPLY_SWIPE_TRIGGER = 56;
const REPLY_SWIPE_MAX = 88;
const SWIPE_EASE = 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)';

const sameRun = (a?: Message, b?: Message) => {
  if (!a || !b) return false;
  if (a.sender_id !== b.sender_id) return false;
  return Math.abs(new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) < GROUP_GAP;
};

const byTime = (a: Message, b: Message) =>
  new Date(a.created_at).getTime() - new Date(b.created_at).getTime();

/** The scroll box's own numbers, gathered in one place. */
const boxOf = (el: HTMLElement) => ({
  scrollTop: el.scrollTop,
  scrollHeight: el.scrollHeight,
  clientHeight: el.clientHeight,
});

/**
 * Tell `done` when a smooth scroll has stopped. `scrollend` is used where the
 * browser has it. Everywhere else the box is polled until scrollTop holds
 * still for three frames, with a hard stop so a stuck animation cannot hang.
 */
function watchScrollEnd(el: HTMLElement, done: () => void): () => void {
  let frame = 0;
  let last = el.scrollTop;
  let steady = 0;
  const started = performance.now();
  const finish = (settled: boolean) => {
    cancelAnimationFrame(frame);
    el.removeEventListener('scrollend', onEnd);
    if (settled) done();
  };
  const onEnd = () => finish(true);
  const tick = () => {
    const top = el.scrollTop;
    steady = Math.abs(top - last) < 1 ? steady + 1 : 0;
    last = top;
    if (steady >= 3 || performance.now() - started > 1200) {
      finish(true);
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  el.addEventListener('scrollend', onEnd);
  frame = requestAnimationFrame(tick);
  return () => finish(false);
}

/**
 * Add the server's rows to the thread that is already on screen. The list is
 * never replaced: a cached thread keeps its messages, its order and its scroll
 * position while the refresh runs in the background.
 */
function mergeMessages(prev: Message[], rows: Message[]): Message[] {
  const byId = new Map<string, Message>();
  for (const m of prev) if (!m.pending) byId.set(m.id, m);
  for (const row of rows) byId.set(row.id, { ...(byId.get(row.id) ?? {}), ...row });
  // A pending bubble disappears once its own row comes back from the server.
  const stillPending = prev.filter(
    (m) =>
      m.pending &&
      !rows.some(
        (r) =>
          r.sender_id === m.sender_id &&
          r.content === m.content &&
          Math.abs(new Date(r.created_at).getTime() - new Date(m.created_at).getTime()) < 60_000
      )
  );
  return [...[...byId.values()].sort(byTime), ...stillPending];
}

export default function ChatRoom({ embedded = false, embeddedId, onClose }: { embedded?: boolean; embeddedId?: string; onClose?: () => void } = {}) {
  const { id: routeId } = useParams();
  const id = embeddedId ?? routeId;
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { user, profile } = useAuth();
  const { push } = useToast();

  /*
   * The device cache. Everything below reads it synchronously, so the thread
   * paints on the first frame — after a route change, after a return from
   * Telegram, and after Android killed the app in the background. The server
   * answers later and is merged in without rebuilding the list.
   */
  const uid = user?.id ?? '';
  const convKey = id ?? '';
  const startUi = useRef<CachedUi | null>(cachedUi<CachedUi>(uid, convKey));

  // The receipt is a live label ("Seen 4 min ago"), so the thread keeps its own
  // clock rather than freezing at paint time.
  const now = useNow();

  const location = useLocation();

  /*
   * The official account (the one that answers support) can tap an order code
   * a buyer sends: it is copied and the admin Lookup opens on that order.
   * Everyone else just sees the code as text.
   */
  const isOfficialAccount = SUPPORT_HANDLES.some(
    (handle) => (profile?.username ?? '').trim().toLowerCase().replace(/^@/, '') === handle
  );
  const openOrderLookup = useCallback(
    (code: string) => {
      try {
        void navigator.clipboard?.writeText(code).catch(() => { /* no clipboard */ });
      } catch { /* no clipboard */ }
      push(`Order ${code} copied`, 'success');
      nav(`/admin/lookup?q=${encodeURIComponent(code)}`);
    },
    [nav, push]
  );

  const [messages, setMessages] = useState<Message[]>(() => cachedMessages<Message[]>(uid, convKey) ?? []);
  const [loading, setLoading] = useState(() => !cachedMessages<Message[]>(uid, convKey));
  const [text, setText] = useState(() => cachedUi<CachedUi>(uid, convKey)?.text ?? '');
  const [sending, setSending] = useState(false);

  /*
   * Support opens this thread with the order already written into the box.
   * The draft travels in history state, is typed in once, then removed from
   * the entry so a reload starts with an empty composer instead of a stale
   * half-written request.
   */
  const draftApplied = useRef(false);
  // What the box was pre-filled with, verbatim. While the text is still
  // exactly that, a tap anywhere must keep the caret at the end: the person is
  // meant to continue the sentence, not to type into the middle of it.
  const draftText = useRef<string | null>(null);

  /* Saved draft (desktop): what you typed is kept per chat in localStorage, so
     leaving and coming back never loses a half-written message. On return a
     slim bar above the composer offers Continue or Discard. */
  const draftKey = `sg_chat_draft_${id}`;
  const [storedDraft, setStoredDraft] = useState('');
  useEffect(() => {
    try {
      const v = localStorage.getItem(draftKey) || '';
      setStoredDraft(v.trim() ? v : '');
    } catch { setStoredDraft(''); }
  }, [draftKey]);
  useEffect(() => {
    if (loading) return;
    if (!text.trim()) return;
    const t = window.setTimeout(() => {
      try {
        if (localStorage.getItem(draftKey) !== text) localStorage.setItem(draftKey, text);
      } catch { /* ignore */ }
    }, 400);
    return () => window.clearTimeout(t);
  }, [text, draftKey, loading]);

  useEffect(() => {
    const draft = (location.state as { draft?: string } | null)?.draft;
    if (!draft || draftApplied.current) return;
    draftApplied.current = true;
    draftText.current = draft;
    setText(draft);
    nav(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location, nav]);
  const pinCaretEnd = !!draftText.current && text === draftText.current;

  // Put the caret after the pre-filled text once the thread has painted, so
  // typing continues the sentence instead of replacing it.
  useEffect(() => {
    if (loading || !draftApplied.current) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* unsupported */ }
  }, [loading]);

  const [conv, setConv] = useState<Conv | null>(() => cachedConv<Conv>(uid, convKey));
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarFallback, setAvatarFallback] = useState<string | null>(null);
  const [memberAvatars, setMemberAvatars] = useState<Record<string, string>>({});
  const [senderNames, setSenderNames] = useState<Record<string, string>>({});

  const [menuOpen, setMenuOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [offerOpen, setOfferOpen] = useState(() => !!cachedUi<CachedUi>(uid, convKey)?.offerOpen);
  // Desktop: the attachment menu is anchored just above the + button.
  const [attachPos, setAttachPos] = useState<{ left: number; bottom: number } | null>(null);
  useEffect(() => {
    if (!attachOpen) { setAttachPos(null); return; }
    if (!window.matchMedia('(min-width: 1024px)').matches) { setAttachPos(null); return; }
    const el = document.getElementById('chat-plus-btn');
    if (!el) return;
    const r = el.getBoundingClientRect();
    setAttachPos({ left: Math.max(12, Math.min(r.left, window.innerWidth - 280 - 12)), bottom: window.innerHeight - r.top + 8 });
  }, [attachOpen]);
  const [membersOpen, setMembersOpen] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [members, setMembers] = useState<Member[]>([]);

  // ---- Replies and reactions -------------------------------------------
  const [reactions, setReactions] = useState<Record<string, Reaction[]>>({});
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [trayFor, setTrayFor] = useState<Message | null>(null);
  const [burstId, setBurstId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  // Holding a reaction chip opens the list of who picked that emoji.
  const [whoFor, setWhoFor] = useState<{ msg: Message; emoji: string } | null>(null);
  const [reactorNames, setReactorNames] = useState<Record<string, string>>({});
  const chipPress = useRef<number | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  // The whole thread, one element: the scroll box watches it for growth so a
  // picture or a deal card can never push the newest message out of view.
  const contentRef = useRef<HTMLDivElement>(null);

  /*
   * Is the reader following the newest message? This is a sticky flag fed by
   * scroll events and by our own pinning — never a bare `scrollTop` compare at
   * the moment a message arrives, which measured the list after it had already
   * grown and so came out "not at the bottom" exactly when it was.
   */
  const stickRef = useRef(true);
  const unseenRef = useRef(0);
  const [unseen, setUnseen] = useState(0);
  const prevCount = useRef(0);
  // The first paint of a thread is placed instantly; later arrivals glide.
  // Starts true, because the layout effect runs before the mount effect.
  const firstLayout = useRef(true);
  // A smooth scroll owns the next frames; the resize guard must not cut it off.
  // It ends when the box stops moving, not after a fixed time.
  const smoothActive = useRef(false);
  const smoothCancel = useRef<(() => void) | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  // "Typing" is ephemeral: a broadcast on this thread's own channel, cleared by
  // the sender's stop signal or by a 4s timeout in case that signal is lost.
  const [typingId, setTypingId] = useState<string | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  // The first SUBSCRIBED follows the mount load. Every later one is a recovery.
  const firstSubscribe = useRef(true);
  const typingClear = useRef<number | null>(null);
  const typingStop = useRef<number | null>(null);
  const typingSentAt = useRef(0);

  // Sending always brings the thread back to the newest message, even when the
  // reader had scrolled up.
  const forcePin = useRef(false);
  // A touch only dismisses the keyboard when it was a tap, never a scroll.
  const listTouch = useRef<{ x: number; y: number; t: number } | null>(null);

  // Both gestures are decided on pointerup, so a scroll through the history
  // can never trigger them: a held finger opens the tray, a second quick tap
  // on the same bubble is the ❤️ double-tap.
  const pressRef = useRef<{ id: string; x: number; y: number } | null>(null);
  // The same finger can turn a press into a sideways drag (reply) or a scroll.
  // The bubble is translated through the DOM here, not through state, so a
  // drag never re-renders the whole thread at 60 fps.
  const swipeRef = useRef<{
    id: string;
    dx: number;
    engaged: boolean;
    el: HTMLElement;
  } | null>(null);
  const longPress = useRef<number | null>(null);
  const lastTap = useRef<{ id: string; t: number } | null>(null);
  const burstTimer = useRef<number | null>(null);
  const flashTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (longPress.current) window.clearTimeout(longPress.current);
      if (burstTimer.current) window.clearTimeout(burstTimer.current);
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      if (chipPress.current) window.clearTimeout(chipPress.current);
    },
    []
  );

  const kind = conv?.kind || 'direct';
  const isRoom = kind === 'group' || kind === 'channel';
  const isChannel = kind === 'channel';
  const canPost = !isChannel || (!!conv && conv.owner_id === user?.id);

  // The receipt belongs under the newest message you sent, like Instagram and
  // TikTok — never inside every bubble.
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  const lastMineId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].sender_id === user?.id) return messages[i].id;
    }
    return null;
  }, [messages, user?.id]);

  // ---- ONE profile source of truth for the header, the profile page and the
  // inbox. Roles are never inferred from who started the DM.
  const otherId =
    !isRoom && conv?.buyer_id && conv?.seller_id
      ? conv.buyer_id === user?.id
        ? conv.seller_id
        : conv.buyer_id
      : null;
  const isSelfChat = !!otherId && otherId === user?.id;
  const {
    profile: otherProfile,
    loading: profileLoading,
    error: profileError,
    settled: profileSettled,
    retry: retryProfile,
  } = useProfile(isSelfChat ? null : otherId);

  // The conversation row is only a display fallback. It is never treated as a
  // profile, and it can never replace a loaded profile.
  const denormName =
    conv && user ? (conv.buyer_id === user.id ? conv.seller_name : conv.buyer_name) : null;
  const denormAvatar =
    conv && user
      ? conv.buyer_id === user.id
        ? conv.seller_avatar_url
        : conv.buyer_avatar_url
      : null;

  // "Deleted account" requires proof: is_deleted from the server, or a
  // *settled* successful response that has no row, no denormalised name and no
  // error. A pending load, a failed load (RLS/network) or the first paint
  // before the conversation row arrives is never a deletion.
  const otherDeleted =
    otherProfile?.is_deleted === true ||
    (!!otherId && profileSettled && !otherProfile && !profileError && !denormName);
  // A failed read is not a deletion: keep a neutral name (never a blank header)
  // and offer Retry, rather than calling a real person "Deleted account".
  const headerFallbackName = profileError ? 'MelaSeek user' : '';
  const headerName = isSelfChat
    ? profile?.full_name || 'Saved messages'
    : otherProfile && !otherProfile.is_deleted
      ? otherProfile.full_name || denormName || 'MelaSeek user'
      : denormName || (otherDeleted ? 'Deleted account' : headerFallbackName);
  // The header shows a skeleton until a real name is known — while the
  // conversation row is still loading, while the profile loads, and on a retry.
  const headerLoading =
    !isRoom && !isSelfChat && !otherProfile && !denormName && !otherDeleted && !profileError;

  const rawAvatar = isRoom
    ? conv?.avatar_url
    : isSelfChat
      ? profile?.avatar_url
      : otherProfile?.avatar_url ?? denormAvatar;

  // Switching to another person must never keep the previous person's picture
  // on screen; staying in the same thread must never blink back to initials.
  const avatarOwner = useRef<string | null>(null);
  useEffect(() => {
    if (avatarOwner.current === otherId) return;
    avatarOwner.current = otherId;
    setAvatarUrl(null);
    setAvatarFallback(null);
  }, [otherId]);

  // Resolve through the shared resolver (thumbnail, then the original). A
  // failed resolve keeps whatever picture is already on screen.
  useEffect(() => {
    if (!rawAvatar) return;
    let alive = true;
    void resolveAvatarSources(rawAvatar).then(({ src, fallbackSrc }) => {
      if (!alive) return;
      if (src) setAvatarUrl(src);
      if (fallbackSrc) setAvatarFallback(fallbackSrc);
    });
    return () => {
      alive = false;
    };
  }, [rawAvatar]);

  /** Merge one patch into this conversation's remembered screen state. */
  const uiState = useRef<CachedUi>({ ...(startUi.current ?? {}) });
  const persistUi = useCallback(
    (patch: Partial<CachedUi>) => {
      if (!uid || !convKey) return;
      uiState.current = { ...uiState.current, ...patch };
      saveUi(uid, convKey, patch);
    },
    [uid, convKey]
  );

  const loadMessages = useCallback(async () => {
    if (!id) return;
    try {
      const { data } = await supabase
        .from('messages')
        .select('*')
        .eq('conversation_id', id)
        .order('created_at', { ascending: true });
      if (data) setMessages((prev) => mergeMessages(prev, data as Message[]));
      setLoading(false);
    } catch (e) {
      // No connection: the cached thread stays on screen as it is.
      console.error('[chat] messages failed to load', e);
      setLoading(false);
    }
  }, [id]);

  /** Merge one reaction row (from realtime or a reload) into the thread. */
  const applyReaction = useCallback((row: Reaction | null, removed?: Reaction) => {
    const next = row || removed;
    if (!next?.message_id || !next.user_id) return;
    setReactions((prev) => {
      const rest = (prev[next.message_id] || []).filter((r) => r.user_id !== next.user_id);
      if (!row) return { ...prev, [next.message_id]: rest };
      return { ...prev, [next.message_id]: [...rest, row] };
    });
  }, []);

  const loadReactions = useCallback(async () => {
    if (!id) return;
    try {
      const { data, error } = await supabase
        .from('message_reactions')
        .select('message_id,user_id,emoji,messages!inner(conversation_id)')
        .eq('messages.conversation_id', id);
      if (error) return;
      const next: Record<string, Reaction[]> = {};
      for (const row of (data as Reaction[]) || []) {
        (next[row.message_id] ||= []).push({ message_id: row.message_id, user_id: row.user_id, emoji: row.emoji });
      }
      setReactions(next);
    } catch (e) {
      // Until the reaction migration is applied this read fails; the thread
      // simply shows no reactions rather than an error.
      console.error('[chat] reactions failed to load', e);
    }
  }, [id]);

  const loadConversation = useCallback(async () => {
    if (!id || !user) return;
    const { data, error } = await supabase.from('conversations').select('*').eq('id', id).maybeSingle();
    if (error || !data) {
      // A cached conversation keeps working with no connection; only a thread
      // this device never opened goes back to the inbox.
      if (cachedConv<Conv>(uid, convKey)) return;
      push(error?.message ? `Could not open chat: ${error.message}` : 'Conversation not found', 'error');
      nav('/deals');
      return;
    }
    const row = data as Conv;
    setConv(row);
    saveConv(uid, convKey, row);

    if ((row.kind || 'direct') !== 'direct') {
      const { data: roster } = await supabase.rpc('get_conversation_members', { p_conversation: id });
      const rows = (roster as { members?: Member[] } | null)?.members;
      if (Array.isArray(rows)) {
        setMembers(rows);
        // Group members are profiles too: one batch call, one cache.
        primeProfiles(rows.map((m) => ({ id: m.id, full_name: m.full_name, username: m.username, avatar_url: m.avatar_url })));
        const urls: Record<string, string> = {};
        await Promise.all(
          rows.map(async (m) => {
            const { src } = await resolveAvatarSources(m.avatar_url);
            if (src) urls[m.id] = src;
          })
        );
        setMemberAvatars(urls);
      }
    }

    await supabase.rpc('mark_conversation_read', { p_conversation: id });
  }, [id, user, uid, convKey, nav, push]);

  useEffect(() => {
    if (!id || !user) return;
    let cancelled = false;
    // Only a thread this device never opened shows a skeleton. A cached thread
    // paints at once and refreshes underneath.
    if (!cachedMessages<Message[]>(uid, convKey)) setLoading(true);
    logMount('ChatRoom', {
      conversation: id,
      cachedMessages: cachedMessages<Message[]>(uid, convKey)?.length ?? 0,
    });

    (async () => {
      await loadConversation();
      await loadMessages();
      await loadReactions();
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
            // A delivered message ends their typing state immediately.
            setTypingId(null);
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
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'message_reactions' },
        (payload) => applyReaction(payload.new as Reaction)
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'message_reactions' },
        (payload) => applyReaction(payload.new as Reaction)
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'message_reactions' },
        (payload) => applyReaction(null, payload.old as Reaction)
      )
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const p = payload as { user_id?: string; typing?: boolean } | null;
        if (!p?.user_id || p.user_id === user.id) return;
        if (p.typing === false) {
          setTypingId(null);
          return;
        }
        setTypingId(p.user_id);
        if (typingClear.current) window.clearTimeout(typingClear.current);
        typingClear.current = window.setTimeout(() => setTypingId(null), 4000);
      })
      .subscribe((status) => {
        // A dropped socket (sleep, network change, app switch) reconnects, but
        // the events that fired in between are gone. Catch up at once instead
        // of waiting for the reader to leave and re-enter the chat.
        if (status !== 'SUBSCRIBED') return;
        if (firstSubscribe.current) {
          firstSubscribe.current = false;
          return;
        }
        void loadConversation();
        void loadMessages();
        void loadReactions();
      });

    channelRef.current = channel;

    return () => {
      cancelled = true;
      channelRef.current = null;
      setTypingId(null);
      if (typingClear.current) window.clearTimeout(typingClear.current);
      if (typingStop.current) window.clearTimeout(typingStop.current);
      supabase.removeChannel(channel);
    };
  }, [id, user, uid, convKey, loadConversation, loadMessages, loadReactions, applyReaction]);

  // Coming back from the background syncs new messages into the thread that is
  // already on screen. Nothing is cleared and the scroll position is kept.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadMessages();
        void loadReactions();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadMessages, loadReactions]);

  // Everything the person reads or types is written to the device store, so it
  // is still there after the app is killed.
  useEffect(() => {
    if (!uid || !convKey) return;
    saveMessages(uid, convKey, messages);
  }, [messages, uid, convKey]);

  useEffect(() => {
    persistUi({ offerOpen });
  }, [offerOpen, persistUi]);

  useEffect(() => {
    if (!isRoom) return;
    const missing = [...new Set(messages.map((m) => m.sender_id))].filter((sid) => !senderNames[sid]);
    if (!missing.length) return;
    let alive = true;
    void loadProfiles(missing).then(() => {
      if (!alive) return;
      setSenderNames((prev) => {
        const next = { ...prev };
        for (const sid of missing) {
          const p = getCachedProfile(sid);
          if (p) next[sid] = p.full_name || 'Member';
        }
        return next;
      });
    });
    return () => {
      alive = false;
    };
  }, [messages, isRoom, senderNames]);

  /** Re-read the reader's position from the DOM and keep the badge in step. */
  const syncStick = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const atBottom = isNearBottom(boxOf(el));
    stickRef.current = atBottom;
    if (atBottom && unseenRef.current !== 0) {
      unseenRef.current = 0;
      setUnseen(0);
    }
  }, []);

  /**
   * Scroll the message list itself (never the document) to the newest message.
   * `scrollIntoView` here could pan the page, which is exactly the white gap
   * this layout exists to prevent. An instant pin sets scrollTop directly; a
   * smooth one follows the box until it stops moving.
   */
  const pinToLatest = useCallback(
    (smooth = false) => {
      smoothCancel.current?.();
      smoothCancel.current = null;
      smoothActive.current = false;
      const el = listRef.current;
      if (!el) return;
      const top = Math.max(0, el.scrollHeight - el.clientHeight);
      if (!smooth) {
        el.scrollTop = top;
        stickRef.current = true;
        return;
      }
      smoothActive.current = true;
      el.scrollTo({ top, behavior: 'smooth' });
      smoothCancel.current = watchScrollEnd(el, () => {
        smoothActive.current = false;
        syncStick();
      });
    },
    [syncStick]
  );

  /** The new-messages pill: back to the bottom and clear the count. */
  const jumpToBottom = useCallback(() => {
    stickRef.current = true;
    unseenRef.current = 0;
    setUnseen(0);
    pinToLatest(true);
  }, [pinToLatest]);

  /*
   * The offset and the unsent text live in the device store (IndexedDB), not
   * sessionStorage — session memory dies when Android kills the backgrounded
   * app. The offset is still written, but it is never restored: a thread always
   * opens on the newest message.
   */
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    let t: number | null = null;
    const write = () => persistUi({ scrollTop: Math.round(el.scrollTop) });
    const onScroll = () => {
      if (t) window.clearTimeout(t);
      t = window.setTimeout(write, 250);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    const onHide = () => {
      if (document.visibilityState === 'hidden') write();
    };
    window.addEventListener('pagehide', write);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', write);
      document.removeEventListener('visibilitychange', onHide);
      if (t) window.clearTimeout(t);
      write();
    };
  }, [persistUi]);

  useEffect(() => {
    persistUi({ text });
  }, [text, persistUi]);

  /*
   * Entering a thread always lands on the newest message. stickRef says whether
   * the reader is following the newest message; it is fed by scroll events and
   * by our own pinning, never by a bare scrollTop compare at the moment a
   * message arrives. The observers re-anchor the bottom when the box shrinks
   * (keyboard, growing composer) or the content grows (a picture, the offer
   * card), but never while the reader is up the history.
   */
  /*
   * Hide the list on the way into a thread. It is shown again inside the first
   * layout pass, after the bottom pin has run, so no pre-pin frame is ever
   * painted. A direct style write, so the reveal costs no extra render.
   */
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.style.visibility = 'hidden';
    firstLayout.current = true;
  }, [id]);

  useEffect(() => {
    if (!id) return;
    stickRef.current = true;
    unseenRef.current = 0;
    setUnseen(0);
    const el = listRef.current;
    if (!el) return;
    const onScroll = () => {
      if (smoothActive.current) return;
      syncStick();
    };
    const reanchor = () => {
      if (smoothActive.current) return;
      if (firstLayout.current || stickRef.current) pinToLatest(firstLayout.current);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(reanchor);
    ro.observe(el);
    if (contentRef.current) ro.observe(contentRef.current);
    pinToLatest(false);
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', onScroll);
      smoothCancel.current?.();
      smoothCancel.current = null;
      smoothActive.current = false;
    };
  }, [id, pinToLatest, syncStick]);

  /*
   * New rows are placed before the browser paints them, so the thread never
   * shows a half-scrolled frame. The first pass (and a batch, such as a
   * reconnect catch-up) lands instantly; one or two arrivals glide. A reader
   * up the history is never moved: the arrivals are counted in the pill.
   */
  useLayoutEffect(() => {
    const added = messages.length - prevCount.current;
    prevCount.current = messages.length;
    const first = firstLayout.current;
    // Always cleared after the first pass, whichever branch it took.
    firstLayout.current = false;
    if (first) {
      // Cached rows are already in the DOM here, before the mount effect ran.
      stickRef.current = true;
      unseenRef.current = 0;
      setUnseen(0);
      pinToLatest(false);
      // The bottom pin has settled: show the list for this very frame.
      const el = listRef.current;
      if (el) el.style.visibility = 'visible';
      return;
    }
    if (added <= 0 && !forcePin.current) return;
    const pinned = stickRef.current || forcePin.current;
    forcePin.current = false;
    if (pinned) {
      stickRef.current = true;
      pinToLatest(added === 1 || added === 2 ? !loading : false);
      if (unseenRef.current !== 0) {
        unseenRef.current = 0;
        setUnseen(0);
      }
      return;
    }
    // The reader is up the history: count what arrived and leave them there.
    const count = nextUnseen(unseenRef.current, added, false);
    unseenRef.current = count;
    setUnseen(count);
  }, [messages.length, loading, pinToLatest]);

  // The dots must be visible the moment they appear, without yanking a reader
  // who is scrolled up back down.
  useEffect(() => {
    if (!typingId || !stickRef.current) return;
    pinToLatest(true);
  }, [typingId, pinToLatest]);

  // The thread is a locked, full-screen layout: the document itself must never
  // scroll while this route is open, or the browser can drag the page around
  // behind the keyboard. Released on the way out.
  useEffect(() => {
    if (embedded) return;
    const root = document.documentElement;
    root.classList.add('app-locked');
    document.body.classList.add('app-locked');
    window.scrollTo(0, 0);
    return () => {
      root.classList.remove('app-locked');
      document.body.classList.remove('app-locked');
    };
  }, [embedded]);

  // Track the keyboard through the visual viewport (Android Chrome + iOS).
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = window.innerHeight - vv.height - vv.offsetTop;
      setKeyboardOpen(inset > 80);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  // Opening the keyboard keeps the last message above the input bar — but only
  // for someone who was already reading the newest messages. A reader scrolled
  // up must not be dragged to the bottom by tapping the input.
  useEffect(() => {
    if (!keyboardOpen || !stickRef.current) return;
    pinToLatest(false);
  }, [keyboardOpen, pinToLatest]);

  // Opening/closing the offer composer scrolls it into view instead of leaving
  // it below the fold.
  useEffect(() => {
    if (!offerOpen) return;
    const raf = requestAnimationFrame(() => pinToLatest(true));
    return () => cancelAnimationFrame(raf);
  }, [offerOpen, pinToLatest]);

  const closePopovers = () => {
    setMenuOpen(false);
    setAttachOpen(false);
    setEmojiOpen(false);
  };

  /** Tell the other side you stopped typing (or sent). */
  const stopTyping = useCallback(() => {
    if (typingStop.current) {
      window.clearTimeout(typingStop.current);
      typingStop.current = null;
    }
    typingSentAt.current = 0;
    const ch = channelRef.current;
    if (!ch || !user) return;
    void ch.send({ type: 'broadcast', event: 'typing', payload: { user_id: user.id, typing: false } });
  }, [user]);

  /**
   * Typing, the way Instagram and TikTok do it: the dots appear as soon as the
   * other side starts writing, one throttled ping per keystroke burst, and a
   * stop signal 2.5s after the last character so they never hang.
   */
  const handleTextChange = useCallback(
    (value: string) => {
      setText(value);
      if (!value.trim()) {
        stopTyping();
        return;
      }
      const ch = channelRef.current;
      if (!ch || !user) return;
      const tick = Date.now();
      if (tick - typingSentAt.current > 1500) {
        typingSentAt.current = tick;
        void ch.send({ type: 'broadcast', event: 'typing', payload: { user_id: user.id, typing: true } });
      }
      if (typingStop.current) window.clearTimeout(typingStop.current);
      typingStop.current = window.setTimeout(stopTyping, 2500);
    },
    [user, stopTyping]
  );

  /**
   * One emoji per person per message: tapping the same one again takes it
   * back, exactly like Instagram. The bubble updates before the server
   * answers, and a failure reloads the truth instead of leaving a reaction
   * nobody else can see.
   */
  const toggleReaction = useCallback(
    async (msg: Message, emoji: string) => {
      if (!user || msg.pending || msg.id.startsWith('temp-')) return;
      const mine = (reactions[msg.id] || []).find((r) => r.user_id === user.id);
      const next = mine?.emoji === emoji ? null : emoji;
      setReactions((prev) => {
        const rest = (prev[msg.id] || []).filter((r) => r.user_id !== user.id);
        return {
          ...prev,
          [msg.id]: next
            ? [...rest, { message_id: msg.id, user_id: user.id, emoji: next }]
            : rest,
        };
      });
      if (next) navigator.vibrate?.(10);

      const { data, error } = await supabase.rpc('react_to_message', {
        p_message: msg.id,
        p_emoji: emoji,
      });
      const res = data as { error?: string } | null;
      const failure = error?.message || res?.error;
      if (failure) {
        push(failure, 'error');
        void loadReactions();
      }
    },
    [user, reactions, push, loadReactions]
  );

  /**
   * Hold a reaction chip to see exactly who picked that emoji. Names come from
   * the same shared profile cache the header uses, so a group message lists
   * real people rather than ids.
   */
  const openWho = useCallback(
    async (msg: Message, emoji: string) => {
      navigator.vibrate?.(8);
      setWhoFor({ msg, emoji });
      const ids = (reactions[msg.id] || []).map((r) => r.user_id);
      const missing = ids.filter((sid) => sid !== user?.id && !reactorNames[sid]);
      if (!missing.length) return;
      await loadProfiles(missing);
      setReactorNames((prev) => {
        const next = { ...prev };
        for (const sid of missing) {
          const p = getCachedProfile(sid);
          if (p) next[sid] = p.full_name || (p.username ? `@${p.username}` : 'MelaSeek user');
        }
        return next;
      });
    },
    [reactions, reactorNames, user?.id]
  );

  const startChipPress = useCallback(
    (msg: Message, emoji: string) => {
      if (chipPress.current) window.clearTimeout(chipPress.current);
      chipPress.current = window.setTimeout(() => {
        chipPress.current = null;
        void openWho(msg, emoji);
      }, 320);
    },
    [openWho]
  );

  const cancelChipPress = useCallback(() => {
    if (chipPress.current) {
      window.clearTimeout(chipPress.current);
      chipPress.current = null;
    }
  }, []);

  /** Drop a swipe and put the bubble back where the thread laid it out. */
  const resetSwipe = useCallback(() => {
    const s = swipeRef.current;
    swipeRef.current = null;
    if (!s?.engaged) return;
    s.el.style.transition = SWIPE_EASE;
    s.el.style.transform = '';
    const hint = s.el.parentElement?.querySelector<HTMLElement>('[data-swipe-hint]');
    if (hint) hint.style.opacity = '0';
  }, []);

  const cancelPress = useCallback(() => {
    if (longPress.current) {
      window.clearTimeout(longPress.current);
      longPress.current = null;
    }
    pressRef.current = null;
    resetSwipe();
  }, [resetSwipe]);

  /** A held finger on a bubble opens the emoji tray. */
  const startPress = useCallback((msg: Message, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Handling a bubble must not blur the composer or dismiss the keyboard.
    e.stopPropagation();
    pressRef.current = { id: msg.id, x: e.clientX, y: e.clientY };
    swipeRef.current = { id: msg.id, dx: 0, engaged: false, el: e.currentTarget as HTMLElement };
    if (longPress.current) window.clearTimeout(longPress.current);
    longPress.current = window.setTimeout(() => {
      longPress.current = null;
      pressRef.current = null;
      navigator.vibrate?.(12);
      setTrayFor(msg);
    }, 420);
  }, []);

  /**
   * One finger, three outcomes: a straight tap (double-tap heart), a still hold
   * (tray) or a sideways drag to the right (reply, Telegram-style). Scrolling
   * wins until the movement is clearly horizontal, so the history still scrolls.
   */
  const movePress = useCallback(
    (e: React.PointerEvent) => {
      const p = pressRef.current;
      const s = swipeRef.current;
      if (!p || !s) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;

      if (!s.engaged) {
        // Only a clear drag to the right is a reply; anything else is a scroll.
        if (dx < 12 || dx < Math.abs(dy)) {
          if (Math.hypot(dx, dy) > 10) cancelPress();
          return;
        }
        // A mouse drag is text selection territory, never a swipe.
        if (e.pointerType === 'mouse') return;
        // A drag is not a hold: stop the tray from opening mid-swipe.
        if (longPress.current) {
          window.clearTimeout(longPress.current);
          longPress.current = null;
        }
        s.engaged = true;
        s.el.style.transition = 'none';
      }

      const d = Math.max(0, Math.min(REPLY_SWIPE_MAX, dx));
      s.dx = d;
      s.el.style.transform = `translateX(${d}px)`;
      const hint = s.el.parentElement?.querySelector<HTMLElement>('[data-swipe-hint]');
      if (hint) hint.style.opacity = String(Math.min(1, d / REPLY_SWIPE_TRIGGER));
    },
    [cancelPress]
  );

  /** A quick second tap on the same bubble is the ❤️ double-tap. */
  const endPress = useCallback(
    (msg: Message, e: React.PointerEvent) => {
      e.stopPropagation();
      if (longPress.current) {
        window.clearTimeout(longPress.current);
        longPress.current = null;
      }
      const p = pressRef.current;
      pressRef.current = null;

      // The drag already answered the question: past the trigger it replies,
      // short of it the bubble springs back and nothing else happens.
      const s = swipeRef.current;
      if (s?.engaged) {
        // A bubble that has not reached the server cannot be quoted yet.
        const passed =
          s.dx >= REPLY_SWIPE_TRIGGER && !msg.pending && !msg.id.startsWith('temp-');
        resetSwipe();
        lastTap.current = null;
        if (passed) {
          navigator.vibrate?.(10);
          setReplyTo(msg);
          requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
        }
        return;
      }
      swipeRef.current = null;

      if (!p || p.id !== msg.id) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) return;

      const last = lastTap.current;
      if (last && last.id === msg.id && Date.now() - last.t < 320) {
        lastTap.current = null;
        setBurstId(msg.id);
        if (burstTimer.current) window.clearTimeout(burstTimer.current);
        burstTimer.current = window.setTimeout(() => setBurstId(null), 700);
        void toggleReaction(msg, '❤️');
        return;
      }
      lastTap.current = { id: msg.id, t: Date.now() };
    },
    [toggleReaction, resetSwipe]
  );

  /** Tap a quote to go back to the message it answers, and flash it once. */
  const jumpTo = useCallback((messageId: string) => {
    const list = listRef.current;
    const node = list?.querySelector<HTMLElement>(`[data-mid="${messageId}"]`);
    if (!list || !node) return;
    list.scrollTo({ top: Math.max(0, node.offsetTop - 72), behavior: 'smooth' });
    setFlashId(messageId);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashId(null), 1400);
  }, []);

  const sendMessage = async (raw?: string) => {
    const body = (raw ?? text).trim();
    if (!body || !user || !id || sending) return;

    // A pending bubble has no server id yet, so it can never be quoted.
    const replyId = replyTo && !replyTo.pending && !replyTo.id.startsWith('temp-') ? replyTo.id : null;

    if (raw === undefined) {
      setText('');
      try { localStorage.removeItem(`sg_chat_draft_${id}`); } catch { /* ignore */ }
    }
    setReplyTo(null);
    setEmojiOpen(false);
    setAttachOpen(false);
    stopTyping();
    // Keep the keyboard up: the input keeps focus through the send.
    inputRef.current?.focus({ preventScroll: true });

    const temp: Message = {
      id: `temp-${Date.now()}`,
      conversation_id: id,
      sender_id: user.id,
      content: body,
      created_at: new Date().toISOString(),
      reply_to_id: replyId,
      pending: true,
    };
    // A sent message always takes you to the newest message, wherever you were.
    forcePin.current = true;
    stickRef.current = true;
    unseenRef.current = 0;
    setUnseen(0);
    setMessages((prev) => [...prev, temp]);
    setSending(true);

    let { data, error } = await supabase.rpc('send_chat_message', {
      p_conversation: id,
      p_content: body,
      p_reply_to: replyId,
    });
    // Until the reply migration is applied the three-argument function does
    // not exist. Sending must never break for that: retry without the quote.
    if (error && /could not find the function|does not exist/i.test(error.message)) {
      const retry = await supabase.rpc('send_chat_message', { p_conversation: id, p_content: body });
      data = retry.data;
      error = retry.error;
    }
    setSending(false);
    inputRef.current?.focus({ preventScroll: true });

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

  /** The composer's reply strip: who you are answering and what they said. */
  const replyPreview = useMemo(() => {
    if (!replyTo) return null;
    const name =
      replyTo.sender_id === user?.id
        ? 'You'
        : isRoom
          ? senderNames[replyTo.sender_id] || 'Member'
          : headerName || 'MelaSeek user';
    return { name, text: replyTo.content };
  }, [replyTo, user?.id, isRoom, senderNames, headerName]);

  const handleCancelReply = useCallback(() => setReplyTo(null), []);

  const title = isRoom ? conv?.title || 'Untitled chat' : headerName;
  const memberCount = members.length || 1;
  // Presence only for a real, loaded profile: never next to "Deleted account",
  // never on a fallback while the profile is missing or failed.
  const presenceAllowed =
    !isRoom && !isSelfChat && !!otherProfile && otherProfile.is_deleted !== true;
  // Privacy is per-target: the other person's setting decides whether their
  // status is visible. Your own setting never turns a normal offline timestamp
  // into "last seen recently".
  const directStatus = usePresenceLabel(presenceAllowed ? otherId : null, true);
  const subtitle = isRoom
    ? isChannel
      ? `${memberCount} ${memberCount === 1 ? 'subscriber' : 'subscribers'}`
      : `${memberCount} ${memberCount === 1 ? 'member' : 'members'}`
    : isSelfChat
      ? 'Saved messages'
      : profileError
        ? 'Could not load profile'
        : otherDeleted
          ? ' '
          : directStatus || ' ';
  const otherVerified =
    !isRoom && (otherProfile?.is_verified ?? isVerifiedUser(otherProfile?.username));

  /** Who picked a given emoji, in the chat's own naming language. */
  const reactorLabel = (sid: string) => {
    if (sid === user?.id) return 'You';
    return (
      reactorNames[sid] ||
      getCachedProfile(sid)?.full_name ||
      (isRoom ? senderNames[sid] : null) ||
      headerName ||
      'MelaSeek user'
    );
  };

  const whoGroups = whoFor ? reactionGroups(reactions[whoFor.msg.id] || [], whoFor.emoji) : [];

  const filteredMembers = members.filter((m) => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return true;
    return (m.full_name || '').toLowerCase().includes(q) || (m.username || '').toLowerCase().includes(q);
  });

  // Each deal gets its own slot in the timeline, at its own created_at.
  const [dealRows, setDealRows] = useState<any[]>([]);
  const [dealSlots, setDealSlots] = useState<Record<string, HTMLDivElement | null>>({});
  const handleDeals = useCallback((rows: any[]) => setDealRows(rows || []), []);
  const dealSlotsByIndex = useMemo(() => {
    const map: Record<number, any[]> = {};
    for (const deal of dealRows) {
      const at = new Date(deal.created_at).getTime();
      let idx = messages.length;
      for (let i = 0; i < messages.length; i += 1) {
        const t = new Date(messages[i].created_at).getTime();
        if (!Number.isFinite(t)) continue;
        if (t > at) { idx = i; break; }
      }
      (map[idx] ||= []).push(deal);
    }
    return map;
  }, [dealRows, messages]);
  // One stable ref callback per deal id. A fresh callback on every render makes
  // React call the old one with null and the new one with the element, which
  // sets state again and loops until the screen goes white.
  const slotRefs = useRef<Record<string, (el: HTMLDivElement | null) => void>>({});
  const registerSlot = useCallback((dealId: string) => {
    if (!slotRefs.current[dealId]) {
      slotRefs.current[dealId] = (el) => {
        setDealSlots((prev) => (prev[dealId] === el ? prev : { ...prev, [dealId]: el }));
      };
    }
    return slotRefs.current[dealId];
  }, []);

  const activeDealPanel =
    conv && user && !isRoom && conv.buyer_id && conv.seller_id ? (
              <DealPanel
        conversationId={conv.id}
        me={user.id}
        buyerId={conv.buyer_id}
        sellerId={conv.seller_id}
        peerName={headerName || undefined}
        offerOpen={offerOpen}
        onOfferClose={() => setOfferOpen(false)}
        onOpenOffer={() => setOfferOpen(true)}
        onDeals={handleDeals}
        slots={dealSlots}
      />
    ) : null;

  // A "Send offer" action on someone's profile opens this thread with
  // ?offer=1, so the composer is already waiting.
  useEffect(() => {
    if (params.get('offer') === '1' && conv && (conv.kind || 'direct') === 'direct') {
      setOfferOpen(true);
    }
  }, [params, conv]);

  // Stable handlers for the memoised composer: a new message must not change
  // these identities, or the input bar would re-render (and could lose focus).
  const sendRef = useRef(sendMessage);
  useEffect(() => { sendRef.current = sendMessage; });
  const handleSend = useCallback(() => { void sendRef.current(); }, []);
  const handleAttach = useCallback(() => {
    setAttachOpen((v) => !v);
    setEmojiOpen(false);
    setMenuOpen(false);
  }, []);
  const handleEmoji = useCallback(() => {
    setEmojiOpen((v) => !v);
    setAttachOpen(false);
    setMenuOpen(false);
  }, []);

  return (
    <div className={embedded ? 'flex h-full min-h-0 flex-col overflow-hidden bg-canvas text-fg' : 'app-screen fixed inset-0 z-50 flex flex-col overflow-hidden bg-canvas text-fg'}>
      {/* HEADER — Telegram-style: back (on phones), 40px avatar, name + subline. */}
      <header className="safe-top relative shrink-0 border-b border-edge bg-canvas/80 backdrop-blur-2xl desk:bg-surface/60">
        <div className="flex items-center gap-1 px-1.5 py-2 desk:h-16 desk:px-6">
          {!embedded && (
          <button
            onClick={() => (onClose ? onClose() : nav('/deals'))}
            aria-label="Back"
            className="press grid h-10 w-10 shrink-0 place-items-center rounded-full text-fg"
          >
            <ChevronLeft size={25} strokeWidth={2.2} />
          </button>
          )}

          <button
            onClick={() => nav(`/chat/${id}/details`)}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl text-left active:bg-surface2/60"
            aria-label="Chat details"
          >
            {avatarUrl ? (
              <Avatar src={avatarUrl} fallbackSrc={avatarFallback} name={isRoom ? title : headerName} size={40} />
            ) : headerLoading ? (
              <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
            ) : isRoom ? (
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                {isChannel ? <MegaphoneIcon /> : <Users size={19} />}
              </span>
            ) : otherDeleted ? (
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 text-faint">
                <UserRound size={18} strokeWidth={1.8} />
              </span>
            ) : (
              <Avatar name={headerName} size={40} />
            )}

            <span className="min-w-0 flex-1 py-0.5">
              <span className="flex items-center gap-1">
                {headerLoading && !isRoom ? (
                  <Skeleton className="h-4 w-28" />
                ) : (
                  <span className="min-w-0 truncate text-[17px] font-semibold leading-tight tracking-tight text-fg">
                    {title}
                  </span>
                )}
                {otherVerified && <VerifiedBadge size={18} />}
              </span>
              <span className="mt-0.5 block truncate text-[11.5px] font-normal text-muted">
                {subtitle}
              </span>
            </span>
          </button>

          {profileError && (
            <button
              onClick={() => retryProfile()}
              className="press h-8 shrink-0 rounded-full bg-surface2 px-2.5 text-[11px] font-semibold text-accent"
            >
              Retry
            </button>
          )}

          <button
            onClick={() => { setMenuOpen((v) => !v); setAttachOpen(false); setEmojiOpen(false); }}
            aria-label="Chat options"
            className={`press grid h-10 w-10 shrink-0 place-items-center rounded-full ${
              menuOpen ? 'text-accent' : 'text-fg'
            }`}
          >
            <MoreVertical size={19} />
          </button>
        </div>
      </header>

      {/* MESSAGES. The relative wrapper holds the jump-to-bottom pill; the
          scroll box itself only ever moves its own scrollTop. */}
      <div className="relative flex-1 min-h-0">
      <div
        ref={listRef}
        className="h-full overflow-y-scroll overscroll-contain px-3 py-4 no-scrollbar desk:px-6 desk:py-6"
        /* The browser's own scroll anchoring fights our pinning, so it is off.
           The gutter is always reserved, so a scrollbar can never appear mid-
           paint and shift the messages sideways. The list stays hidden until
           the first layout-effect pin settles (see the effects above). */
        style={{ overflowAnchor: 'none', scrollbarGutter: 'stable', visibility: 'hidden' } as React.CSSProperties}
        /* Tapping the conversation dismisses the keyboard; scrolling must NOT.
           Only a motionless tap closes it, so a swipe keeps the keyboard up. */
        onPointerDown={(e) => {
          listTouch.current = { x: e.clientX, y: e.clientY, t: Date.now() };
        }}
        onPointerUp={(e) => {
          const start = listTouch.current;
          listTouch.current = null;
          if (!start) return;
          const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y);
          if (moved > 8 || Date.now() - start.t > 400) return;
          const el = document.activeElement;
          if (el instanceof HTMLTextAreaElement) el.blur();
        }}
        onPointerCancel={() => { listTouch.current = null; }}
      >
        {/* One wrapper for the whole thread: the observers watch it for growth. */}
        <div ref={contentRef} className="flex min-h-full flex-col">
        {loading ? (
          <div className="mx-auto w-full max-w-3xl space-y-2.5 pt-2">
            {[62, 44, 74, 38, 56, 48].map((w, i) => (
              <div key={i} className={`flex ${i % 3 === 1 ? 'justify-end' : 'justify-start'}`}>
                <div style={{ width: `${w}%` }}>
                  <Skeleton className="h-9 rounded-[18px]" />
                </div>
              </div>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center px-8">
            {isRoom ? (
              <div className="w-20 h-20 rounded-[20px] bg-surface/80 backdrop-blur shadow-lift flex items-center justify-center mb-5 ring-1 ring-hairline/10">
                <Users size={26} className="text-accent" />
              </div>
            ) : (
              <ChatKickoff size={84} className="mb-5" />
            )}
            <p className="text-[16px] font-extrabold tracking-tight text-fg">
              {isRoom ? `Welcome to ${title}` : 'No messages yet'}
            </p>
            <p className="text-[13px] text-muted mt-1.5 leading-relaxed max-w-[260px]">
              {canPost ? 'Send the first message to get things started.' : 'Only admins can post in this channel.'}
            </p>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-3xl desk:max-w-[720px]">
            {messages.map((msg, i) => {
              const slotNodes = (dealSlotsByIndex[i] || []).map((d: any) => (
                <div key={`deal-slot-${d.id}`} ref={registerSlot(d.id)} className="mx-auto max-w-3xl" />
              ));
              const isMe = msg.sender_id === user?.id;
              const day = chatDay(msg.created_at);
              const prevDay = i > 0 ? chatDay(messages[i - 1].created_at) : null;
              const prev = messages[i - 1];
              const next = messages[i + 1];
              const firstInRun = !sameRun(prev, msg) || day !== prevDay;
              const lastInRun = !sameRun(next, msg);
              const showSender = isRoom && !isMe && firstInRun;
              const mine = reactions[msg.id] || [];
              const replyMsg = msg.reply_to_id ? byId.get(msg.reply_to_id) : null;
              const labelFor = (sid: string) =>
                sid === user?.id
                  ? 'You'
                  : isRoom
                    ? senderNames[sid] || 'Member'
                    : headerName || 'MelaSeek user';

              return (
                <Fragment key={msg.id}>
                {slotNodes}
                <div data-mid={msg.id} className={firstInRun ? 'mt-2' : 'mt-0.5'}>
                  {day !== prevDay && (
                    <div className="flex justify-center py-3">
                      <span className="px-3 py-1 rounded-full bg-surface/70 backdrop-blur-md text-[11px] font-bold text-muted ring-1 ring-hairline/[0.06] shadow-sm">
                        {day}
                      </span>
                    </div>
                  )}

                  <div className={`flex items-end gap-2 ${isMe ? 'justify-end' : 'justify-start'} ${!lastInRun ? '' : 'fade-in'}`}>
                    {isRoom && !isMe && (
                      <div className="w-6 shrink-0">
                        {lastInRun ? (
                          <div className="w-6 h-6 rounded-full bg-surface/80 text-[9px] font-bold text-accent flex items-center justify-center ring-1 ring-hairline/10">
                            {initials(senderNames[msg.sender_id] || 'M')}
                          </div>
                        ) : null}
                      </div>
                    )}

                    <div className="relative min-w-0 max-w-[75%] desk:max-w-[68%]">
                      {/* Revealed by the bubble sliding over it, exactly as
                          WhatsApp/Telegram show the reply arrow mid-swipe. */}
                      <span
                        data-swipe-hint
                        aria-hidden
                        className={`pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 opacity-0 transition-opacity duration-150 ${
                          isMe ? 'text-onbrand/70' : 'text-accent'
                        }`}
                      >
                        <Reply size={17} strokeWidth={2.2} />
                      </span>
                      <div
                        onPointerDown={(e) => startPress(msg, e)}
                        onPointerMove={movePress}
                        onPointerUp={(e) => endPress(msg, e)}
                        onPointerCancel={cancelPress}
                        onContextMenu={(e) => { e.preventDefault(); setTrayFor(msg); }}
                        className={`relative w-fit max-w-full touch-pan-y select-none rounded-[18px] px-3.5 py-2 text-[15.5px] leading-[1.5] ${
                          isMe ? 'bg-solid text-onbrand desk:shadow-[0_1px_2px_rgba(0,0,0,0.06)]' : 'bg-surface2 text-fg desk:bg-surface desk:shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        } ${lastInRun ? (isMe ? 'rounded-br-[5px]' : 'rounded-bl-[5px]') : ''} ${
                          msg.pending ? 'opacity-70' : ''
                        } ${flashId === msg.id ? 'msg-flash' : ''}`}
                      >
                        {msg.reply_to_id && (
                          /* Telegram's quote block: full bubble width, a flush
                             accent bar down the whole block, the sender in the
                             accent colour and one truncated preview line. */
                          <button
                            type="button"
                            onPointerDown={keepKeyboard}
                            onClick={() => msg.reply_to_id && jumpTo(msg.reply_to_id)}
                            className={`mb-1 flex w-full min-w-0 items-stretch gap-1.5 overflow-hidden rounded-[7px] pr-2 text-left active:opacity-80 ${
                              isMe ? 'bg-onbrand/15' : 'bg-fg/[0.06]'
                            }`}
                          >
                            <span
                              className={`w-[3px] shrink-0 ${isMe ? 'bg-onbrand/70' : 'bg-accent'}`}
                            />
                            <span className="min-w-0 flex-1 py-[3px]">
                              <span
                                className={`block truncate text-[12px] font-semibold leading-tight ${
                                  isMe ? 'text-onbrand' : 'text-accent'
                                }`}
                              >
                                {replyMsg ? labelFor(replyMsg.sender_id) : 'Message'}
                              </span>
                              <span
                                className={`mt-px block truncate text-[12.5px] leading-snug ${
                                  isMe ? 'text-onbrand/75' : 'text-muted'
                                }`}
                              >
                                {replyMsg ? replyMsg.content : 'Original message'}
                              </span>
                            </span>
                          </button>
                        )}

                        {showSender && (
                          <p className="text-[12px] font-bold text-accent mb-0.5">
                            {senderNames[msg.sender_id] || 'Member'}
                          </p>
                        )}
                        {/* No clock in the bubble: it made every card taller and
                            a row of times looks like a log. The exact sent time
                            lives in the long-press sheet instead. */}
                        <p className="block whitespace-pre-wrap break-words">
                          <MessageText
                            text={msg.content}
                            onOrderCode={isOfficialAccount ? openOrderLookup : undefined}
                            onBrand={isMe}
                          />
                        </p>

                        {/* The double-tap heart, the way Instagram/TikTok burst it */}
                        {burstId === msg.id && (
                          <span className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
                            <span className="reaction-burst">
                              <Emoji char="❤️" size={52} />
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Reactions sit just under the bubble, clustered like Instagram */}
                  {mine.length > 0 && (
                    <div className={`relative -mt-1.5 flex ${isMe ? 'justify-end pr-1' : 'justify-start pl-1'}`}>
                      <div className="reaction-chip flex items-center gap-0.5 rounded-full bg-surface px-1 py-0.5 shadow-sm ring-1 ring-hairline/10">
                        {groupReactions(mine).map(({ emoji, count }) => (
                          /* Hold a chip to see who picked that emoji. */
                          <button
                            key={emoji}
                            type="button"
                            onPointerDown={() => startChipPress(msg, emoji)}
                            onPointerUp={cancelChipPress}
                            onPointerLeave={cancelChipPress}
                            onPointerCancel={cancelChipPress}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              void openWho(msg, emoji);
                            }}
                            aria-label={`${count === 1 ? '1 person reacted' : `${count} people reacted`} ${emoji}. Hold to see who.`}
                            className="flex items-center gap-0.5 rounded-full px-0.5 active:scale-95"
                          >
                            <Emoji char={emoji} size={16} />
                            {count > 1 && (
                              <span className="text-[10.5px] font-bold text-muted">{count}</span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Receipt line: one place, under the newest message you
                      sent — "Sent just now" until they open it, then
                      "Seen just now", exactly like Instagram and TikTok. */}
                  {isMe && msg.id === lastMineId && (
                    <div className="mt-1 flex justify-end pr-1 fade-in">
                      <span
                        className={`text-[11px] font-medium ${
                          !msg.pending && !isRoom && msg.is_read ? 'text-fg/75' : 'text-muted'
                        }`}
                        aria-live="polite"
                      >
                        {msg.pending
                          ? 'Sending…'
                          : msg.is_read
                            ? receiptLabel('seen', msg.read_at || msg.created_at, now)
                            : receiptLabel('sent', msg.created_at, now)}
                      </span>
                    </div>
                  )}
                </div>
                </Fragment>
              );
            })}
            {(dealSlotsByIndex[messages.length] || []).map((d: any) => (
              <div key={`deal-slot-${d.id}`} ref={registerSlot(d.id)} className="mx-auto max-w-3xl" />
            ))}

            {/* Three bouncing dots on the receiving side, exactly where their
                next message will land — the Instagram/TikTok indicator. */}
            {typingId && !isRoom && (
              <div className="fade-in mt-1 flex justify-start">
                <div
                  className="rounded-[18px] rounded-bl-[5px] bg-surface2 px-3.5 py-[13px]"
                  role="status"
                  aria-label={`${title} is typing`}
                >
                  <span className="typing-dots">
                    <i /><i /><i />
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* The offer card lives in the thread itself, so it scrolls with the
            messages instead of pinning above the composer. */}
        {!loading && <div className="mx-auto w-full max-w-3xl desk:max-w-[600px]">{activeDealPanel}</div>}
        </div>
      </div>

      {/* Waits while the reader is up the history. A press returns to the
          newest message and clears the count. */}
      {unseen > 0 && (
        <button
          type="button"
          onClick={jumpToBottom}
          aria-label={unseenLabel(unseen)}
          className="press absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full bg-surface px-3 py-1.5 text-[12px] font-semibold text-fg shadow-lift ring-1 ring-hairline/10"
        >
          <ChevronDown size={15} strokeWidth={2.4} />
          {unseenLabel(unseen)}
        </button>
      )}
      </div>

      {/* Saved draft: slim bar just above the composer (desktop). */}
      {storedDraft && !text.trim() && (
        <div className="hidden shrink-0 items-center gap-3 border-t border-edge bg-surface px-6 py-2 desk:flex">
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted">Draft saved: {storedDraft}</span>
          <button
            type="button"
            onClick={() => { setText(storedDraft); setStoredDraft(''); }}
            className="h-8 shrink-0 rounded-full bg-accent px-4 text-[13px] font-semibold text-onbrand"
          >
            Continue
          </button>
          <button
            type="button"
            onClick={() => {
              try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
              setStoredDraft('');
            }}
            className="h-8 shrink-0 rounded-full bg-surface2 px-4 text-[13px] font-semibold text-fg"
          >
            Discard
          </button>
        </div>
      )}

      {/* COMPOSER — memoised, so adding a message never re-renders (or
          re-focuses) the input. */}
      <Composer
        text={text}
        onTextChange={handleTextChange}
        onSend={handleSend}
        sending={sending}
        canPost={canPost}
        attachOpen={attachOpen}
        emojiOpen={emojiOpen}
        keyboardOpen={keyboardOpen}
        inputRef={inputRef}
        onAttach={handleAttach}
        onEmoji={handleEmoji}
        replyingTo={replyPreview}
        onCancelReply={handleCancelReply}
        pinCaretEnd={pinCaretEnd}
      />

      {/* ---------- portalled popovers (never clipped or overlapped by the thread) ---------- */}
      {menuOpen && createPortal(
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0" onClick={() => setMenuOpen(false)} />
          <div
            className="absolute right-2 w-[248px] rounded-[22px] bg-surface shadow-lift ring-1 ring-hairline/[0.07] p-1.5 sheet-in"
            style={{ top: 'calc(env(safe-area-inset-top) + 58px)' }}
          >
            <p className="px-3 pt-1.5 pb-2 text-[12px] font-medium text-muted truncate">
              {title}
            </p>
            {isRoom && (
              <MenuRow icon={<Users size={16} />} label="Members" onClick={() => { setMembersOpen(true); setMenuOpen(false); }} />
            )}
            {!isRoom && (
              <MenuRow icon={<Tag size={16} />} label="Make an offer" onClick={() => { setOfferOpen(true); setMenuOpen(false); }} />
            )}
            {otherProfile?.username && (
              <MenuRow
                icon={<AtSign size={16} />}
                label={`Copy @${otherProfile.username}`}
                onClick={() => {
                  navigator.clipboard?.writeText(`@${otherProfile?.username}`).catch(() => {});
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
            className={attachPos
              ? 'absolute w-[280px] rounded-[22px] bg-surface shadow-lift ring-1 ring-hairline/[0.07] p-1.5 sheet-in'
              : 'absolute left-2 right-2 sm:right-auto sm:w-64 rounded-[22px] bg-surface shadow-lift ring-1 ring-hairline/[0.07] p-1.5 sheet-in'}
            style={attachPos
              ? { left: attachPos.left, bottom: attachPos.bottom }
              : { bottom: 'calc(env(safe-area-inset-bottom) + 68px)' }}
          >
            {!isRoom && conv?.buyer_id && conv?.seller_id && (
              <MenuRow
                icon={<Tag size={16} />}
                label="Send a custom offer"
                hint="Escrow protected"
                onClick={() => { setOfferOpen(true); setAttachOpen(false); }}
              />
            )}
            {REVIEWS_ENABLED && !isRoom && conv?.seller_id === user?.id && (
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
              <p className="px-3 py-2.5 text-[12px] text-faint">No actions available</p>
            )}
          </div>
        </div>,
        document.body
      )}

      {emojiOpen && createPortal(
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0" onClick={() => setEmojiOpen(false)} />
          <div
            className="absolute left-2 right-2 sm:left-auto sm:w-[340px] rounded-[20px] bg-surface shadow-lift ring-1 ring-hairline/[0.07] p-2.5 sheet-in"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 68px)' }}
          >
            <div className="grid grid-cols-8 gap-0.5">
              {EMOJIS.map((e) => (
                <button
                  key={e}
                  onClick={() => setText((t) => t + e)}
                  onPointerDown={keepKeyboard}
                  className="grid h-10 place-items-center rounded-xl transition active:bg-surface2"
                  aria-label={e}
                >
                  <Emoji char={e} size={22} />
                </button>
              ))}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* REACTION TRAY — a held finger (or right-click) on a bubble. The
          emoji animate on their own, so the row reads alive, not static. */}
      {trayFor && createPortal(
        <div className="fixed inset-0 z-[82]">
          <div className="absolute inset-0" onClick={() => setTrayFor(null)} />
          <div
            className="absolute inset-x-0 px-3 sheet-in"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 84px)' }}
          >
            <div className="mx-auto flex max-w-md flex-col items-center gap-2">
              {/* With the clock gone from the bubble, the held message shows its
                  exact sent time here. */}
              <span className="rounded-full bg-surface/95 px-3 py-1 text-[12.5px] font-medium tabular-nums text-muted shadow-sm ring-1 ring-hairline/[0.08]">
                {chatDay(trayFor.created_at)} · {chatTime(trayFor.created_at)}
              </span>
              <div className="flex items-center gap-0.5 rounded-full bg-surface px-1.5 py-1 shadow-lift ring-1 ring-hairline/[0.08]">
                {QUICK_REACTIONS.map((e) => {
                  const mine = (reactions[trayFor.id] || []).find((r) => r.user_id === user?.id);
                  return (
                    <button
                      key={e}
                      onClick={() => { void toggleReaction(trayFor, e); setTrayFor(null); }}
                      onPointerDown={keepKeyboard}
                      aria-label={`React ${e}`}
                      className={`emoji-wiggle grid h-11 w-11 place-items-center rounded-full transition active:scale-90 ${
                        mine?.emoji === e ? 'bg-accent/12' : ''
                      }`}
                    >
                      <Emoji char={e} size={27} />
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setReplyTo(trayFor);
                    setTrayFor(null);
                    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
                  }}
                  onPointerDown={keepKeyboard}
                  className="flex items-center gap-2 rounded-full bg-surface px-4 py-2.5 text-[13px] font-semibold text-fg shadow-lift ring-1 ring-hairline/[0.08] active:scale-95"
                >
                  <Reply size={15} /> Reply
                </button>
                {/* Long-press is how text used to be selectable; keep a way to
                    copy without the system selection handles fighting the tray. */}
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(trayFor.content).then(
                      () => push('Message copied', 'success'),
                      () => push('Could not copy', 'error')
                    );
                    setTrayFor(null);
                  }}
                  onPointerDown={keepKeyboard}
                  className="rounded-full bg-surface px-4 py-2.5 text-[13px] font-semibold text-muted shadow-lift ring-1 ring-hairline/[0.08] active:scale-95"
                >
                  Copy
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* WHO REACTED — holding a reaction chip lists the people who picked it. */}
      {whoFor && createPortal(
        <div className="fixed inset-0 z-[84] flex items-end">
          <div
            className="absolute inset-0 bg-scrim/50 backdrop-blur-[2px] fade-in"
            onClick={() => setWhoFor(null)}
          />
          <div className="relative mx-auto flex max-h-[70vh] w-full max-w-lg flex-col rounded-t-[28px] bg-canvas shadow-apple-lg sheet-in">
            <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-hairline/40" />
            <div className="flex items-start gap-3 px-4 pb-2 pt-3">
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-extrabold tracking-tight text-fg">Reactions</p>
                <p className="mt-0.5 truncate text-[12.5px] text-muted">{whoFor.msg.content}</p>
              </div>
              <button
                onClick={() => setWhoFor(null)}
                aria-label="Close"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-muted ring-1 ring-hairline/10 active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            <div className="overflow-y-auto px-3 pb-[calc(env(safe-area-inset-bottom)+20px)]">
              {whoGroups.map(({ emoji, ids }) => (
                <div key={emoji} className="mb-1.5 rounded-2xl bg-surface/70 px-3 py-2.5">
                  <div className="mb-1 flex items-center gap-1.5">
                    <Emoji char={emoji} size={22} />
                    <span className="text-[12.5px] font-semibold tabular-nums text-muted">
                      {ids.length}
                    </span>
                  </div>
                  {ids.map((sid) => (
                    <div key={sid} className="flex items-center gap-2.5 py-1">
                      <Avatar name={reactorLabel(sid)} size={28} />
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-fg">
                        {reactorLabel(sid)}
                      </span>
                      {sid === user?.id && (
                        <span className="shrink-0 rounded-full bg-accent/12 px-2 py-0.5 text-[10px] font-bold text-accent">
                          You
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
              {whoGroups.length === 0 && (
                <p className="py-8 text-center text-[12.5px] text-faint">
                  No reactions on this message any more.
                </p>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MEMBERS */}
      {membersOpen && (
        <div className="fixed inset-0 z-[85] flex items-end">
          <div className="absolute inset-0 bg-scrim/55 backdrop-blur-[2px] fade-in" onClick={() => setMembersOpen(false)} />
          <div className="relative w-full max-w-lg mx-auto max-h-[78vh] bg-canvas rounded-t-[28px] shadow-apple-lg sheet-in flex flex-col">
            <div className="w-10 h-1 rounded-full bg-hairline/40 mx-auto mt-2.5 shrink-0" />
            <div className="flex items-center gap-3 px-4 pt-3 pb-2.5">
              {avatarUrl ? (
                <Avatar src={avatarUrl} name={conv?.title} size={44} />
              ) : (
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-solid text-onbrand"><Users size={19} /></span>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-extrabold tracking-tight truncate">{conv?.title || 'Members'}</p>
                <p className="text-[11.5px] text-faint font-semibold">
                  {members.length} {members.length === 1 ? 'member' : 'members'}
                </p>
              </div>
              <button
                onClick={() => setMembersOpen(false)}
                className="w-9 h-9 rounded-full bg-surface ring-1 ring-hairline/10 flex items-center justify-center text-muted active:scale-95"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="px-4 pb-2">
              <div className="relative">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
                <input
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                  placeholder="Search members"
                  className="w-full h-10 pl-10 pr-4 rounded-full bg-surface ring-1 ring-hairline/[0.07] outline-none focus:ring-2 focus:ring-accent/40 text-[14px]"
                />
              </div>
            </div>

            <div className="overflow-y-auto px-3 pb-6 safe-bottom">
              {filteredMembers.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-2 py-2.5 rounded-2xl active:bg-surface">
                  <Avatar src={memberAvatars[m.id] ?? m.avatar_url} name={m.full_name} size={40} ring />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <p className="text-[14px] font-bold text-fg truncate">{m.full_name || 'Member'}</p>
                      {isVerifiedUser(m.username) && <VerifiedBadge size={15} />}
                    </div>
                    <p className="text-[11.5px] text-faint truncate">
                      {m.username ? `@${m.username}` : 'MelaSeek user'}
                    </p>
                  </div>
                  {m.role === 'owner' && (
                    <span className="px-2 py-0.5 rounded-full bg-accent/12 text-accent text-[10px] font-bold">Owner</span>
                  )}
                  {m.id === user?.id && (
                    <span className="px-2 py-0.5 rounded-full bg-surface2 text-muted text-[10px] font-bold">You</span>
                  )}
                </div>
              ))}
              {filteredMembers.length === 0 && (
                <p className="text-center text-[12.5px] text-faint py-8">No member matches that search.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * A message body. Order codes (SG-XXXX-XXXX) are plain text for everyone, but
 * the official account gets a chip it can tap: the code is copied and the
 * admin Lookup opens on that order.
 */
const ORDER_CODE_RE = /(SG-[0-9A-Z]{4}-[0-9A-Z]{4})/gi;

function MessageText({
  text,
  onOrderCode,
  onBrand,
}: {
  text: string;
  onOrderCode?: (code: string) => void;
  /** The bubble is a green "mine" bubble: the chip has to invert to be seen. */
  onBrand?: boolean;
}) {
  if (!onOrderCode) return <EmojiText text={text} size={20} />;

  return (
    <>
      {text.split(ORDER_CODE_RE).map((part, i) =>
        i % 2 === 1 ? (
          <button
            key={i}
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOrderCode(part.toUpperCase());
            }}
            aria-label={`Copy order ${part} and open it in admin Lookup`}
            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 align-baseline font-mono text-[13px] font-semibold ring-1 active:scale-[0.98] ${
              onBrand
                ? 'bg-onbrand/15 text-onbrand ring-onbrand/30'
                : 'bg-accent/15 text-accent ring-accent/20'
            }`}
          >
            {part}
            <Copy size={10} strokeWidth={2.4} />
          </button>
        ) : (
          <EmojiText key={i} text={part} size={20} />
        )
      )}
    </>
  );
}

/** Never let a composer button take focus (and the keyboard) off the input. */
const keepKeyboard = (e: React.SyntheticEvent) => e.preventDefault();

/**
 * The message bar.
 *
 * Memoised on purpose: sending a message updates the thread, not the composer,
 * so this subtree does not re-render and the focused <input> is never swapped
 * or blurred — the keyboard stays open, Telegram-style.
 */
const Composer = memo(function Composer({
  text, onTextChange, onSend, sending, canPost,
  attachOpen, emojiOpen, keyboardOpen, inputRef, onAttach, onEmoji,
  replyingTo, onCancelReply, pinCaretEnd,
}: {
  text: string;
  onTextChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  canPost: boolean;
  attachOpen: boolean;
  emojiOpen: boolean;
  keyboardOpen: boolean;
  inputRef: React.RefObject<HTMLTextAreaElement>;
  onAttach: () => void;
  onEmoji: () => void;
  replyingTo: { name: string; text: string } | null;
  onCancelReply: () => void;
  /** A pre-filled draft is still untouched: keep the caret after it. */
  pinCaretEnd?: boolean;
}) {
  const caretToEnd = (el: HTMLTextAreaElement) => {
    if (!pinCaretEnd) return;
    try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* unsupported */ }
  };

  /* The box grows with the message, like a chat app: one line to start, then
     as many lines as the text needs, up to five before it scrolls. */
  const grow = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    const next = Math.min(el.scrollHeight, 132);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > 132 ? 'auto' : 'hidden';
  };
  useEffect(() => {
    if (inputRef.current) grow(inputRef.current);
  }, [text, inputRef]);
  return (
    <div
      className="relative shrink-0 border-t border-edge bg-canvas/90 px-2.5 pt-2 backdrop-blur-2xl desk:bg-surface desk:px-6 desk:pt-3"
      /* Safe-area padding only while the keyboard is closed: the input bar sits
         directly on the keyboard when it is open. */
      style={{ paddingBottom: keyboardOpen ? 8 : 'calc(8px + env(safe-area-inset-bottom))' }}
    >
      {/* The reply strip, Instagram-style: who you are answering, what they
          said, and one tap to drop it. */}
      {replyingTo && (
        <div className="mx-auto mb-2 flex max-w-3xl items-center gap-2 rounded-2xl bg-surface2/80 px-3 py-2">
          <span className="h-8 w-[3px] shrink-0 rounded-full bg-accent" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[11.5px] font-bold text-accent">
              Replying to {replyingTo.name}
            </span>
            <span className="block truncate text-[12px] text-muted">{replyingTo.text}</span>
          </span>
          <button
            type="button"
            onClick={onCancelReply}
            onPointerDown={keepKeyboard}
            aria-label="Cancel reply"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted active:bg-surface"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {!canPost ? (
        <p className="flex items-center justify-center gap-1.5 py-2.5 text-center text-[12px] font-semibold text-faint">
          <Lock size={12} /> Only admins can post in this channel
        </p>
      ) : (
        <div className="mx-auto flex max-w-3xl items-end gap-1.5 desk:w-full desk:max-w-none desk:items-center desk:rounded-full desk:border desk:border-edge desk:bg-canvas desk:px-2 desk:py-1.5">
          <button
            id="chat-plus-btn"
            type="button"
            onClick={onAttach}
            onPointerDown={keepKeyboard}
            aria-label="Attach"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
              attachOpen ? 'bg-accent/12 text-accent' : 'text-muted active:bg-surface2'
            }`}
          >
            <Plus size={22} strokeWidth={2} />
          </button>

          <div className="relative min-w-0 flex-1">
            <textarea
              ref={inputRef}
              rows={1}
              value={text}
              onChange={(e) => onTextChange(e.target.value)}
              onFocus={(e) => caretToEnd(e.currentTarget)}
              onClick={(e) => caretToEnd(e.currentTarget)}
              onKeyDown={(e) => {
                // Enter writes a new line, like the phone keyboard's return
                // key; the round button sends. Ctrl/Cmd+Enter sends quickly
                // for people on a physical keyboard.
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  onSend();
                }
              }}
              placeholder="Message"
              enterKeyHint="enter"
              autoComplete="off"
              className="block max-h-[132px] min-h-[44px] w-full resize-none rounded-[22px] bg-surface py-[11px] pl-4 pr-11 text-[15px] leading-[22px] text-fg outline-none ring-1 ring-hairline/10 transition placeholder:text-faint focus:ring-2 focus:ring-accent/40 desk:min-h-[40px] desk:rounded-full desk:bg-transparent desk:py-[9px] desk:ring-0 desk:focus:ring-0"
            />
            <button
              type="button"
              onClick={onEmoji}
              onPointerDown={keepKeyboard}
              aria-label="Emoji"
              className={`absolute bottom-[3px] right-1 flex h-9 w-9 items-center justify-center rounded-full transition ${
                emojiOpen ? 'bg-accent/12 text-accent' : 'text-faint active:bg-surface2'
              }`}
            >
              <Smile size={19} strokeWidth={1.9} />
            </button>
          </div>

          {text.trim() && (
            <button
              type="button"
              onClick={onSend}
              onPointerDown={keepKeyboard}
              onMouseDown={keepKeyboard}
              tabIndex={-1}
              aria-label="Send"
              disabled={sending}
              className="press grid h-11 w-11 shrink-0 place-items-center rounded-full bg-solid text-onbrand disabled:opacity-60"
            >
              <Send size={18} strokeWidth={2.2} className="-ml-0.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
});

/**
 * Receipt wording, the way Instagram and TikTok do it: the phrase carries the
 * meaning, so there is no tick to decode. Always relative — "Sent just now" →
 * "Seen 4 min ago" — and when the server records a read time it is the read
 * time that is measured, never the moment the message was written.
 */
function receiptLabel(state: 'sent' | 'seen', iso: string, now: number) {
  const verb = state === 'seen' ? 'Seen' : 'Sent';
  return `${verb} ${timeAgo(iso, now)}`;
}

/** One chip per emoji, with a count when more than one person picked it. */
function groupReactions(rows: Reaction[]) {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.emoji, (counts.get(r.emoji) || 0) + 1);
  return [...counts.entries()].map(([emoji, count]) => ({ emoji, count }));
}

/**
 * The same rows grouped per person in the "who reacted" sheet: the emoji that
 * was held comes first, the rest follow by how many people picked them.
 */
function reactionGroups(rows: Reaction[], preferred?: string) {
  const byEmoji = new Map<string, string[]>();
  for (const r of rows) {
    const list = byEmoji.get(r.emoji) || [];
    list.push(r.user_id);
    byEmoji.set(r.emoji, list);
  }
  return [...byEmoji.entries()]
    .map(([emoji, ids]) => ({ emoji, ids }))
    .sort((a, b) =>
      a.emoji === preferred ? -1 : b.emoji === preferred ? 1 : b.ids.length - a.ids.length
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
      onPointerDown={keepKeyboard}
      className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-2xl text-left active:bg-accent/10 transition"
    >
      <span className="w-8 h-8 rounded-full bg-accent/12 text-accent flex items-center justify-center shrink-0">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold text-fg truncate">{label}</span>
        {hint && <span className="block text-[10.5px] text-faint font-medium">{hint}</span>}
      </span>
    </button>
  );
}
