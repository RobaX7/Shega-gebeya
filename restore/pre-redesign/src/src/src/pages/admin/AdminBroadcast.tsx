import { useEffect, useState } from 'react';
import {
  Send, Image as ImageIcon, X, Loader2, Users, Bell, Trash2, Zap
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';

interface Broadcast {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  audience: string;
  popup: boolean;
  recipients: number;
  created_at: string;
}

export default function AdminBroadcast() {
  const { push } = useToast();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [popup, setPopup] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('broadcasts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);
    setHistory((data as Broadcast[]) ?? []);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const uploadImage = async (file: File) => {
    setUploading(true);
    const ext = file.name.split('.').pop() || 'png';
    const path = `broadcasts/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from('product-images')
      .upload(path, file, { upsert: false, cacheControl: '3600' });
    setUploading(false);
    if (error) return push(error.message, 'error');
    const { data } = supabase.storage.from('product-images').getPublicUrl(path);
    setImageUrl(data.publicUrl);
    push('Image attached', 'success');
  };

  const send = async () => {
    if (!title.trim()) return push('Add a title', 'error');
    const mode = popup ? 'a POPUP on every user\'s home screen' : 'the notification list only';
    if (!confirm(`Send to all active users as ${mode}?`)) return;
    setSending(true);
    const { error } = await supabase.rpc('admin_send_broadcast', {
      p_title: title.trim(),
      p_body: body.trim(),
      p_image_url: imageUrl,
      p_audience: 'all',
      p_popup: popup
    });
    setSending(false);
    if (error) return push(error.message, 'error');
    push('Broadcast sent', 'success');
    setTitle('');
    setBody('');
    setImageUrl(null);
    setPopup(false);
    load();
  };

  const del = async (b: Broadcast) => {
    if (!confirm(`Delete broadcast "${b.title}" from history?`)) return;
    await supabase.from('broadcasts').delete().eq('id', b.id);
    push('Deleted', 'success');
    load();
  };

  return (
    <div>
      <h2 className="font-bold">Broadcast</h2>
      <p className="text-[11px] text-ink-500 mt-1">
        Send a notification to every active user.
      </p>

      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card space-y-3">
        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">Title</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New stock added!"
            className="inp"
            maxLength={80}
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">Message</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Fresh Proton VPN keys just landed. Grab yours before they sell out."
            rows={3}
            className="inp"
            maxLength={300}
          />
        </label>

        <div>
          <span className="text-xs font-semibold text-ink-700 mb-1 block">
            Image (optional)
          </span>
          {imageUrl ? (
            <div className="relative rounded-xl overflow-hidden">
              <img src={imageUrl} alt="" className="w-full h-40 object-cover" />
              <button
                onClick={() => setImageUrl(null)}
                className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 backdrop-blur text-white flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <label className="flex items-center justify-center gap-2 h-24 rounded-xl border-2 border-dashed border-ink-900/10 text-ink-500 text-xs font-semibold active:bg-ink-900/[0.03] transition cursor-pointer">
              {uploading ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Uploading…
                </>
              ) : (
                <>
                  <ImageIcon size={14} />
                  Tap to add image
                </>
              )}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadImage(f);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>

        {/* Popup toggle */}
        <button
          onClick={() => setPopup(!popup)}
          className={`w-full p-3 rounded-2xl border flex items-center gap-3 text-left transition ${
            popup ? 'border-brand-500 bg-brand-50' : 'border-ink-900/10 bg-white'
          }`}
        >
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              popup ? 'bg-brand-500 text-white' : 'bg-ink-900/5 text-ink-500'
            }`}
          >
            <Zap size={18} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold">Popup on home screen</p>
            <p className="text-[11px] text-ink-500 mt-0.5">
              {popup
                ? 'Shows as a full-screen card users must dismiss.'
                : 'Goes to the bell / notifications list only.'}
            </p>
          </div>
          <div
            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
              popup ? 'bg-brand-500 border-brand-500' : 'border-ink-900/20'
            }`}
          >
            {popup && <div className="w-2 h-2 rounded-full bg-white" />}
          </div>
        </button>

        <button
          disabled={sending || !title.trim()}
          onClick={send}
          className="w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
        >
          {sending ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              Sending…
            </>
          ) : (
            <>
              <Send size={16} />
              {popup ? 'Send popup to all users' : 'Send to all users'}
            </>
          )}
        </button>
      </div>

      <section className="mt-6">
        <h3 className="text-[13px] font-bold tracking-tight flex items-center gap-1.5">
          <Bell size={13} />
          Sent history
        </h3>

        {loading ? (
          <p className="mt-3 text-xs text-ink-500">Loading…</p>
        ) : history.length === 0 ? (
          <p className="mt-3 text-xs text-ink-500">No broadcasts yet.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {history.map((b) => (
              <div key={b.id} className="bg-white rounded-2xl p-3 shadow-card flex gap-3">
                {b.image_url && (
                  <img
                    src={b.image_url}
                    alt=""
                    className="w-14 h-14 rounded-xl object-cover shrink-0"
                  />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-semibold truncate">{b.title}</p>
                    {b.popup && (
                      <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-brand-500 text-white">
                        popup
                      </span>
                    )}
                  </div>
                  {b.body && (
                    <p className="text-[11px] text-ink-500 line-clamp-2 mt-0.5">
                      {b.body}
                    </p>
                  )}
                  <div className="mt-1.5 flex items-center gap-2 text-[10px] text-ink-500">
                    <span className="flex items-center gap-1">
                      <Users size={10} />
                      {b.recipients} recipient{b.recipients !== 1 ? 's' : ''}
                    </span>
                    <span>·</span>
                    <span>{new Date(b.created_at).toLocaleString()}</span>
                  </div>
                </div>
                <button
                  onClick={() => del(b)}
                  className="p-2 rounded-lg bg-red-50 text-red-600 shrink-0 self-start"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
