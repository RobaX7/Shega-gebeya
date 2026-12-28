/**
 * Chat cache.
 *
 * One key per user and per conversation, stored in IndexedDB (see store.ts):
 * the chat list, the conversation row, the messages, the deal cards and the
 * screen state (scroll offset, typed text, open offer form, current step).
 *
 * The screen paints from here first, then syncs in the background. Money and
 * deal actions never read this cache: they always ask the server.
 */
import { idbDelPrefix, idbGet, idbSet, memDelPrefix, memGet } from './store';

const UID_KEY = 'sg_cache_uid';

/** The signed-in user this device is caching for. */
export function cacheUid(): string | null {
  try {
    return localStorage.getItem(UID_KEY);
  } catch {
    return null;
  }
}

export function setCacheUid(uid: string | null): void {
  try {
    if (uid) localStorage.setItem(UID_KEY, uid);
    else localStorage.removeItem(UID_KEY);
  } catch {
    /* private mode */
  }
}

const KEY = {
  inbox: (uid: string) => `${uid}|inbox`,
  conv: (uid: string, conv: string) => `${uid}|conv|${conv}`,
  msgs: (uid: string, conv: string) => `${uid}|msgs|${conv}`,
  deals: (uid: string, conv: string) => `${uid}|deals|${conv}`,
  ui: (uid: string, conv: string) => `${uid}|ui|${conv}`,
};

/** The composer as the person left it. */
export interface LocalComposer {
  stepNo?: 1 | 2;
  side?: 'selling' | 'buying';
  assetType?: string | null;
  assetRef?: string;
  title?: string;
  amount?: string;
  note?: string;
  days?: string;
  productId?: string;
  counterOf?: string | null;
}

/** Screen state that must survive leaving the app. */
export interface CachedUi {
  scrollTop?: number;
  text?: string;
  offerOpen?: boolean;
  composer?: LocalComposer | null;
  at?: number;
}

/**
 * Fill the memory mirror for the screen that is about to open. Called once
 * before the first render, with a short timeout so a slow disk never blocks
 * the app.
 */
export async function preloadDeviceCache(): Promise<void> {
  const uid = cacheUid();
  if (!uid) return;
  const match = location.pathname.match(/^\/chat\/([^/]+)/);
  const keys = [KEY.inbox(uid)];
  if (match) {
    const conv = decodeURIComponent(match[1]);
    keys.push(KEY.msgs(uid, conv), KEY.conv(uid, conv), KEY.deals(uid, conv), KEY.ui(uid, conv));
  }
  await Promise.race([
    Promise.all(keys.map((key) => idbGet(key))),
    new Promise((resolve) => setTimeout(resolve, 600)),
  ]);
}

// ------------------------------------------------------------------ sync reads
// These read the memory mirror only, so a component can use one in a useState
// initializer and paint with no spinner.

export const cachedInbox = <T,>(uid: string): T | null => (uid ? memGet<T>(KEY.inbox(uid)) : null);
export const cachedConv = <T,>(uid: string, conv: string): T | null =>
  uid && conv ? memGet<T>(KEY.conv(uid, conv)) : null;
export const cachedMessages = <T,>(uid: string, conv: string): T | null =>
  uid && conv ? memGet<T>(KEY.msgs(uid, conv)) : null;
export const cachedDeals = <T,>(uid: string, conv: string): T | null =>
  uid && conv ? memGet<T>(KEY.deals(uid, conv)) : null;
export const cachedUi = <T,>(uid: string, conv: string): T | null =>
  uid && conv ? memGet<T>(KEY.ui(uid, conv)) : null;

// -------------------------------------------------------------------- writers

export function saveInbox<T>(uid: string, rows: T): void {
  if (!uid) return;
  idbSet(KEY.inbox(uid), rows);
}

export function saveConv<T>(uid: string, conv: string, row: T): void {
  if (!uid || !conv) return;
  idbSet(KEY.conv(uid, conv), row);
}

/** Keep the newest 300 messages: enough to reopen the thread instantly. */
export function saveMessages<T>(uid: string, conv: string, rows: T[]): void {
  if (!uid || !conv) return;
  idbSet(KEY.msgs(uid, conv), rows.slice(-300));
}

export function saveDeals<T>(uid: string, conv: string, value: T): void {
  if (!uid || !conv) return;
  idbSet(KEY.deals(uid, conv), value);
}

const uiQueue = new Map<string, Promise<void>>();

/**
 * Merge one patch into this conversation's screen state. Two writers share the
 * key (the thread writes scroll/text, the offer panel writes the composer), so
 * patches are serialised and merged instead of replacing each other.
 */
export function saveUi(uid: string, conv: string, patch: Partial<CachedUi>): void {
  if (!uid || !conv) return;
  const key = KEY.ui(uid, conv);
  const previous = uiQueue.get(key) ?? Promise.resolve();
  const next = previous
    .then(async () => {
      const current = ((await idbGet<CachedUi>(key)) ?? {}) as CachedUi;
      idbSet(key, { ...current, ...patch, at: Date.now() });
    })
    .catch(() => undefined);
  uiQueue.set(key, next);
}

/** Logout: one user's device cache goes away completely. */
export async function clearDeviceCache(uid?: string | null): Promise<void> {
  const id = uid || cacheUid();
  if (id) {
    memDelPrefix(`${id}|`);
    await idbDelPrefix(`${id}|`);
  }
  setCacheUid(null);
}
