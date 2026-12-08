import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  extractPushNotificationParam,
  stripPushNotificationParam,
} from './pushNotifications'

interface SwClickEvent {
  notification: {
    tag?: string
    data?: { url?: string; notificationId?: string }
    close: () => void
  }
  waitUntil: (promise: Promise<unknown>) => void
}

interface SwPushEvent {
  data?: {
    json: () => unknown
    text: () => string
  }
  waitUntil: (promise: Promise<unknown>) => void
}

function setupSwHarness(options?: {
  openWindowClient?: {
    url: string
    postMessage: ReturnType<typeof vi.fn>
    focus: ReturnType<typeof vi.fn>
    navigate?: ReturnType<typeof vi.fn>
  }
  openWindowResult?: { focus: ReturnType<typeof vi.fn> } | null
}) {
  const store = new Map<string, Response>()
  const fakeCache = {
    match: vi.fn((k: string) => Promise.resolve(store.get(k)?.clone())),
    put: vi.fn((k: string, res: Response) => {
      store.set(k, res)
      return Promise.resolve()
    }),
    delete: vi.fn((k: string) => Promise.resolve(store.delete(k))),
  }
  Object.defineProperty(window, 'caches', {
    value: { open: vi.fn().mockResolvedValue(fakeCache) },
    configurable: true,
  })

  const broadcastMessages: unknown[] = []
  class FakeBroadcastChannel {
    postMessage = vi.fn((msg: unknown) => {
      broadcastMessages.push(msg)
    })
    close = vi.fn()
  }
  Object.defineProperty(globalThis, 'BroadcastChannel', {
    value: FakeBroadcastChannel,
    configurable: true,
  })

  const matching = options?.openWindowClient ? [options.openWindowClient] : []
  const openWindowMock = vi.fn().mockResolvedValue(options?.openWindowResult ?? null)
  const showNotificationMock = vi.fn().mockResolvedValue(undefined)

  const listeners = new Map<string, (event: unknown) => void>()
  const fakeSelf = {
    location: { origin: 'https://egypro-onehub-staging.pages.dev' },
    skipWaiting: vi.fn(),
    clients: {
      claim: vi.fn(),
      matchAll: vi.fn().mockResolvedValue(matching),
      openWindow: openWindowMock,
    },
    registration: { showNotification: showNotificationMock },
    addEventListener: (name: string, fn: (event: unknown) => void) => {
      listeners.set(name, fn)
    },
  }

  const swCode = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8')
  runInNewContext(swCode, {
    self: fakeSelf,
    caches: window.caches,
    BroadcastChannel: FakeBroadcastChannel,
    URL,
    Response,
  })

  return {
    store,
    broadcastMessages,
    openWindowMock,
    showNotificationMock,
    listeners,
  }
}

