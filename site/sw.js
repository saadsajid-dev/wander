// Wander service worker: the app opens offline (your last plan and trip are saved on the phone),
// always fetches the newest app when online, and keeps place photos around.
const SHELL = 'wander-shell-v15', PHOTOS = 'wander-photos-v1';
const FILES = ['/', '/index.html', '/spots.js', '/plan.js', '/hours.js', '/share.js', '/video.js', '/rings.js', '/fx.js', '/manifest.webmanifest', '/icon-192.png', '/icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => ![SHELL, PHOTOS].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // photos: cached first, they rarely change
  if (u.origin === location.origin && u.pathname === '/api/photo' || /upload\.wikimedia\.org|mapillary|fbcdn/.test(u.host)) {
    e.respondWith(caches.open(PHOTOS).then(async c => { const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }).catch(() => fetch(e.request)));
    return;
  }
  if (u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  // the app itself: newest from the network, saved copy when offline
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(SHELL).then(c => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request).then(hit => hit || caches.match('/index.html'))));
});
