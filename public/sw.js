// Hält die App ohne Empfang startbereit und empfängt Push-Mitteilungen.
const SHELL = 'app-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

// Beim ersten Besuch sind die Dateien schon geladen, bevor dieser Dienst läuft. Die App nennt sie ihm deshalb.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'keep') return
  e.waitUntil(caches.open(SHELL).then((c) => Promise.all(e.data.urls.map(async (u) => {
    if (!(await c.match(u))) await c.add(u).catch(() => undefined)
  }))))
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (e.request.mode === 'navigate') e.respondWith(page(e.request))
  else if (url.pathname.startsWith('/assets/')) e.respondWith(asset(e.request))
  else if (/^\/[\w-]+\.(png|webmanifest)$/.test(url.pathname)) e.respondWith(fetch(e.request).then((r) => keep(e.request, r)).catch(() => caches.match(e.request)))
})

async function keep(request, response) {
  if (response.ok) await (await caches.open(SHELL)).put(request, response.clone())
  return response
}
// Seiten: immer die neueste Fassung, bei schlechtem Empfang nach 4 Sekunden die gespeicherte
async function page(request) {
  const cache = await caches.open(SHELL)
  const saved = await cache.match('/')
  const fresh = fetch(request).then((r) => { if (r.ok) cache.put('/', r.clone()); return r })
  if (!saved) return fresh
  return Promise.race([fresh.catch(() => saved), new Promise((ok) => setTimeout(() => ok(saved), 4000))])
}
// Dateien in /assets/ tragen eine Prüfsumme im Namen und ändern sich nie
async function asset(request) {
  const cache = await caches.open(SHELL)
  const saved = await cache.match(request)
  if (saved) return saved
  const response = await keep(request, await fetch(request))
  const old = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith('/assets/'))
  await Promise.all(old.slice(0, Math.max(0, old.length - 80)).map((r) => cache.delete(r)))
  return response
}

self.addEventListener('push', (e) => {
  let m = {}
  try { m = e.data.json() } catch { /* unlesbar: allgemeiner Hinweis */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(m.title || 'Imkerverein', {
      body: m.body || 'Es gibt etwas Neues.', icon: '/icon-192.png', badge: '/badge.png', lang: 'de', data: { path: m.path || '/mitteilungen' },
    }),
    self.clients.matchAll({ type: 'window' }).then((all) => all.forEach((c) => c.postMessage({ type: 'refresh' }))),
  ]))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const path = /^\/(?![\/\\])/.test(e.notification.data.path) ? e.notification.data.path : '/mitteilungen'
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (all) => {
    if (!all.length) return self.clients.openWindow(path)
    all[0].postMessage({ type: 'open', path })
    return all[0].focus()
  }))
})
