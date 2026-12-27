/* sw.js — guarda una copia del juego en el teléfono para que funcione sin internet.
   Código: con internet siempre baja la versión más nueva; sin internet usa la copia guardada. Al publicar una versión, cambiar CACHE.
   Sonidos e imágenes 3D (RECURSOS): se bajan una vez y se usan siempre desde el teléfono. Si cambia algún archivo de audio/ o t3d/,
   subir el número de CACHE_REC; si no, los jugadores siguen con el antiguo. */
const CACHE = 'last-hope-v0.43.0';
const CACHE_REC = 'last-hope-recursos-1';
const ARCHIVOS = [
  './', 'index.html', 'datos.js', 'juego.js', 'phaser.min.js', 'manifest.webmanifest',
  'iconos/icono-32.png', 'iconos/icono-180.png', 'iconos/icono-192.png', 'iconos/icono-512.png', 'iconos/icono.ico'
];
const RECURSOS = [
  'audio/bala1.mp3', 'audio/bala2.mp3', 'audio/bala3.mp3', 'audio/berserk1.mp3', 'audio/chispazo1.mp3', 'audio/chispazo2.mp3',
  'audio/combo1.mp3', 'audio/construir1.mp3', 'audio/construir2.mp3', 'audio/dronCae1.mp3', 'audio/explosion1.mp3', 'audio/explosion2.mp3',
  'audio/explosion3.mp3', 'audio/fusion1.mp3', 'audio/grande1.mp3', 'audio/hielo1.mp3', 'audio/hielo2.mp3', 'audio/jefe1.mp3',
  'audio/limpia1.mp3', 'audio/mejorar1.mp3', 'audio/metal1.mp3', 'audio/metal2.mp3', 'audio/metal3.mp3', 'audio/mina1.mp3',
  'audio/mina2.mp3', 'audio/misil1.mp3', 'audio/misil2.mp3', 'audio/muerte1.mp3', 'audio/muerte2.mp3', 'audio/muerte3.mp3',
  'audio/muerteRapida1.mp3', 'audio/muerteRapida2.mp3', 'audio/muerteRapida3.mp3', 'audio/plasma1.mp3', 'audio/plasma2.mp3', 'audio/plasma3.mp3',
  'audio/rayo1.mp3', 'audio/rayo2.mp3', 'audio/rayo3.mp3', 'audio/vender1.mp3', 'audio/vender2.mp3', 'audio/vida1.mp3',
  't3d/ametralladora.webp', 't3d/artilleria.webp', 't3d/base.webp', 't3d/blindado.webp', 't3d/calefactor.webp', 't3d/corredor.webp',
  't3d/crio.webp', 't3d/criobomba.webp', 't3d/domo.webp', 't3d/dron.webp', 't3d/glacial.webp', 't3d/iconos.webp',
  't3d/infiltrador.webp', 't3d/jefe.webp', 't3d/jefeFinal.webp', 't3d/laser.webp', 't3d/minas.webp', 't3d/minero.webp',
  't3d/misiles.webp', 't3d/nodriza.webp', 't3d/nucleo.webp', 't3d/plasma.webp', 't3d/prismatico.webp', 't3d/rayo.webp',
  't3d/reactor.webp', 't3d/rotativo.webp', 't3d/saboteador.webp', 't3d/soldado.webp', 't3d/tesla.webp'
];
const esRecurso = u => /\/(audio|t3d)\/[^/]+$/.test(new URL(u).pathname);

// Baja los recursos que falten, de a uno; si alguno falla no impide instalar (el juego usa el 2D o el sonido generado)
async function bajarRecursos() {
  const c = await caches.open(CACHE_REC);
  for (const f of RECURSOS) { try { if (!(await c.match(f))) await c.add(f); } catch (e) { /* se reintenta al usarlo */ } }
}

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      // solo las copias de este juego: la dirección github.io se comparte con otras páginas
      .then(ks => Promise.all(ks.filter(k => k.startsWith('last-hope-') && k !== CACHE && k !== CACHE_REC).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// La página avisa cuando ya cargó, para que esta descarga no compita con la partida
self.addEventListener('message', e => { if (e.data === 'recursos') e.waitUntil(bajarRecursos()); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (esRecurso(req.url)) {
    e.respondWith(caches.open(CACHE_REC).then(c => c.match(req, { ignoreSearch: true }).then(r => r ||
      fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }))));
    return;
  }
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
