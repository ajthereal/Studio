// Keeps the app shell on the phone so Studio opens offline with the last data it loaded.
// Data from the HQ script is never cached here (the app keeps its own copy). Bump V when shell files change.
const V = 'studio-3';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/model.js', 'js/view.js', 'js/data.js', 'js/app.js',
  'manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Shell: network first so updates land at once, cache when offline. Everything else goes straight to the network.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(V).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
