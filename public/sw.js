/*
 * OneHub push-only Service Worker.
 * Intentionally has NO fetch/cache handler so OneHub's app-version.json updates remain immediate.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TAG_UUID_RE = /^onehub:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
const PENDING_NAV_CACHE = 'onehub-push-nav'
const PENDING_NAV_KEY = '/__onehub_pending_nav'
const PENDING_READ_KEY = '/__onehub_pending_read'
const PENDING_READ_TTL_MS = 5 * 60 * 1000

function extractNotificationId(rawId, rawTag) {
  if (typeof rawId === 'string') {
    const trimmed = rawId.trim()
    if (UUID_RE.test(trimmed)) return trimmed
  }
  if (typeof rawTag === 'string') {
    const match = rawTag.trim().match(TAG_UUID_RE)
    if (match) return match[1]
  }
  return null
}

function safeNotificationPath(rawUrl) {
  if (typeof rawUrl !== 'string') return '/'
  const trimmed = rawUrl.trim()
  if (!trimmed) return '/'
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.origin === self.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`
    }
  } catch {
    // Fall back to home if invalid URL
  }
  return '/'
}

function buildNotificationTargetUrl(safePath, notificationId) {
  const url = new URL(safePath, self.location.origin)
  if (notificationId) {
    url.searchParams.set('push_notification', notificationId)
  }
  return url.href
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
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

  const notif =
    payload && typeof payload.notification === 'object' && payload.notification !== null
      ? payload.notification
      : payload
  const notifData = notif && typeof notif.data === 'object' && notif.data !== null ? notif.data : {}
  const title =
    typeof notif.title === 'string' && notif.title.trim() ? notif.title.trim() : 'OneHub'
  const body =
    typeof notif.body === 'string' && notif.body.trim()
      ? notif.body.trim()
      : 'Open OneHub to view this update.'
  const rawUrl =
    typeof notifData.url === 'string' && notifData.url.trim()
      ? notifData.url
      : typeof notif.navigate === 'string' && notif.navigate.trim()
        ? notif.navigate
        : typeof payload.url === 'string'
          ? payload.url
          : '/'
  const safePath = safeNotificationPath(rawUrl)
  const tag =
    typeof notif.tag === 'string' && notif.tag.trim()
      ? notif.tag.trim()
      : typeof payload.tag === 'string' && payload.tag.trim()
        ? payload.tag.trim()
        : undefined
  const notificationId = extractNotificationId(
    notifData.notificationId || payload.notificationId,
    tag,
  )

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag,
      renotify: false,
      data: { url: safePath, notificationId },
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
  const notificationId = extractNotificationId(
    event.notification.data && event.notification.data.notificationId,
    event.notification.tag,
  )
  const targetUrl = buildNotificationTargetUrl(safePath, notificationId)

  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(PENDING_NAV_CACHE)
        const now = Date.now()
        await cache.put(
          PENDING_NAV_KEY,
          new Response(JSON.stringify({ path: safePath, notificationId, ts: now }), {
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        if (notificationId) {
          let existingIds = []
          try {
            const existing = await cache.match(PENDING_READ_KEY)
            if (existing) {
              const parsed = await existing.json()
              if (
                parsed &&
                typeof parsed.ts === 'number' &&
                now - parsed.ts <= PENDING_READ_TTL_MS &&
                Array.isArray(parsed.ids)
              ) {
                existingIds = parsed.ids.filter(
                  (id) => typeof id === 'string' && UUID_RE.test(id),
                )
              }
            }
          } catch {
            existingIds = []
          }
          const lower = notificationId.toLowerCase()
          const merged = [
            ...existingIds.filter((id) => id.toLowerCase() !== lower),
            notificationId,
          ].slice(-10)
          await cache.put(
            PENDING_READ_KEY,
            new Response(JSON.stringify({ ids: merged, ts: now }), {
              headers: { 'Content-Type': 'application/json' },
            }),
          )
        }
      } catch {
        // Ignore Cache Storage errors and still focus or open window
      }
      const message = { type: 'ONEHUB_NAVIGATE', path: safePath, notificationId }
      try {
        if (typeof BroadcastChannel === 'function') {
          const channel = new BroadcastChannel(PENDING_NAV_CACHE)
          channel.postMessage(message)
          channel.close()
        }
      } catch {
        // Ignore BroadcastChannel errors
      }
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const matchingWindows = windows.filter((win) => win.url.startsWith(self.location.origin))
      if (matchingWindows.length > 0) {
        for (const win of matchingWindows) {
          try {
            win.postMessage(message)
          } catch {
            // Ignore postMessage errors on individual clients
          }
        }
        const openWindow = matchingWindows[0]
        let navigatedClient = null
        if ('navigate' in openWindow && typeof openWindow.navigate === 'function') {
          navigatedClient = await openWindow.navigate(targetUrl).catch(() => null)
        }
        const didNavigate =
          Boolean(navigatedClient) &&
          (typeof navigatedClient.url !== 'string' || navigatedClient.url === targetUrl)
        if (didNavigate) {
          await navigatedClient.focus().catch(() => undefined)
          return
        }
        const opened = await self.clients.openWindow(targetUrl).catch(() => null)
        if (!opened) {
          await openWindow.focus().catch(() => undefined)
        }
        return
      }
      await self.clients.openWindow(targetUrl)
    })(),
  )
})
