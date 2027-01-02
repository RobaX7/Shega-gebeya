import { useEffect, useRef, useState } from 'react';
import {
  X, MessageSquare, Users, Megaphone, Search, Loader2, Camera, Check, ChevronLeft,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import Avatar from '@/components/ui/Avatar';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { initials } from '@/lib/utils';

type Mode = 'menu' | 'direct' | 'group' | 'channel';

interface Found {
  id: string;
  full_name: string | null;
  username: string;
  avatar_url: string | null;
  email: string;
}

interface Props {
  open: boolean;
  offer?: boolean;
  onClose: () => void;
  onCreated: (conversationId: string, kind?: 'direct' | 'group' | 'channel', offer?: boolean) => void;
}

export default function NewChatSheet({ open, offer = false, onClose, onCreated }: Props) {
  const { user } = useAuth();
  const { push } = useToast();
  const [mode, setMode] = useState<Mode>('menu');
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Found[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Found[]>([]);
  const [title, setTitle] = useState('');
  const [avatarKey, setAvatarKey] = useState<string | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMode(offer ? 'direct' : 'menu');
    setQ('');
    setResults([]);
    setSelected([]);
    setTitle('');
    setAvatarKey(null);
    setAvatarPreview(null);
    setBusy(false);
  }, [open, offer]);

  useEffect(() => {
    if (!open || (mode !== 'direct' && mode !== 'group' && mode !== 'channel')) return;
    const query = q.trim();
    if (query.length < 2) { setResults([]); setSearching(false); return; }

    setSearching(true);
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('search_users', { p_query: query });
      setSearching(false);
      if (error) return;
      const res = data as { users?: Found[]; error?: string } | null;
      if (res?.error) return;
      setResults(res?.users ?? []);
    }, 280);

    return () => clearTimeout(t);
  }, [q, mode, open]);

  if (!open) return null;

  const startDirect = async (person: Found) => {
    setBusy(true);
    const { data, error } = await supabase.rpc('start_direct_conversation', { p_user: person.id });
    setBusy(false);
    const res = data as { conversation_id?: string; error?: string } | null;
    if (error) return push(error.message, 'error');
    if (res?.error) return push(res.error, 'error');
    if (res?.conversation_id) { onCreated(res.conversation_id, 'direct', offer); onClose(); }
  };

  const pickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (file.size > 1024 * 1024) return push('Image is too large. Max size is 1MB.', 'error');
    setUploading(true);
    try {
      const ext = file.name.split('.').pop() || 'png';
      const fileName = `${user.id}/room-${Date.now()}.${ext}`;
      const { data, error } = await supabase.functions.invoke('r2-upload', {
        body: { fileName, contentType: file.type },
      });
      if (error || !data?.uploadUrl) throw new Error('Could not start the upload');
      const put = await fetch(data.uploadUrl, {
        method: 'PUT', body: file, headers: { 'Content-Type': file.type },
      });
      if (!put.ok) throw new Error('Upload failed');
      setAvatarKey(data.fileKey);
      setAvatarPreview(URL.createObjectURL(file));
    } catch (err) {
      push((err as Error).message || 'Upload failed', 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const createRoom = async () => {
    if (title.trim().length < 2) return push('Give it a name first', 'error');
    if (!selected.length) return push('Add at least one member', 'error');
    setBusy(true);
    const { data, error } = await supabase.rpc('create_group_chat', {
      p_kind: mode === 'channel' ? 'channel' : 'group',
      p_title: title.trim(),
      p_avatar: avatarKey,
      p_member_ids: selected.map((s) => s.id),
    });
    setBusy(false);
    const res = data as { conversation_id?: string; error?: string } | null;
    if (error) return push(error.message, 'error');
    if (res?.error) return push(res.error, 'error');
    if (res?.conversation_id) { onCreated(res.conversation_id, mode === 'channel' ? 'channel' : 'group', false); onClose(); }
  };

  const isRoomMode = mode === 'group' || mode === 'channel';

  return (
    <div className="fixed inset-0 z-[70] flex items-end">
      <div className="absolute inset-0 bg-scrim/55 fade-in" onClick={onClose} />
      <div className="relative w-full max-h-[88vh] bg-surface rounded-t-[28px] shadow-apple-lg sheet-in flex flex-col">
        {/* head */}
        <div className="flex items-center gap-2 px-4 pt-4 pb-2">
          {mode !== 'menu' ? (
            <button
              onClick={() => { setMode('menu'); setQ(''); setResults([]); }}
              className="w-9 h-9 rounded-full bg-surface2 flex items-center justify-center text-muted active:scale-95"
            >
              <ChevronLeft size={18} />
            </button>
          ) : (
            <div className="w-9" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-[18px] font-extrabold tracking-tight text-fg">
              {offer && mode === 'direct'
                ? 'Make an offer'
                : mode === 'menu' ? 'New' : mode === 'direct' ? 'New chat' : mode === 'group' ? 'New group' : 'New channel'}
            </p>
            <p className="text-[12px] text-muted font-medium">
              {offer && mode === 'direct'
                ? 'Pick the person, then set your price'
                : mode === 'menu'
                  ? 'Start a chat, group or channel'
                  : mode === 'direct'
                    ? 'Find someone by username or email'
                    : 'Name it, add people, set a photo'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-surface2 flex items-center justify-center text-muted active:scale-95"
          >
            <X size={17} />
          </button>
        </div>

        <div className="overflow-y-auto px-4 pb-6 pt-1 safe-bottom">
          {mode === 'menu' && (
            <div className="space-y-2">
              <Row
                icon={<MessageSquare size={19} />}
                title="New chat"
                subtitle="Message anyone on MelaSeek"
                onClick={() => setMode('direct')}
              />
              <Row
                icon={<Users size={19} />}
                title="New group"
                subtitle="Everyone can post and reply"
                onClick={() => setMode('group')}
              />
              <Row
                icon={<Megaphone size={19} />}
                title="New channel"
                subtitle="Only you post, others read"
                onClick={() => setMode('channel')}
              />
            </div>
          )}

          {isRoomMode && (
            <div className="flex items-center gap-3 mb-4">
              <button
                onClick={() => fileRef.current?.click()}
                className="relative w-16 h-16 rounded-full bg-accent/12 text-accent flex items-center justify-center overflow-hidden active:scale-95 transition"
              >
                {avatarPreview ? (
                  <img src={avatarPreview} alt="" className="w-full h-full object-cover" />
                ) : (
                  <Camera size={22} />
                )}
                {uploading && (
                  <span className="absolute inset-0 bg-scrim/55 flex items-center justify-center">
                    <Loader2 size={18} className="animate-spin text-onink" />
                  </span>
                )}
              </button>
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-fg">Chat photo</p>
                <p className="text-[11.5px] text-muted">Optional · square image</p>
              </div>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickAvatar} />
            </div>
          )}

          {isRoomMode && (
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={mode === 'channel' ? 'Channel name' : 'Group name'}
              maxLength={60}
              className="w-full h-12 px-4 rounded-2xl bg-surface2 border border-transparent focus:border-accent/40 focus:bg-surface outline-none text-[15px] mb-3"
            />
          )}

          {isRoomMode && selected.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {selected.map((s) => (
                <button
                  key={s.id}
                  onClick={() => setSelected((prev) => prev.filter((x) => x.id !== s.id))}
                  className="flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-accent/12 text-accent text-[12px] font-bold"
                >
                  <span className="w-5 h-5 rounded-full bg-surface/70 flex items-center justify-center text-[10px] overflow-hidden">
                    {initials(s.full_name)}
                  </span>
                  {s.full_name || s.username || s.email}
                  <X size={11} />
                </button>
              ))}
            </div>
          )}

          {mode !== 'menu' && (
            <div className="relative mb-3">
              <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search username or email…"
                autoFocus
                className="w-full h-12 pl-11 pr-4 rounded-2xl bg-surface2 border border-transparent focus:border-accent/40 focus:bg-surface outline-none text-[14.5px]"
              />
              {searching && (
                <Loader2 size={16} className="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-muted" />
              )}
            </div>
          )}

          {mode !== 'menu' && (
            <div className="space-y-0.5">
              {q.trim().length < 2 ? (
                <p className="text-[12.5px] text-muted text-center py-6">
                  Type at least 2 characters to search.
                </p>
              ) : !searching && results.length === 0 ? (
                <p className="text-[12.5px] text-muted text-center py-6">No one found.</p>
              ) : (
                results
                  .filter((r) => !selected.some((s) => s.id === r.id))
                  .map((r) => (
                    <div key={r.id} className="flex items-center gap-3 px-1 py-2">
                      <Avatar src={r.avatar_url} name={r.full_name} email={r.email} size={44} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-bold text-fg truncate">
                          {r.full_name || r.username || r.email}
                        </p>
                        <p className="text-[11.5px] text-muted truncate">
                          {r.username ? `@${r.username}` : r.email}
                        </p>
                      </div>
                      <button
                        disabled={busy}
                        onClick={() =>
                          mode === 'direct'
                            ? startDirect(r)
                            : setSelected((prev) => [...prev, r])
                        }
                        className="shrink-0 h-9 px-3.5 rounded-full bg-solid text-onbrand text-[12px] font-bold active:scale-95 transition disabled:opacity-50 flex items-center gap-1.5"
                      >
                        {mode === 'direct' ? 'Chat' : <><Check size={13} strokeWidth={3} /> Add</>}
                      </button>
                    </div>
                  ))
              )}
            </div>
          )}

          {isRoomMode && (
            <button
              onClick={createRoom}
              disabled={busy || title.trim().length < 2 || selected.length === 0}
              className="mt-4 w-full h-12 rounded-2xl bg-solid text-onbrand text-[15px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-40 shadow-float"
            >
              {busy ? <Loader2 size={17} className="animate-spin" /> : null}
              {mode === 'channel' ? 'Create channel' : 'Create group'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({
  icon, title, subtitle, onClick,
}: { icon: React.ReactNode; title: string; subtitle: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3.5 p-3 rounded-2xl active:bg-surface2 transition text-left"
    >
      <span className="w-12 h-12 rounded-2xl bg-accent/12 text-accent flex items-center justify-center shrink-0">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[14.5px] font-bold text-fg">{title}</span>
        <span className="block text-[11.5px] text-muted font-medium">{subtitle}</span>
      </span>
    </button>
  );
}
