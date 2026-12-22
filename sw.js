// Lets the web app open without a connection, and shows downloaded card images.
// scripts/build-web.mjs fills in the file list and version.
const FILES = ["_expo/static/js/web/[deckId]-32f4c079922e667a50c48590f558cb86.js","_expo/static/js/web/[id]-1ec1c93514c2658f4942dc1fc18e6c56.js","_expo/static/js/web/[id]-c7f7dc0387bd43dfbf3374faee3fe2ac.js","_expo/static/js/web/[token]-1a1871c00612912237604eb36aec8338.js","_expo/static/js/web/__common-ce05af75626c80b049732852cde4cd60.js","_expo/static/js/web/__expo-metro-runtime-a75cbb0a3bb0b930e7b6db73a09a7b53.js","_expo/static/js/web/_layout-207e5a53f60c50605ed0cbf0fc11da59.js","_expo/static/js/web/_layout-e3011525fb96f68cda850cec1cb08e9d.js","_expo/static/js/web/account-0e7a28a298723e37524196e76a278ad2.js","_expo/static/js/web/battle-09b9f2f4a69fd1fe9c1cc7891c208fa9.js","_expo/static/js/web/callback-9a5bd2c1049a9a225da32b109ba3dd14.js","_expo/static/js/web/entry-e37bf156486ede00c8ff93d55a98724f.js","_expo/static/js/web/flashcard-settings-06e301d0d05d565cbe10981ce6b5e640.js","_expo/static/js/web/flashcards-a71fdde32c91de3df61e9e69095e1cc3.js","_expo/static/js/web/goals-6a2c378c9f7aad58f97ca64627c2a5e9.js","_expo/static/js/web/import-5faa4c35ea12b8f7ed97b72a347218cb.js","_expo/static/js/web/index-e51ebdad8e80df217f7a419f0d8915fb.js","_expo/static/js/web/leaderboard-5a34b2f6f5f55c44255bf7afd88e497e.js","_expo/static/js/web/login-a6376fd6bb30a8873c74d83a856740bd.js","_expo/static/js/web/new-12034e22f75c749e7fbb1002bedde974.js","_expo/static/js/web/onboarding-4497c7b4e5932e3d9fec66bf55ed8d25.js","_expo/static/js/web/qbank-643617209c32123429f1cbb0d2bf2ddb.js","_expo/static/js/web/reset-password-6839700ec59cce9a3b14bdb4fb37e57d.js","_expo/static/js/web/signup-5f4f4b143d121b82173b6dc2f4bd0cbb.js","_expo/static/js/web/stats-5c6c76316307d5aecdc1b06000ce627f.js","assets/assets/brand/mantis-mark.494e58a047b0c6b9986c4ea9521a9369.png","assets/node_modules/@expo-google-fonts/geist-mono/500Medium/GeistMono_500Medium.a298cd61aebdb709299e2a7deb73ed93.ttf","assets/node_modules/@expo-google-fonts/geist/400Regular/Geist_400Regular.c73f4c729327eae068890e8765bb199d.ttf","assets/node_modules/@expo-google-fonts/geist/500Medium/Geist_500Medium.42a64eb53a967fa64ab827c3a32bb973.ttf","assets/node_modules/@expo-google-fonts/geist/600SemiBold/Geist_600SemiBold.196be9d9a220066df3dfbf8bdec91b83.ttf","assets/node_modules/expo-router/assets/arrow_down.017bc6ba3fc25503e5eb5e53826d48a8.png","assets/node_modules/expo-router/assets/error.d1ea1496f9057eb392d5bbf3732a61b7.png","assets/node_modules/expo-router/assets/file.19eeb73b9593a38f8e9f418337fc7d10.png","assets/node_modules/expo-router/assets/forward.d8b800c443b8972542883e0b9de2bdc6.png","assets/node_modules/expo-router/assets/pkg.ab19f4cbc543357183a20571f68380a3.png","assets/node_modules/expo-router/assets/react-navigation/elements/back-icon-mask.0a328cd9c1afd0afe8e3b1ec5165b1b4.png","assets/node_modules/expo-router/assets/react-navigation/elements/back-icon.35ba0eaec5a4f5ed12ca16fabeae451d.png","assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55.png","assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@2x.png","assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@3x.png","assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@4x.png","assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7.png","assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7@2x.png","assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7@3x.png","assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7@4x.png","assets/node_modules/expo-router/assets/react-navigation/elements/search-icon.286d67d3f74808a60a78d3ebf1a5fb57.png","assets/node_modules/expo-router/assets/sitemap.412dd9275b6b48ad28f5e3d81bb1f626.png","assets/node_modules/expo-router/assets/unmatched.20e71bdf79e3a97bf55fd9e164041578.png"];
const VERSION = '2fc33a52084d';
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
