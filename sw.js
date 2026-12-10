// Tagesbriefing – Service Worker: App startet schnell und auch offline (mit zuletzt geladener Seite) und zeigt Benachrichtigungen
const CACHE = 'briefing-v3';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Daten-Abrufe nie zwischenspeichern
  // Seite: erst Netz – am Browser-Zwischenspeicher vorbei (GitHub Pages hält Seiten sonst 10 Min.) –, sonst gespeicherte Kopie
  e.respondWith(fetch(e.request, {cache: 'no-cache'}).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});
// Benachrichtigung vom eigenen Worker
self.addEventListener('push', e => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch { m = {body: e.data && e.data.text()}; }
  e.waitUntil(self.registration.showNotification(m.title || 'Tagesbriefing', {
    body: m.body || '', tag: m.tag || 'briefing', renotify: true, icon: 'icon-192.png', badge: 'icon-192.png', lang: 'de', data: {url: './'}
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    const c = list.find(x => x.url.includes(self.registration.scope)); return c ? c.focus() : self.clients.openWindow('./');
  }));
});
