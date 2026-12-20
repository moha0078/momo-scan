// Garde l'app sur le téléphone pour qu'elle s'ouvre sans réseau. Changer VERSION à chaque mise à jour.
const VERSION = 'momo-scan-22';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'pdf.js', 'engine.js', 'gpu.js', 'worker.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys()
    .then((k) => Promise.all(k.filter((n) => (n.startsWith('feuillet-') || n.startsWith('momo-scan-')) && n !== VERSION).map((n) => caches.delete(n))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
