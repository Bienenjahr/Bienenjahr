// Hält die App ohne Empfang startbereit und empfängt Push-Mitteilungen.
const SHELL = 'app-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

// Beim ersten Besuch sind die Dateien schon geladen, bevor dieser Dienst läuft. Die App nennt sie ihm deshalb.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'keep') return
  e.waitUntil(caches.open(SHELL).then((c) => Promise.all(e.data.urls.map(async (u) => {
    if (u === '/') return (await c.match(u)) ? undefined : saveShell(await fetch(u))
    if (!isFile(await c.match(u))) await keep(u, await fetch(u))
  })).catch(() => undefined)))
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (e.request.mode === 'navigate') e.respondWith(page(e))
  else if (url.pathname.startsWith('/assets/')) e.respondWith(asset(e.request))
  else if (/^\/[\w-]+\.(png|webmanifest|js)$/.test(url.pathname)) e.respondWith(fetch(e.request).then((r) => keep(e.request, r)).catch(() => caches.match(e.request)))
})

// Fehlt eine Datei, schickt der Server die Startseite. Als Programmdatei gespeichert, bliebe die App für immer weiß.
const isFile = (r) => Boolean(r?.ok) && !/text\/html/.test(r.headers.get('content-type') ?? '')
async function keep(request, response) {
  if (isFile(response)) await (await caches.open(SHELL)).put(request, response.clone())
  return response
}
// Merkt sich eine Startseite erst, wenn auch alle ihre Dateien da sind. Sonst passt sie ohne Empfang nicht zu dem, was gespeichert ist.
async function saveShell(response) {
  if (!response.ok) return
  const cache = await caches.open(SHELL), html = await response.clone().text()
  for (const [url] of html.matchAll(/\/assets\/[\w.-]+\.(?:js|css)/g)) {
    if (isFile(await cache.match(url))) continue
    const file = await fetch(url)
    if (!isFile(file)) return
    await cache.put(url, file)
  }
  await cache.put('/', response)
}
// Seiten: immer die neueste Fassung, bei schlechtem Empfang nach 4 Sekunden die gespeicherte
async function page(event) {
  const cache = await caches.open(SHELL)
  const saved = await cache.match('/')
  const fresh = fetch(event.request)
  event.waitUntil(fresh.then((r) => r.clone()).then(saveShell).catch(() => undefined))
  if (!saved) return fresh
  return Promise.race([fresh.catch(() => saved), new Promise((ok) => setTimeout(() => ok(saved), 4000))])
}
// Dateien in /assets/ tragen eine Prüfsumme im Namen und ändern sich nie
async function asset(request) {
  const cache = await caches.open(SHELL)
  const saved = await cache.match(request)
  if (isFile(saved)) return saved
  const response = await keep(request, await fetch(request))
  if (!isFile(response)) return new Response('', { status: 404 }) // start.js lädt dann neu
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
