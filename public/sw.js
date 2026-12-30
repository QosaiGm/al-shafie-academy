const CACHE_NAME = 'al-shafie-shell-v2'
const SHELL_FILES = ['./', './manifest.webmanifest', './icons/academy.svg', './icons/academy-192.png', './icons/academy-512.png']

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    await Promise.all(SHELL_FILES.map(async path => {
      try {
        const response = await fetch(path, { cache: 'reload' })
        if (response.ok) await cache.put(path, response)
      } catch {
        // Keep installation available when a nonessential shell asset is offline.
      }
    }))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith('al-shafie-shell-') && name !== CACHE_NAME).map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (/\/(rest\/v1|auth\/v1|functions\/v1)\//.test(url.pathname)) return

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request)
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME)
          await cache.put('./', response.clone())
        }
        return response
      } catch {
        return (await caches.match('./')) || Response.error()
      }
    })())
    return
  }

  if (!['script', 'style', 'image', 'font'].includes(request.destination)) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(request)
    const update = fetch(request).then(response => {
      if (response.ok) void cache.put(request, response.clone())
      return response
    })
    return cached || update
  })())
})

