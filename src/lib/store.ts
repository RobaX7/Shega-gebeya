/**
 * On-device store.
 *
 * IndexedDB keeps the chat list, the messages and the deal cards on the phone,
 * per user and per conversation. It survives the app being killed in the
 * background, which `sessionStorage` does not: Android drops the web view while
 * the person is in Telegram, and that wipes session memory with it.
 *
 * Two layers:
 * - IndexedDB is the real store (large, persistent, async).
 * - `mem` is a small mirror of what was already read, so a screen can paint its
 *   first frame synchronously with no spinner.
 *
 * Every call is best-effort: private mode or a full disk must never break a
 * screen, and nothing here ever touches the network.
 */
const DB_NAME = 'melaseek-device';
const DB_VERSION = 1;
const STORE = 'kv';

const mem = new Map<string, unknown>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

/** The last value read or written in this page's life, or null. */
export function memGet<T>(key: string): T | null {
  return mem.has(key) ? (mem.get(key) as T) : null;
}

export function memSet(key: string, value: unknown): void {
  mem.set(key, value);
}

export function memDelPrefix(prefix: string): void {
  for (const key of [...mem.keys()]) {
    if (key.startsWith(prefix)) mem.delete(key);
  }
}

/** Read one key. Fills the memory mirror on the way. */
export async function idbGet<T>(key: string): Promise<T | null> {
  if (mem.has(key)) return mem.get(key) as T;
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => {
        const value = req.result;
        if (value !== undefined) mem.set(key, value);
        resolve((value ?? null) as T | null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Write one key. Fire-and-forget on purpose: a save never blocks a screen. */
export function idbSet(key: string, value: unknown): void {
  mem.set(key, value);
  void openDb().then((db) => {
    if (!db) return;
    try {
      db.transaction(STORE, 'readwrite').objectStore(STORE).put(value, key);
    } catch {
      /* storage full or closed */
    }
  });
}

/** Delete every key that starts with `prefix` (one user's data). */
export async function idbDelPrefix(prefix: string): Promise<void> {
  memDelPrefix(prefix);
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const req = store.openKeyCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
          try {
            store.delete(cursor.key);
          } catch {
            /* keep going */
          }
        }
        cursor.continue();
      };
      req.onerror = () => resolve();
      tx.oncomplete = () => resolve();
    } catch {
      resolve();
    }
  });
}
