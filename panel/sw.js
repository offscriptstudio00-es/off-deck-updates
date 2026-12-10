// Off Deck — service worker
// Guarda la "carcasa" del panel para que la app abra al instante
// (y muestre "esperando al PC" si el PC está apagado). Los datos nunca se guardan aquí.
const CACHE = 'offdeck-1.15.0';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'widgets.js', 'widgets-pc.js', 'widget-tft.js', 'masks.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'offi.svg', 'offi-3d-concept.png', 'pets/robot-idle.png', 'pets/ghost-idle.png', 'pets/fox-idle.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Primero la red (así las actualizaciones llegan solas); si el PC no responde, la copia guardada
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
  );
});
