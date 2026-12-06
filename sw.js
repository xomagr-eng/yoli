// Service Worker — offline app shell (τα μηνύματα χρειάζονται δίκτυο)
const CACHE = 'yoli-v23';
const SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/main.js',
  './js/config.js',
  './js/supabaseClient.js',
  './js/auth.js',
  './js/chat.js',
  './js/storage.js',
  './js/calls.js',
  './js/themes.js',
  './js/room.js',
  './js/avatars.js',
  './js/gamify.js',
  './js/parental.js',
  './js/sos.js',
  './js/push.js',
  './js/neighborhood.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-180.png',
  './icons/icon-32.png',
  './manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// ---- Push notifications (με κλειστό app) ----
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { body: e.data && e.data.text() }; }
  const title = data.title || 'Yoli';
  const options = {
    body: data.body || 'Νέο μήνυμα',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: data.tag || 'yoli-msg',
    renotify: true,
    data: { url: data.url || './', convId: data.convId || null },
    vibrate: [80, 40, 80],
  };
  e.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if ('focus' in c) { c.focus(); if (e.notification.data?.convId) c.postMessage({ openConv: e.notification.data.convId }); return; } }
    if (self.clients.openWindow) return self.clients.openWindow(target);
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Ποτέ μην κρατάς σε cache τα δεδομένα του Supabase (μηνύματα, auth, realtime, storage)
  if (url.hostname.endsWith('supabase.co') || url.hostname.endsWith('supabase.in')) return;
  if (e.request.method !== 'GET') return;

  // Τοπικό app shell: cache-first. Άλλα (π.χ. CDN): network-first με fallback στο cache.
  const isShell = url.origin === location.origin;
  if (isShell) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
  } else {
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(e.request))
    );
  }
});
