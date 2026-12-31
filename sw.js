// Internet nélkül is megnyílik: gyorsítótárból indul, a háttérben frissít.
const C = 'teruletek-17', F = ['./', 'index.html', 'app.js', 'terkep.js', 'terkep.css', 'terulet.html', 'hazak.txt', 'tarsashazak.txt', 'tajekozodas.txt', 'leaflet/leaflet.js', 'leaflet/leaflet.css', 'xlsx-mini.js', 'qrcode.js', ...['barlow-latin-500', 'barlow-latin-ext-500', 'barlow-latin-700', 'barlow-latin-ext-700', 'barlow-condensed-latin-700', 'barlow-condensed-latin-ext-700'].map(f => `fonts/${f}-normal.woff2`), 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F.map(f => new Request(f, {cache: 'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('teruletek-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(C).then(async c => {
    const hit = await c.match(e.request, {ignoreSearch: true}), net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
