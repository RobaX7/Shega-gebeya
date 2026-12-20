import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { supabase } from '@/lib/supabase';
import { ensureNotificationChannel, showLocalNotification } from '@/lib/localNotifications';

// True only when the Android build found android/app/google-services.json.
// Without that file Firebase cannot start, so the plugin is never called.
declare const __SG_FCM__: boolean;

const TOKEN_KEY = 'sg_push_token';
const TOPIC = 'all';

/** The small native bridge that subscribes to a Firebase topic (MainActivity). */
declare global {
  interface Window {
    SGAndroidPush?: { subscribeToTopic(topic: string): void };
  }
}

export type PushTapPayload = {
  notificationId?: string;
  url?: string;
};

let started = false;

function pushEnabled(): boolean {
  return Capacitor.isNativePlatform() && typeof __SG_FCM__ !== 'undefined' && __SG_FCM__;
}

/**
 * Ask for the Android 13+ notification permission and register the device for
 * real push messages from Firebase Cloud Messaging.
 */
async function register(): Promise<void> {
  await ensureNotificationChannel();

  let perm = await PushNotifications.checkPermissions();
  if (perm.receive === 'prompt') {
    perm = await PushNotifications.requestPermissions();
  }
  if (perm.receive !== 'granted') return;

  await PushNotifications.register();
}

/** Keep the device token on the phone and, when the table exists, on the server. */
async function saveToken(token: string, userId: string | null): Promise<void> {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* ignore */
  }
  if (!userId) return;
  try {
    await supabase.from('push_tokens').upsert(
      {
        token,
        user_id: userId,
        platform: 'android',
        last_seen_at: new Date().toISOString()
      },
      { onConflict: 'token' }
    );
  } catch (e) {
    // The table may not exist yet. Push still works from the Firebase console.
    console.warn('[push] token not saved to the server', e);
  }
}

/**
 * Starts real push notifications. Safe to call on every login: it only runs
 * once per app start. Returns a cleanup function for the native listeners.
 */
export async function initPush(
  userId: string | null,
  onOpen: (payload: PushTapPayload) => void
): Promise<() => void> {
  if (!pushEnabled()) return () => {};
  if (started) return () => {};
  started = true;

  const handles = await Promise.all([
    PushNotifications.addListener('registration', (t) => {
      void saveToken(t.value, userId);
    }),
    PushNotifications.addListener('registrationError', (err) => {
      console.warn('[push] registration failed', err?.error);
    }),
    PushNotifications.addListener('pushNotificationReceived', (msg) => {
      // The app is open, so Android does not draw the tray card. Show it.
      if (document.visibilityState === 'visible') {
        showLocalNotification({
          id: msg.id ?? String(Date.now()),
          title: msg.title || 'MelaSeek',
          body: msg.body || 'You have a new notification'
        });
      }
    }),
    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = (action.notification?.data ?? {}) as Record<string, string>;
      onOpen({
        notificationId: data.notificationId || data.notification_id,
        url: data.url
      });
    })
  ]);

  try {
    // "All users" sends go to this topic. The bridge is empty on the web build.
    try {
      window.SGAndroidPush?.subscribeToTopic(TOPIC);
    } catch {
      /* ignore */
    }
    await register();
    // Re-send the token on a new app start (the phone may have rotated it).
    const cached = localStorage.getItem(TOKEN_KEY);
    if (cached) void saveToken(cached, userId);
  } catch (e) {
    console.warn('[push] not available', e);
  }

  return () => {
    handles.forEach((h) => {
      h.remove().catch(() => {});
    });
  };
}

/** The current device token, for testing from the Firebase console. */
export function getPushToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
