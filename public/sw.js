/*
 * OneHub push-only Service Worker.
 * Intentionally has NO fetch/cache handler so OneHub's app-version.json updates remain immediate.
 */

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let payload = {}
  if (event.data) {
    try {
      payload = event.data.json()
    } catch {
      payload = { body: event.data.text() }
    }
  }

  const title = typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : 'OneHub'
  const body =
    typeof payload.body === 'string' && payload.body.trim()
      ? payload.body.trim()
      : 'Open OneHub to view this update.'
  const rawUrl = typeof payload.url === 'string' ? payload.url.trim() : '/'
  const safePath = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/'
  const tag = typeof payload.tag === 'string' && payload.tag.trim() ? payload.tag.trim() : undefined

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag,
      renotify: false,
      data: { url: safePath },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const rawPath =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/'
  const safePath = rawPath.startsWith('/') && !rawPath.startsWith('//') ? rawPath : '/'
  const targetUrl = new URL(safePath, self.location.origin).href

  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open('onehub-push-nav')
        await cache.put(
          '/__onehub_pending_nav',
          new Response(JSON.stringify({ path: safePath, ts: Date.now() }), {
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } catch {
        // Ignore Cache Storage errors and still focus or open window
      }
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const openWindow = windows.find((win) => win.url.startsWith(self.location.origin))
      if (openWindow) {
        await openWindow.focus()
        openWindow.postMessage({ type: 'ONEHUB_NAVIGATE', path: safePath })
        if ('navigate' in openWindow && typeof openWindow.navigate === 'function') {
          await openWindow.navigate(targetUrl).catch(() => undefined)
        }
        return
      }
      await self.clients.openWindow(targetUrl)
    })(),
  )
})