describe('sw.js notificationclick iOS warm-resume', () => {
  const origCaches = window.caches
  const origBroadcastChannel = globalThis.BroadcastChannel

  afterEach(() => {
    Object.defineProperty(window, 'caches', { value: origCaches, configurable: true })
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      value: origBroadcastChannel,
      configurable: true,
    })
  })

  it('calls showNotification without a navigate option so WebKit fires notificationclick', async () => {
    const notifId = 'f1560653-60f0-448a-9209-1f34824286e6'
    const { listeners, showNotificationMock } = setupSwHarness()
    const pushHandler = listeners.get('push') as ((event: SwPushEvent) => void) | undefined
    expect(pushHandler).toBeDefined()

    const waited: Promise<unknown>[] = []
    pushHandler?.({
      data: {
        json: () => ({
          notificationId: notifId,
          title: 'New job assigned · SRV-2026-0007',
          body: 'Open OneHub to review site details and start.',
          url: '/services/requests/req-7',
          tag: `onehub:${notifId}`,
        }),
        text: () => '',
      },
      waitUntil: (p) => {
        waited.push(p)
      },
    })
    await Promise.all(waited)

    expect(showNotificationMock).toHaveBeenCalledTimes(1)
    const opts = showNotificationMock.mock.calls[0]?.[1] as Record<string, unknown>
    expect(opts).not.toHaveProperty('navigate')
    expect(opts.data).toEqual({
      url: '/services/requests/req-7',
      notificationId: notifId,
    })
  })

  it('parses RFC 8030 declarative payloads cleanly on non-declarative browsers without passing navigate option', async () => {
    const notifId = 'f1560653-60f0-448a-9209-1f34824286e6'
    const { listeners, showNotificationMock } = setupSwHarness()
    const pushHandler = listeners.get('push') as ((event: SwPushEvent) => void) | undefined
    expect(pushHandler).toBeDefined()

    const waited: Promise<unknown>[] = []
    pushHandler?.({
      data: {
        json: () => ({
          web_push: 8030,
          notification: {
            title: 'New job assigned · SRV-2026-0009',
            body: 'Open OneHub to review site details and start.',
            navigate: `https://egypro-onehub-staging.pages.dev/services/requests/req-9?service_request=req-9&push_notification=${notifId}`,
            tag: `onehub:${notifId}`,
            icon: 'https://egypro-onehub-staging.pages.dev/icon-192.png',
            silent: false,
            data: {
              url: '/services/requests/req-9?service_request=req-9',
              notificationId: notifId,
            },
          },
        }),
        text: () => '',
      },
      waitUntil: (p) => {
        waited.push(p)
      },
    })
    await Promise.all(waited)

    expect(showNotificationMock).toHaveBeenCalledTimes(1)
    expect(showNotificationMock.mock.calls[0]?.[0]).toBe('New job assigned · SRV-2026-0009')
    const opts = showNotificationMock.mock.calls[0]?.[1] as Record<string, unknown>
    expect(opts).not.toHaveProperty('navigate')
    expect(opts.tag).toBe(`onehub:${notifId}`)
    expect(opts.data).toEqual({
      url: '/services/requests/req-9?service_request=req-9',
      notificationId: notifId,
    })
  })

  it('falls back to clients.openWindow with push_notification query param when openWindow.navigate returns null', async () => {
    const notifId = 'f1560653-60f0-448a-9209-1f34824286e6'
    const ticketPath =
      '/services/requests/cbf0882b-097c-4ee7-a2cb-233b85f81f20?service_request=cbf0882b-097c-4ee7-a2cb-233b85f81f20'
    const expectedTargetUrl = `https://egypro-onehub-staging.pages.dev${ticketPath}&push_notification=${notifId}`

    const openWindow = {
      url: 'https://egypro-onehub-staging.pages.dev/profile',
      postMessage: vi.fn(),
      focus: vi.fn().mockRejectedValue(new DOMException('NotAllowedError', 'NotAllowedError')),
      navigate: vi.fn().mockResolvedValue(null),
    }

    const { store, broadcastMessages, openWindowMock, listeners } = setupSwHarness({
      openWindowClient: openWindow,
      openWindowResult: { focus: vi.fn() },
    })

    const clickHandler = listeners.get('notificationclick') as
      | ((event: SwClickEvent) => void)
      | undefined
    expect(clickHandler).toBeDefined()

    const waited: Promise<unknown>[] = []
    const closeSpy = vi.fn()
    clickHandler?.({
      notification: {
        tag: `onehub:${notifId}`,
        data: { url: ticketPath },
        close: closeSpy,
      },
      waitUntil: (p) => {
        waited.push(p)
      },
    })

    await Promise.all(waited)

    expect(closeSpy).toHaveBeenCalledTimes(1)
    expect(openWindow.postMessage).toHaveBeenCalledWith({
      type: 'ONEHUB_NAVIGATE',
      path: ticketPath,
      notificationId: notifId,
    })
    expect(broadcastMessages).toEqual([
      {
        type: 'ONEHUB_NAVIGATE',
        path: ticketPath,
        notificationId: notifId,
      },
    ])
    expect(openWindow.navigate).toHaveBeenCalledWith(expectedTargetUrl)
    expect(openWindowMock).toHaveBeenCalledWith(expectedTargetUrl)
    expect(openWindow.focus).not.toHaveBeenCalled()

    const pendingNav = (await store.get('/__onehub_pending_nav')?.json()) as {
      path: string
      notificationId: string
    }
    const pendingRead = (await store.get('/__onehub_pending_read')?.json()) as {
      ids: string[]
    }
    expect(pendingNav).toMatchObject({ path: ticketPath, notificationId: notifId })
    expect(pendingRead.ids).toEqual([notifId])
  })

  it('focuses navigated client without calling openWindow when openWindow.navigate succeeds', async () => {
    const notifId = 'f1560653-60f0-448a-9209-1f34824286e6'
    const ticketPath = '/services/requests/req-9'
    const expectedTargetUrl = `https://egypro-onehub-staging.pages.dev${ticketPath}?push_notification=${notifId}`
    const navigatedClient = {
      url: expectedTargetUrl,
      focus: vi.fn().mockResolvedValue(undefined),
    }

    const openWindow = {
      url: 'https://egypro-onehub-staging.pages.dev/profile',
      postMessage: vi.fn(),
      focus: vi.fn().mockResolvedValue(undefined),
      navigate: vi.fn().mockResolvedValue(navigatedClient),
    }

    const { openWindowMock, listeners } = setupSwHarness({
      openWindowClient: openWindow,
    })

    const clickHandler = listeners.get('notificationclick') as
      | ((event: SwClickEvent) => void)
      | undefined

    const waited: Promise<unknown>[] = []
    clickHandler?.({
      notification: {
        data: { url: ticketPath, notificationId: notifId },
        close: vi.fn(),
      },
      waitUntil: (p) => {
        waited.push(p)
      },
    })

    await Promise.all(waited)

    expect(openWindow.navigate).toHaveBeenCalledWith(expectedTargetUrl)
    expect(navigatedClient.focus).toHaveBeenCalledTimes(1)
    expect(openWindowMock).not.toHaveBeenCalled()
  })
})

describe('push_notification URL query helpers', () => {
  it('extracts valid push_notification UUIDs and rejects invalid values', () => {
    const notifId = 'f1560653-60f0-448a-9209-1f34824286e6'
    expect(extractPushNotificationParam(`?service_request=abc&push_notification=${notifId}`)).toBe(
      notifId,
    )
    expect(extractPushNotificationParam('?push_notification=not-a-uuid')).toBeNull()
    expect(extractPushNotificationParam('')).toBeNull()
  })

  it('strips push_notification while preserving existing params and hash', () => {
    const notifId = 'f1560653-60f0-448a-9209-1f34824286e6'
    expect(
      stripPushNotificationParam(
        '/services/requests/req-1',
        `?service_request=req-1&urgent=flag-1&push_notification=${notifId}`,
        '#flags',
      ),
    ).toBe('/services/requests/req-1?service_request=req-1&urgent=flag-1#flags')

    expect(
      stripPushNotificationParam('/my/assets', `?push_notification=${notifId}`, ''),
    ).toBe('/my/assets')
  })
})
