import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import {
  requestNotificationPermission,
  showLocalNotification,
  registerNotificationTapHandler,
  ensureNotificationChannel
} from '@/lib/localNotifications';
import { initPush } from '@/lib/pushNotifications';

export default function NotificationBridge() {
  const { user } = useAuth();
  const nav = useNavigate();
  const channelRef = useRef<any>(null);

  // One-time: channel + permission on login, then register for real push
  useEffect(() => {
    if (!user) return;
    (async () => {
      await ensureNotificationChannel();
      await requestNotificationPermission();
    })();

    let cleanup: (() => void) | undefined;
    let cancelled = false;
    initPush(user.id, (payload) => {
      nav(payload.url || '/notifications');
    }).then((fn) => {
      if (cancelled) fn();
      else cleanup = fn;
    });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [user, nav]);

  // Realtime — fire a local notification when a new row lands
  useEffect(() => {
    if (!user) return;

    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }

    const channel = supabase
      .channel(`notifications-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${user.id}`
        },
        (payload: any) => {
          const n = payload?.new;
          if (!n) return;

          // Always refresh the in-app bell badge
          window.dispatchEvent(new Event('notifications-change'));

          // Only fire a system tray notification when the app is NOT in focus
          if (document.visibilityState === 'visible') return;

          showLocalNotification({
            id: n.id,
            title: n.title || 'Shega Gebeya',
            body: n.body || 'You have a new notification'
          });
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [user]);

  // Tap handler — open notifications page
  useEffect(() => {
    const cleanup = registerNotificationTapHandler(() => {
      nav('/notifications');
    });
    return cleanup;
  }, [nav]);

  return null;
}
