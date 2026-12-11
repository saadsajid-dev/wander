// Wander service worker: the app opens offline (your last plan and trip are saved on the phone),
// always fetches the newest app when online, and keeps place photos around.
const SHELL = 'wander-shell-v20', PHOTOS = 'wander-photos-v1';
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

// golden hour alerts: the push carries no data, so fetch the message for this phone, then show it
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let m = { title: 'Golden hour soon', body: 'The light is about to get good. Tap for spots that face the sunset.', url: '/?sun=1' };
    try { const sub = await self.registration.pushManager.getSubscription(); if (sub) { const j = await (await fetch('/api/push/msg?e=' + encodeURIComponent(sub.endpoint))).json(); if (j.ok) m = j; } } catch {}
    await self.registration.showNotification(m.title, { body: m.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'golden-hour', data: { url: m.url || '/?sun=1' } });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = e.notification.data?.url || '/?sun=1';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => { const c = cs[0]; if (c) { c.postMessage({ open: url }); return c.focus(); } return self.clients.openWindow(url); }));
});
