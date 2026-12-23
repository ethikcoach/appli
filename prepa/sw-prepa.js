// Ancienne adresse /prepa/ : ce service worker efface son cache et se retire, puis renvoie vers /onyra/
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('prepa-')) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) { try { c.navigate(c.url.replace('/prepa/', '/onyra/')); } catch (err) {} }
})()));
