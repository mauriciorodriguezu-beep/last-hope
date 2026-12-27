/* sw.js — guarda una copia del juego en el teléfono para que funcione sin internet.
   Con internet siempre baja la versión más nueva; sin internet usa la copia guardada.
   Al publicar una versión nueva, cambiar el número de CACHE. */
const CACHE = 'last-hope-v0.42.0';
const ARCHIVOS = [
  './', 'index.html', 'datos.js', 'juego.js', 'phaser.min.js', 'manifest.webmanifest',
  'iconos/icono-32.png', 'iconos/icono-180.png', 'iconos/icono-192.png', 'iconos/icono-512.png', 'iconos/icono.ico',
  'audio/bala1.mp3', 'audio/bala2.mp3', 'audio/bala3.mp3', 'audio/plasma1.mp3', 'audio/plasma2.mp3', 'audio/plasma3.mp3', 'audio/misil1.mp3', 'audio/misil2.mp3', 'audio/explosion1.mp3', 'audio/explosion2.mp3', 'audio/explosion3.mp3', 'audio/grande1.mp3', 'audio/mina1.mp3', 'audio/mina2.mp3', 'audio/rayo1.mp3', 'audio/rayo2.mp3', 'audio/rayo3.mp3', 'audio/chispazo1.mp3', 'audio/chispazo2.mp3', 'audio/muerte1.mp3', 'audio/muerte2.mp3', 'audio/muerte3.mp3', 'audio/muerteRapida1.mp3', 'audio/muerteRapida2.mp3', 'audio/muerteRapida3.mp3', 'audio/dronCae1.mp3', 'audio/hielo1.mp3', 'audio/hielo2.mp3', 'audio/metal1.mp3', 'audio/metal2.mp3', 'audio/metal3.mp3', 'audio/combo1.mp3', 'audio/berserk1.mp3', 'audio/fusion1.mp3', 'audio/jefe1.mp3', 'audio/vida1.mp3', 'audio/construir1.mp3', 'audio/construir2.mp3', 'audio/mejorar1.mp3', 'audio/vender1.mp3', 'audio/vender2.mp3', 'audio/limpia1.mp3'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    // 'no-cache' obliga a consultar al servidor: sin esto el navegador puede servir una copia de hasta 10 minutos
    fetch(req, { cache: 'no-cache' })
      .then(res => {
        if (res.ok) { const copia = res.clone(); caches.open(CACHE).then(c => c.put(req, copia)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
