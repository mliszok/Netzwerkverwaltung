// Nur die statische Anwendung wird gecacht. API-Antworten und Sitzungen nie.
const CACHE = 'nv-offline-shell-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match('/offline') || Response.error()));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(fetch(request).then(async response => { if (response.ok) (await caches.open(CACHE)).put(request, response.clone()); return response; }).catch(async () => (await caches.open(CACHE)).match(request) || Response.error()));
  }
});
