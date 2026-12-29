import Header from '@/components/Header';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, X, CheckCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';

interface Notification {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  read: boolean;
  created_at: string;
}

export default function Notifications() {
  const { user } = useAuth();
  const { push } = useToast();
  const nav = useNavigate();
  const [rows, setRows] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!user) return;
    setLoading(true);
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(100);
    setRows((data as Notification[]) ?? []);
    setLoading(false);

    // Mark all as read as soon as the user opens this screen
    supabase.rpc('mark_all_notifications_read').then(() => {
      window.dispatchEvent(new Event('notifications-change'));
    });
  };

  useEffect(() => {
    load();
  }, [user]);

  const dismiss = async (id: string) => {
    const prev = rows;
    setRows((r) => r.filter((x) => x.id !== id));
    const { error } = await supabase.rpc('delete_notification', { p_id: id });
    if (error) {
      setRows(prev);
      push(error.message, 'error');
      return;
    }
    window.dispatchEvent(new Event('notifications-change'));
  };

  const clearAll = async () => {
    if (!user) return;
    if (!confirm('Clear all notifications?')) return;
    const ids = rows.map((r) => r.id);
    setRows([]);
    await supabase.from('notifications').delete().in('id', ids);
    window.dispatchEvent(new Event('notifications-change'));
    push('Cleared', 'success');
  };

  return (
    <div className="min-h-screen bg-white pb-24">
      <Header desktopOnly />
      <header className="sticky lg:static top-0 bg-white/95 backdrop-blur z-20 safe-top border-b border-ink-900/[0.06]">
        <div className="px-4 py-3 flex items-center gap-3 lg:max-w-3xl lg:mx-auto">
          <button
            onClick={() => nav(-1)}
            className="w-9 h-9 rounded-full bg-ink-900/5 flex items-center justify-center"
          >
            <ArrowLeft size={16} />
          </button>
          <h1 className="font-bold flex-1">Notifications</h1>
          {rows.length > 0 && (
            <button
              onClick={clearAll}
              className="h-8 px-3 rounded-full bg-ink-900/5 text-[11px] font-semibold text-ink-700 active:bg-ink-900/10 transition"
            >
              Clear all
            </button>
          )}
        </div>
      </header>

      <div className="px-4 pt-4 lg:max-w-3xl lg:mx-auto">
        {loading ? (
          <p className="text-sm text-ink-500 py-8 text-center">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="text-center py-20">
            <div className="w-20 h-20 rounded-3xl bg-ink-900/5 flex items-center justify-center mx-auto">
              <Bell size={26} className="text-ink-400" />
            </div>
            <p className="mt-4 font-semibold text-sm">You're all caught up</p>
            <p className="text-xs text-ink-500 mt-1">
              New updates will show up here.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {rows.map((n) => (
              <div
                key={n.id}
                className={`rounded-2xl p-3 flex gap-3 border ${
                  n.read
                    ? 'bg-white border-ink-900/[0.06]'
                    : 'bg-brand-50/60 border-brand-200'
                }`}
              >
                {n.image_url && (
                  <img
                    src={n.image_url}
                    alt=""
                    className="w-16 h-16 rounded-xl object-cover shrink-0"
                  />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start gap-2">
                    <p className="text-sm font-bold flex-1 leading-snug">
                      {n.title}
                    </p>
                    {!n.read && (
                      <span className="w-2 h-2 rounded-full bg-brand-500 shrink-0 mt-1.5" />
                    )}
                  </div>
                  {n.body && (
                    <p className="text-[12px] text-ink-600 mt-1 leading-relaxed whitespace-pre-wrap">
                      {n.body}
                    </p>
                  )}
                  <p className="text-[10px] text-ink-400 mt-1.5">
                    {new Date(n.created_at).toLocaleString()}
                  </p>
                </div>
                <button
                  onClick={() => dismiss(n.id)}
                  className="w-7 h-7 rounded-full bg-ink-900/5 flex items-center justify-center shrink-0 self-start active:scale-90 transition"
                  aria-label="Dismiss"
                >
                  <X size={12} className="text-ink-600" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
