import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Bell, ArrowRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

interface Notif {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  created_at: string;
}

export default function PopupNotification() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [notif, setNotif] = useState<Notif | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data } = await supabase
        .from('notifications')
        .select('id, title, body, image_url, created_at')
        .eq('user_id', user.id)
        .eq('popup', true)
        .eq('read', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) setNotif(data as Notif);
    })();
  }, [user]);

  const dismiss = async () => {
    if (!notif || busy) return;
    setBusy(true);
    setNotif(null);
    await supabase.rpc('mark_notification_read', { p_id: notif.id });
    window.dispatchEvent(new Event('notifications-change'));
    setBusy(false);
  };

  const viewAll = async () => {
    if (!notif) return;
    await supabase.rpc('mark_notification_read', { p_id: notif.id });
    window.dispatchEvent(new Event('notifications-change'));
    setNotif(null);
    nav('/notifications');
  };

  if (!notif) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-ink-900/50 backdrop-blur-sm animate-fade-in"
        onClick={dismiss}
      />
      <div className="relative w-full max-w-sm bg-white rounded-3xl shadow-2xl overflow-hidden animate-fade-up">
        {notif.image_url && (
          <img
            src={notif.image_url}
            alt=""
            className="w-full h-40 object-cover"
          />
        )}

        <button
          onClick={dismiss}
          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/50 backdrop-blur text-white flex items-center justify-center active:scale-90 transition"
          aria-label="Dismiss"
        >
          <X size={14} />
        </button>

        <div className="p-5">
          <div className="flex items-center gap-1.5 text-brand-600">
            <Bell size={12} strokeWidth={2.6} />
            <span className="text-[10px] font-bold uppercase tracking-widest">
              Announcement
            </span>
          </div>
          <h2 className="mt-2 text-[18px] font-bold tracking-tight leading-snug">
            {notif.title}
          </h2>
          {notif.body && (
            <p className="mt-2 text-[13px] text-ink-600 leading-relaxed whitespace-pre-wrap">
              {notif.body}
            </p>
          )}

          <div className="mt-5 flex gap-2">
            <button
              onClick={dismiss}
              className="flex-1 h-11 rounded-xl bg-ink-900/[0.06] text-ink-900 text-[13px] font-semibold active:bg-ink-900/10 transition"
            >
              Dismiss
            </button>
            <button
              onClick={viewAll}
              className="flex-1 h-11 rounded-xl bg-brand-600 text-white text-[13px] font-semibold flex items-center justify-center gap-1 active:bg-brand-700 transition"
            >
              View all <ArrowRight size={12} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
