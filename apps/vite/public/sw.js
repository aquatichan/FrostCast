// FrostCast service worker: keeps the app usable in airplane mode.
// The forecast, thresholds, warnings and voice cues are all in the cached page.
const CACHE = 'frostcast-v6';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/ice.jpg'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL);
    // Every built JS/CSS/font file, listed at build time.
    try {
      const list = await (await fetch('/precache.json', { cache: 'no-store' })).json();
      await c.addAll(list.filter((f) => f !== '/index.html'));
    } catch { /* dev server: no list */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Never cache the AI advice or third-party weather; the app handles those being offline.
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (e.request.mode === 'navigate') {
    // Network first for the page, so updates arrive; cached copy when offline.
    e.respondWith(
      fetch(e.request)
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/index.html', copy)); return res; })
        .catch(() => caches.match('/index.html', { ignoreVary: true })),
    );
    return;
  }
  // Hashed build assets and fonts: cache first.
  e.respondWith(
    caches.match(e.request, { ignoreVary: true, ignoreSearch: false }).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })),
  );
});

// Tapping a warning brings FrostCast to the front, or opens it.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find((c) => new URL(c.url).origin === location.origin);
    if (open) return open.focus();
    return self.clients.openWindow('/#forecast');
  })());
});
