// Service worker do SIGE (aplicação instalável).
// Regras, de propósito conservadoras para nunca mostrar dados desactualizados:
//   - dados da API (outro domínio) e pedidos que não sejam GET: nunca tocados;
//   - páginas: sempre da rede; a cópia guardada só serve se não houver internet;
//   - /assets/ (nome com hash, nunca mudam de conteúdo): cache primeiro.
const CACHE = 'sige-v1'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add('/index.html')).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (e) => {
  const { request } = e
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return

  if (request.mode === 'navigate') {
    e.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put('/index.html', copia)) }
          return res
        })
        .catch(() => caches.match('/index.html'))
    )
    return
  }

  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(request).then((guardado) => guardado || fetch(request).then((res) => {
        // Nunca guardar o index.html devolvido no lugar de um ficheiro que já não existe.
        if (res.ok && !(res.headers.get('content-type') || '').includes('text/html')) {
          const copia = res.clone(); caches.open(CACHE).then((c) => c.put(request, copia))
        }
        return res
      }))
    )
  }
})
