// Bump on every static asset change.
const CACHE_NAME = 'hh-proposal-v7';
const STATIC_ASSETS = [
  './', './index.html', './app.js', './logic.js', './styles.css', './manifest.json',
  './data/schema.json', './data/not-stored.json', './data/demo-guests.json', './data/demo-staff.json', './data/demo-contracts.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon-64.png',
  // Hero images are cached on first view (cache-first below), not precached: only one variant is ever needed.
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // CDN (Mermaid, Google Fonts): network-first, cache fallback for offline.
  if (url.origin !== self.location.origin) {
    e.respondWith(
      fetch(request)
        .then(res => { const copy = res.clone(); caches.open(CACHE_NAME).then(c => c.put(request, copy)); return res; })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Local: cache-first.
  e.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE_NAME).then(c => c.put(request, copy)); }
      return res;
    }))
  );
});
