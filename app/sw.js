// Tryb offline. Numer wersji wpisuje tools/build.mjs przy publikowaniu,
// a telefon pobiera nową wersję przy najbliższym otwarciu.
const VERSION = 'passa-dev';
const FILES = [
  './', 'wersja.json', 'manifest.webmanifest', 'css/app.css',
  'js/ai.js', 'js/app.js', 'js/barcode.js', 'js/coach.js', 'js/coach-view.js', 'js/dates.js', 'js/day.js', 'js/food-view.js',
  'js/forms.js', 'js/handoff.js', 'js/life-view.js', 'js/lock.js', 'js/logic.js', 'js/native.js', 'js/nutrition.js', 'js/packs.js', 'js/scan.js', 'js/screens.js',
  'js/store.js', 'js/training.js', 'js/training-view.js', 'js/ui.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('passa-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
