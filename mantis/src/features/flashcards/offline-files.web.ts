/** Web: deck data in IndexedDB; images in the browser's cache, served by public/sw.js. */
const DB = 'mantis-offline';
const STORE = 'json';
/** Same name in public/sw.js. */
const MEDIA_CACHE = 'mantis-media-v1';

export const MEDIA_URL = /https?:\/\/[^"'()\s<>\\]+\/storage\/v1\/object\/public\/flashcard-media\/[^"'()\s<>\\]+/g;

function idb<R>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        reject(tx.error ?? new Error('This browser has no room left for downloads'));
      };
    };
  });
}

export async function readJson<V>(key: string): Promise<V | null> {
  try {
    return ((await idb('readonly', (s) => s.get(key))) as V | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  await idb('readwrite', (s) => s.put(value, key));
}

export async function removeJson(key: string): Promise<void> {
  await idb('readwrite', (s) => s.delete(key));
}

let asked = false;
/** Keeps one image or sound on the device. Returns its size. */
export async function saveMedia(url: string): Promise<number> {
  if (!('caches' in window)) throw new Error('This browser can’t store downloads. Try Chrome or Edge outside private mode.');
  if (!asked) {
    asked = true;
    // Ask the browser not to clear downloads when space runs low.
    navigator.storage?.persist?.().catch(() => false);
  }
  const cache = await caches.open(MEDIA_CACHE);
  let res = await cache.match(url);
  if (!res) {
    res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) throw new Error(`missing ${res.status}`);
    await cache.put(url, res.clone());
  }
  return Number(res.headers.get('content-length')) || (await res.blob()).size;
}

export async function removeMedia(urls: string[]): Promise<void> {
  if (!('caches' in window)) return;
  const cache = await caches.open(MEDIA_CACHE);
  await Promise.all(urls.map((u) => cache.delete(u)));
}

/** The service worker answers image requests from the cache, so cards need no change. */
export const withLocalMedia = (html: string) => html;
