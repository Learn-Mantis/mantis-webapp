// Lets the web app open without a connection, and shows downloaded card images.
// scripts/build-web.mjs fills in the file list and version.
const FILES = [];
const VERSION = 'dev';
const APP = `mantis-app-${VERSION}`;
const MEDIA = 'mantis-media-v1'; // same name in offline-files.web.ts
const SHELL = new URL('./', self.location).href;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll([SHELL, ...FILES.map((f) => new URL(f, SHELL).href)])));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mantis-app-') && k !== APP).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** The newest page when online; the saved one when the network fails or is too slow. */
async function page() {
  const saved = await caches.match(SHELL);
  const net = fetch(SHELL).then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    return r;
  });
  if (!saved) return net;
  net.catch(() => {});
  return Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('slow')), 4000))]).catch(() => saved);
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    // Every address inside the app is the same page; real files keep their own.
    if (url.href.startsWith(SHELL) && !/\.\w+$/.test(url.pathname)) e.respondWith(page());
    return;
  }
  if (url.pathname.includes('/storage/v1/object/public/flashcard-media/')) {
    e.respondWith(caches.open(MEDIA).then((c) => c.match(url.href, { ignoreVary: true })).then((r) => r || fetch(request)));
    return;
  }
  // Built files carry a hash in their name, so a saved copy is never out of date.
  if (url.href.startsWith(SHELL) && /\/(_expo\/static|assets)\//.test(url.pathname)) {
    e.respondWith(caches.match(request, { ignoreVary: true }).then((r) => r || fetch(request)));
  }
});
