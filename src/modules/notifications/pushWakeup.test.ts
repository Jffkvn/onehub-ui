import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'

interface SwClickEvent {
  notification: {
    tag?: string
    data?: { url?: string; notificationId?: string }
    close: () => void
  }
  waitUntil: (promise: Promise<unknown>) => void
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

  it('writes pending nav/read state, broadcasts, postMessages, and navigates even when openWindow.focus rejects', async () => {
    const notifId = 'f1560653-60f0-448a-9209-1f34824286e6'
    const ticketPath =
      '/services/requests/cbf0882b-097c-4ee7-a2cb-233b85f81f20?service_request=cbf0882b-097c-4ee7-a2cb-233b85f81f20'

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

    const openWindow = {
      url: 'https://egypro-onehub-staging.pages.dev/profile',
      postMessage: vi.fn(),
      focus: vi.fn().mockRejectedValue(new DOMException('NotAllowedError', 'NotAllowedError')),
      navigate: vi.fn().mockResolvedValue(null),
    }

    const listeners = new Map<string, (event: SwClickEvent) => void>()
    const fakeSelf = {
      location: { origin: 'https://egypro-onehub-staging.pages.dev' },
      skipWaiting: vi.fn(),
      clients: {
        claim: vi.fn(),
        matchAll: vi.fn().mockResolvedValue([openWindow]),
        openWindow: vi.fn(),
      },
      registration: { showNotification: vi.fn() },
      addEventListener: (name: string, fn: (event: SwClickEvent) => void) => {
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

    const clickHandler = listeners.get('notificationclick')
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
    expect(openWindow.focus).toHaveBeenCalledTimes(1)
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
    expect(openWindow.navigate).toHaveBeenCalledWith(
      `https://egypro-onehub-staging.pages.dev${ticketPath}`,
    )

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
})
