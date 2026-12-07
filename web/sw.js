// Service worker de Visitas MIJ.
// Solo guarda en caché archivos estáticos (la app, Chart.js y la tipografía).
// Todas las rutas son relativas: funciona en cualquier subcarpeta (GitHub Pages o hosting propio).
// Nunca toca la API: las peticiones POST o a otros dominios no listados pasan directo a la red.
// Sube este número en cada publicación para forzar la actualización de los archivos en caché.
const CACHE_VERSION = 4;
const CACHE = 'visitas-mij-v' + CACHE_VERSION;
const SHELL = ['./', 'index.html', 'css/app.css', 'js/config.js', 'js/util.js', 'js/api-mock.js', 'js/api.js', 'js/charts.js', 'js/app.js', 'manifest.webmanifest', 'assets/logo-blanco.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/icon-maskable-512.png'];
const STATIC_HOSTS = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const mismoOrigen = url.origin === self.location.origin;
  if (!mismoOrigen && !STATIC_HOSTS.includes(url.hostname)) return; // API de Apps Script u otros: red directa
  // Estático: responde del caché y actualiza en segundo plano.
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, { ignoreSearch: false });
    const red = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(() => hit);
    return hit || red;
  }));
});
