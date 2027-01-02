import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';

export async function requestNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display === 'granted') return true;
    if (perm.display === 'denied') return false;
    const req = await LocalNotifications.requestPermissions();
    return req.display === 'granted';
  } catch {
    return false;
  }
}

export async function showLocalNotification(opts: {
  id: string;
  title: string;
  body: string;
}) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const numId = hashStringToInt(opts.id);
    await LocalNotifications.schedule({
      notifications: [
        {
          id: numId,
          title: opts.title,
          body: opts.body,
          largeBody: opts.body,
          summaryText: 'Shega Gebeya',
          channelId: 'shega-default',
          extra: { notificationId: opts.id }
        }
      ]
    });
  } catch (e) {
    console.warn('[local notif]', e);
  }
}

function hashStringToInt(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) % 2147483647;
}

export function registerNotificationTapHandler(
  onTap: (notifId: string) => void
): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  const listener = LocalNotifications.addListener(
    'localNotificationActionPerformed',
    (notif: any) => {
      const id = (notif.notification.extra as any)?.notificationId;
      if (id) onTap(id);
    }
  );
  return () => {
    listener.then((l: any) => l.remove()).catch(() => {});
  };
}

export async function ensureNotificationChannel() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.createChannel({
      id: 'shega-default',
      name: 'Shega Gebeya',
      description: 'Order updates, broadcasts, and account activity',
      importance: 4,
      visibility: 1,
      vibration: true
    });
  } catch {}
}
