/**
 * Where the login is kept on the web: localStorage, checked after every write.
 * Some browsers (strict privacy settings, in-app browsers, full storage) drop
 * or refuse writes. Without a fallback, a person signs up and is treated as
 * signed out a moment later. Then: IndexedDB, plus memory for this tab.
 */
const memory = new Map<string, string>();
const DB = 'mantis-auth';
const STORE = 'kv';
let remembers = true;

function local<R>(fn: (s: Storage) => R): R | null {
  try {
    return fn(window.localStorage);
  } catch {
    return null;
  }
}

function idb<R>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<R>): Promise<R | null> {
  return new Promise((resolve) => {
    // A blocked database may never answer: don't hang the login on it.
    const timer = setTimeout(() => resolve(null), 2000);
    const done = (v: R | null) => {
      clearTimeout(timer);
      resolve(v);
    };
    try {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onerror = () => done(null);
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction(STORE, mode);
          const req = run(tx.objectStore(STORE));
          tx.oncomplete = () => {
            db.close();
            done(req.result ?? null);
          };
          tx.onerror = tx.onabort = () => {
            db.close();
            done(null);
          };
        } catch {
          db.close();
          done(null);
        }
      };
    } catch {
      done(null);
    }
  });
}

export const authStorage = {
  async getItem(key: string): Promise<string | null> {
    const kept = local((s) => s.getItem(key));
    if (kept !== null) return kept;
    // Both are only filled when localStorage failed, so a log-out in another tab still counts.
    return memory.get(key) ?? (await idb<string>('readonly', (s) => s.get(key)));
  },
  async setItem(key: string, value: string): Promise<void> {
    local((s) => s.setItem(key, value));
    if (local((s) => s.getItem(key)) === value) {
      remembers = true;
      if (memory.delete(key)) await idb('readwrite', (s) => s.delete(key));
      return;
    }
    // An older login left behind would win on the next read.
    local((s) => s.removeItem(key));
    memory.set(key, value);
    await idb('readwrite', (s) => s.put(value, key));
    remembers = (await idb<string>('readonly', (s) => s.get(key))) === value;
  },
  async removeItem(key: string): Promise<void> {
    local((s) => s.removeItem(key));
    memory.delete(key);
    await idb('readwrite', (s) => s.delete(key));
  },
};

/** False when this browser can't remember the login after a reload. */
export const remembersLogin = () => remembers;
