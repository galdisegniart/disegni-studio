// Works without reception. Network first, so an update arrives as soon as there is a connection.
// Only the app's own files are cached; the hours themselves stay in localStorage.
const CACHE = 'attendance-v1';
const FILES = ['./', 'manifest.json', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('attendance-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('./') : undefined);
    const fresh = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; });
    if (!cached) return fresh;
    // A weak signal must not hold the clock back: after 3 seconds use the saved copy.
    const slow = new Promise((resolve) => setTimeout(resolve, 3000, cached));
    return Promise.race([fresh.then((res) => (res.ok ? res : cached)).catch(() => cached), slow]);
  })());
});
