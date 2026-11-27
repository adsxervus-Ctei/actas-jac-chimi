/* Service worker: guarda la aplicación para que abra sin señal. */
const CACHE = 'acta-comunal-v1';
const ARCHIVOS = ['./', './index.html', './app.js', './manifest.webmanifest', './vendor/jspdf.umd.min.js', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // el envío al Apps Script va directo a la red
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => {
    const red = fetch(e.request).then(resp => { if (resp && resp.ok) { const copia = resp.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); } return resp; }).catch(() => r);
    return r || red;
  }));
});
