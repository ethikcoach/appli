// Ethik'Coach · Prépa Course — service worker « sw-prepa.js » (dossier /prepa/ uniquement, n'interfère pas avec l'appli principale)
const CACHE = 'prepa-v3';
const FICHIERS = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './conditions.html'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(FICHIERS.map(f => c.add(f).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('prepa-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Pages de l'appli : réseau d'abord (pour avoir la dernière version), copie locale si pas de réseau. L'API passe toujours en direct.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copie = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copie)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});
// Notification envoyée par le serveur : rappel de la veille, message de Benoît, séance commentée… (le texte vient du serveur)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch (x) { d = { title: 'Prépa Course', body: e.data ? e.data.text() : '' }; }
  const titre = d.title || d.t || 'Prépa Course', corps = d.body || d.b || '', url = d.url || d.u || './';
  e.waitUntil(self.registration.showNotification(titre, { body: corps, icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag || undefined, data: { url } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const ch = u => new URL(u, self.location.href).pathname.replace(/index\.html$/, '');
    const cible = ch(url);
    // espace coach -> fenêtre de l'espace coach ; appli athlète -> fenêtre de l'appli
    for (const w of ws) if (ch(w.url) === cible && 'focus' in w) { w.navigate(url); return w.focus(); }
    return clients.openWindow(url);
  }));
});
