// Service Worker: Push anzeigen und die Seite auch bei wackligem WLAN starten.
const CACHE = 'letzter-becher-2';
const SHELL = ['./', 'config.js', 'css/app.css', 'manifest.webmanifest', 'img/logo.svg', 'img/icon-192.png',
  'js/app.js', 'js/engine.js', 'js/crypto.js', 'js/net.js', 'js/storage.js', 'js/names.js', 'js/room.js', 'js/notify.js', 'js/ui.js', 'js/bracket.js', 'js/vision.js',
  'js/views/home.js', 'js/views/host.js', 'js/views/guest.js', 'js/views/tv.js', 'js/views/game.js', 'js/views/join.js', 'js/views/kamera.js',
  'vendor/preact.js', 'vendor/mqtt.js', 'vendor/qrcode.js',
  'fonts/unbounded.woff2', 'fonts/figtree.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Erst das Netz, damit Änderungen sofort ankommen. Ohne Netz oder nach 4 Sekunden der Speicher.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; });
    net.catch(() => {});
    const slow = new Promise((r) => setTimeout(r, 4000, null));
    const first = await Promise.race([net.catch(() => null), slow]);
    return first ?? (await cache.match(e.request, { ignoreSearch: true })) ?? net;
  })());
});

const lookup = (topic) => new Promise((resolve) => {
  const open = indexedDB.open('letzter-becher', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('topics');
  open.onerror = () => resolve(null);
  open.onsuccess = () => {
    const get = open.result.transaction('topics').objectStore('topics').get(topic ?? '');
    get.onsuccess = () => { open.result.close(); resolve(get.result ?? null); };
    get.onerror = () => { open.result.close(); resolve(null); };
  };
});

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function onPush(data) {
  let note = { id: 'info', title: 'Letzter Becher', text: 'Es gibt Neues in eurem Turnier.', code: '' };
  try {
    const entry = await lookup(data.message.topic);
    note.code = entry.code;
    const key = await crypto.subtle.importKey('raw', entry.key, 'AES-GCM', false, ['decrypt']);
    const box = bytes(data.message.message);
    note = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.slice(0, 12) }, key, box.slice(12))));
  } catch { /* unbekannter Inhalt: allgemeiner Hinweis, denn ohne Anzeige sperren Browser den Push */ }
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  // Ist das Turnier gerade offen, zeigt die Seite die Meldung schon selbst.
  // Safari verlangt trotzdem immer eine sichtbare Mitteilung.
  const watching = open.some((c) => c.visibilityState === 'visible' && c.url.includes(note.code || '#'));
  if (watching && /Chrom|Firefox/.test(navigator.userAgent)) return;
  await self.registration.showNotification(note.title, {
    body: note.text, tag: `${note.code}-${note.id}`, icon: 'img/icon-192.png', badge: 'img/badge.png',
    data: { code: note.code }, silent: watching, requireInteraction: note.kind === 'call' && !watching,
    ...(watching ? {} : { vibrate: [200, 90, 200, 90, 400] }),
  });
}

self.addEventListener('push', (e) => {
  let data = null;
  try { data = e.data?.json(); } catch { /* siehe onPush */ }
  e.waitUntil(onPush(data));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const code = e.notification.data?.code;
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = open.find((c) => code && c.url.includes(code)) ?? open[0];
    if (tab) return tab.focus();
    return self.clients.openWindow(code ? `./#/t/${code}` : './');
  })());
});
