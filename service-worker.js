// KOSA v3.0 — PWA sem prender versão velha:
// páginas e scripts sempre buscam a rede primeiro (cache só de reserva
// offline); ícones e imagens podem vir do cache. Nada de API externa
// (GitHub/memória) passa por cache.
const CACHE = 'kosa-v3';
const RESERVA = ['./', './index.html', './sistema.js', './jarvis.js',
  './manifest.json', './l192.png', './l512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(RESERVA).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(
        nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API externa: rede direto

  const documento = req.mode === 'navigate' ||
    /\.(html|js|json)$/.test(url.pathname) || url.pathname.endsWith('/');
  if (documento) {
    // Rede primeiro: versão nova aparece na hora; cache só se estiver offline.
    event.respondWith(
      fetch(req)
        .then((resp) => {
          const copia = resp.clone();
          caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
          return resp;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }
  // Imagens/ícones: cache primeiro, atualiza por trás.
  event.respondWith(
    caches.match(req).then((guardado) => {
      const rede = fetch(req).then((resp) => {
        const copia = resp.clone();
        caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
        return resp;
      }).catch(() => guardado);
      return guardado || rede;
    })
  );
});
