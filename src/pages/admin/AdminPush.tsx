import { useEffect, useState } from 'react';
import { Send, Loader2, Users, Hash, User, BellRing, CheckCircle2, AlertTriangle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';

type Target = 'all' | 'topic' | 'users';

interface LogRow {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  target: string;
  topic: string | null;
  user_ids: string[] | null;
  token_count: number;
  success_count: number;
  failure_count: number;
  status: string;
  error: string | null;
  sent_at: string;
}

/** Calls the send-push edge function, which holds the Firebase key. */
async function sendPush(payload: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('send-push', { body: payload });
  if (error) {
    let message = error.message;
    try {
      const ctx = await (error as unknown as { context?: Response }).context?.json();
      if (ctx?.message) message = ctx.message;
      else if (ctx?.error) message = ctx.error;
    } catch {
      /* keep the plain message */
    }
    return { ok: false as const, message };
  }
  if (data?.error) return { ok: false as const, message: data.message ?? data.error };
  return { ok: true as const, data };
}

export default function AdminPush() {
  const { push } = useToast();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [pairs, setPairs] = useState<{ k: string; v: string }[]>([{ k: '', v: '' }]);
  const [target, setTarget] = useState<Target>('all');
  const [topic, setTopic] = useState('all');
  const [userIds, setUserIds] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('push_notification_log')
      .select('*')
      .order('sent_at', { ascending: false })
      .limit(30);
    if (error) push(error.message, 'error');
    setHistory((data as LogRow[]) ?? []);
    setLoading(false);
  };

  // Products added in the last two days. They are offered as ONE suggested
  // message; nothing is sent to users until the admin approves it here.
  const [suggestion, setSuggestion] = useState<{ key: string; count: number; title: string; body: string } | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string>(() => {
    try { return localStorage.getItem('push_suggestion_dismissed') || ''; } catch { return ''; }
  });

  useEffect(() => {
    (async () => {
      const since = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
      const { data } = await supabase
        .from('products')
        .select('id, name, created_at')
        .gte('created_at', since)
        .eq('is_active', true)
        .eq('is_listed', true)
        .order('created_at', { ascending: false })
        .limit(50);
      const rows = (data ?? []) as { id: string; name: string }[];
      if (rows.length === 0) { setSuggestion(null); return; }
      const names = rows
        .slice(0, 3)
        .map((r) => (r.name || 'A product').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      const title = rows.length === 1 ? 'New on MelaSeek' : `New on MelaSeek: ${rows.length} products`;
      const body = rows.length === 1
        ? `${names[0]} is now available. Tap to see it.`
        : `${names.join(', ')}${rows.length > 3 ? ` and ${rows.length - 3} more` : ''}. Tap to browse.`;
      setSuggestion({ key: rows[0].id, count: rows.length, title, body });
    })();
  }, []);

  const dismissSuggestion = () => {
    if (!suggestion) return;
    try { localStorage.setItem('push_suggestion_dismissed', suggestion.key); } catch { /* ignore */ }
    setDismissedKey(suggestion.key);
  };

  const sendSuggestion = async () => {
    if (!suggestion || sending) return;
    if (!window.confirm('Send this ONE notification to all users?')) return;
    setSending(true);
    const res = await sendPush({
      title: suggestion.title,
      body: suggestion.body,
      target: 'all',
      data: { url: '/products' }
    });
    setSending(false);
    if (!res.ok) return push(res.message, 'error');
    push('Suggestion sent', 'success');
    dismissSuggestion();
    load();
  };

  useEffect(() => {
    load();
  }, []);

  const data = () => {
    const out: Record<string, string> = {};
    for (const p of pairs) {
      if (p.k.trim()) out[p.k.trim()] = p.v;
    }
    return out;
  };

  const targetLabel = () => {
    if (target === 'users') {
      const n = userIds.split(/[\s,]+/).filter(Boolean).length;
      return `${n} user${n === 1 ? '' : 's'}`;
    }
    if (target === 'topic') return `topic "${topic || 'all'}"`;
    return 'every user on topic "all"';
  };

  const askConfirm = () => {
    if (!title.trim()) return push('Add a title', 'error');
    if (target === 'users' && !userIds.trim()) return push('Add a user id', 'error');
    setConfirming(true);
  };

  const send = async () => {
    setConfirming(false);
    setSending(true);
    setResult(null);
    const res = await sendPush({
      title: title.trim(),
      body: body.trim(),
      image_url: imageUrl.trim() || null,
      data: data(),
      target,
      topic: target === 'topic' ? topic.trim() : undefined,
      user_ids:
        target === 'users'
          ? userIds.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)
          : undefined
    });
    setSending(false);
    if (!res.ok) {
      setResult({ ok: false, text: res.message });
      push(res.message, 'error');
      load();
      return;
    }
    const ok = res.data.success_count ?? 0;
    const bad = res.data.failure_count ?? 0;
    setResult({
      ok: bad === 0,
      text: `Sent. ${ok} delivered${bad ? `, ${bad} failed` : ''}.`
    });
    push('Push sent', 'success');
    setTitle('');
    setBody('');
    setImageUrl('');
    setPairs([{ k: '', v: '' }]);
    load();
  };

  return (
    <div>
      <h2 className="font-bold flex items-center gap-2">
        <BellRing size={16} /> Push notifications
      </h2>
      <p className="text-[11px] text-ink-500 mt-1">
        Send a real phone notification through Firebase. Only admins can send.
      </p>

      {suggestion && suggestion.key !== dismissedKey && (
        <div className="mt-4 rounded-2xl border border-brand-200 bg-brand-50 p-4">
          <p className="flex items-center gap-1.5 text-[12px] font-bold text-brand-700">
            <AlertTriangle size={13} /> Suggested notification · {suggestion.count}{' '}
            new {suggestion.count === 1 ? 'product' : 'products'}
          </p>
          <p className="mt-2 text-sm font-semibold text-ink-900">{suggestion.title}</p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-700">{suggestion.body}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={sendSuggestion}
              disabled={sending}
              className="h-9 rounded-full bg-brand-600 px-4 text-xs font-semibold text-white disabled:opacity-60"
            >
              {sending ? 'Sending…' : 'Send as one message'}
            </button>
            <button
              type="button"
              onClick={() => { setTitle(suggestion.title); setBody(suggestion.body); }}
              className="h-9 rounded-full bg-white px-4 text-xs font-semibold text-ink-700 shadow-sm"
            >
              Use in the form
            </button>
            <button
              type="button"
              onClick={dismissSuggestion}
              className="h-9 rounded-full px-3 text-xs font-semibold text-ink-500"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 bg-white rounded-2xl p-4 shadow-card space-y-3">
        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">Title</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New stock added!"
            className="inp"
            maxLength={120}
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">Message</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Fresh keys just landed. Grab yours before they sell out."
            rows={3}
            className="inp"
            maxLength={500}
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-ink-700 mb-1 block">Image URL (optional)</span>
          <input
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://…"
            className="inp"
            inputMode="url"
          />
        </label>

        <div>
          <span className="text-xs font-semibold text-ink-700 mb-1 block">
            Custom data (optional)
          </span>
          <div className="space-y-2">
            {pairs.map((p, i) => (
              <div key={i} className="flex gap-2">
                <input
                  value={p.k}
                  onChange={(e) =>
                    setPairs(pairs.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))
                  }
                  placeholder="key, e.g. url"
                  className="inp flex-1"
                  maxLength={64}
                />
                <input
                  value={p.v}
                  onChange={(e) =>
                    setPairs(pairs.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))
                  }
                  placeholder="value"
                  className="inp flex-1"
                  maxLength={500}
                />
              </div>
            ))}
          </div>
          <button
            onClick={() => setPairs([...pairs, { k: '', v: '' }])}
            className="mt-2 text-[11px] font-semibold text-brand-700"
          >
            + Add another key
          </button>
        </div>

        <div>
          <span className="text-xs font-semibold text-ink-700 mb-1 block">Send to</span>
          <div className="grid grid-cols-3 gap-2">
            {[
              { key: 'all', label: 'All users', icon: Users },
              { key: 'topic', label: 'Topic', icon: Hash },
              { key: 'users', label: 'User', icon: User }
            ].map((opt) => (
              <button
                key={opt.key}
                onClick={() => setTarget(opt.key as Target)}
                className={`h-11 rounded-xl border flex items-center justify-center gap-1.5 text-[11px] font-semibold transition ${
                  target === opt.key
                    ? 'border-brand-500 bg-brand-50 text-brand-700'
                    : 'border-ink-900/10 bg-white text-ink-600'
                }`}
              >
                <opt.icon size={13} />
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[10.5px] text-ink-500 mt-1.5">
            All users sends to topic “all”. The app subscribes to it on start.
          </p>
        </div>

        {target === 'topic' && (
          <label className="block">
            <span className="text-xs font-semibold text-ink-700 mb-1 block">Topic</span>
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="all"
              className="inp"
            />
          </label>
        )}

        {target === 'users' && (
          <label className="block">
            <span className="text-xs font-semibold text-ink-700 mb-1 block">
              User id (one or more, comma separated)
            </span>
            <textarea
              value={userIds}
              onChange={(e) => setUserIds(e.target.value)}
              placeholder="00000000-0000-0000-0000-000000000000"
              rows={2}
              className="inp font-mono text-[11px]"
            />
          </label>
        )}

        <button
          disabled={sending || !title.trim()}
          onClick={askConfirm}
          className="w-full h-12 rounded-2xl bg-brand-600 text-white font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
        >
          {sending ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Sending…
            </>
          ) : (
            <>
              <Send size={16} /> Send push
            </>
          )}
        </button>

        {result && (
          <div
            className={`rounded-xl p-3 text-[12px] font-semibold flex items-start gap-2 ${
              result.ok ? 'bg-brand-50 text-brand-700' : 'bg-red-50 text-red-600'
            }`}
          >
            {result.ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
            <span>{result.text}</span>
          </div>
        )}
      </div>

      <section className="mt-6">
        <h3 className="text-[13px] font-bold tracking-tight flex items-center gap-1.5">
          <BellRing size={13} /> Sent history
        </h3>

        {loading ? (
          <p className="mt-3 text-xs text-ink-500">Loading…</p>
        ) : history.length === 0 ? (
          <p className="mt-3 text-xs text-ink-500">No push messages yet.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {history.map((h) => (
              <div key={h.id} className="bg-white rounded-2xl p-3 shadow-card flex gap-3">
                {h.image_url && (
                  <img src={h.image_url} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-sm font-semibold truncate">{h.title}</p>
                    <span
                      className={`text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full ${
                        h.status === 'sent'
                          ? 'bg-brand-500 text-white'
                          : h.status === 'no_tokens'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-red-100 text-red-600'
                      }`}
                    >
                      {h.status}
                    </span>
                  </div>
                  {h.body && <p className="text-[11px] text-ink-500 line-clamp-2 mt-0.5">{h.body}</p>}
                  <div className="mt-1.5 flex items-center gap-2 text-[10px] text-ink-500 flex-wrap">
                    <span className="flex items-center gap-1">
                      <Users size={10} />
                      {h.target === 'users' ? `${h.token_count} device${h.token_count === 1 ? '' : 's'}` : `topic “${h.topic ?? 'all'}”`}
                    </span>
                    <span>·</span>
                    <span>
                      {h.success_count} ok / {h.failure_count} failed
                    </span>
                    <span>·</span>
                    <span>{new Date(h.sent_at).toLocaleString()}</span>
                  </div>
                  {h.error && <p className="text-[10px] text-red-600 mt-1 break-words">{h.error}</p>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {confirming && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-3xl p-4 space-y-3">
            <h3 className="font-bold text-[15px]">Send this notification?</h3>
            <div className="rounded-2xl bg-ink-900/[0.04] p-3">
              <p className="text-sm font-semibold">{title}</p>
              {body && <p className="text-[11px] text-ink-500 mt-0.5 line-clamp-3">{body}</p>}
            </div>
            <p className="text-[11.5px] text-ink-600">
              This sends to <b>{targetLabel()}</b>. You cannot undo it.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirming(false)}
                className="flex-1 h-11 rounded-2xl border border-ink-900/10 font-semibold text-[12.5px]"
              >
                Cancel
              </button>
              <button
                onClick={send}
                className="flex-1 h-11 rounded-2xl bg-brand-600 text-white font-semibold text-[12.5px]"
              >
                Yes, send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
