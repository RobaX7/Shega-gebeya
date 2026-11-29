import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { TopBar, Screen, PageTitle } from '@/components/ui/Screen';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonRow } from '@/components/ui/Skeleton';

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

  useEffect(() => { load(); }, [user]);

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
    <Screen>
      <TopBar
        title="Notifications"
        onBack={() => nav(-1)}
        right={
          rows.length > 0 ? (
            <button onClick={clearAll} className="press h-9 rounded-full bg-surface2 px-3.5 text-[12px] font-semibold text-fg">
              Clear
            </button>
          ) : null
        }
      />

      <PageTitle title="Updates" muted="and announcements" className="pt-1" />

      <div className="px-4 pt-4 lg:mx-auto lg:max-w-2xl">
        {loading ? (
          <div className="space-y-2">
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Bell size={24} />}
            title="You are all caught up"
            body="Order updates and announcements will appear here."
          />
        ) : (
          <div className="card overflow-hidden p-0">
            {rows.map((n, i) => (
              <div
                key={n.id}
                className={`flex gap-3 p-3.5 ${i !== rows.length - 1 ? 'border-b border-hairline/[0.07]' : ''}`}
              >
                {n.image_url ? (
                  <img src={n.image_url} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-tile object-cover" />
                ) : (
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-tile bg-accent/10 text-accent">
                    <Bell size={18} />
                  </span>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <p className="flex-1 text-[14px] font-semibold leading-snug text-fg">{n.title}</p>
                    {!n.read && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
                  </div>
                  {n.body && (
                    <p className="mt-0.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-muted">{n.body}</p>
                  )}
                  <p className="mt-1 text-[11px] text-faint">
                    {new Date(n.created_at).toLocaleString(undefined, {
                      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
                    })}
                  </p>
                </div>

                <button
                  onClick={() => dismiss(n.id)}
                  aria-label="Dismiss"
                  className="press grid h-7 w-7 shrink-0 place-items-center self-start rounded-full bg-surface2 text-muted"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Screen>
  );
}
