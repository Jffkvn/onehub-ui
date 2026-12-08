import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  acknowledgePendingPushReadId,
  cleanupOrphanedPushSubscriptionIfUnowned,
  clearAllPendingPushState,
  clearPendingPushNavigation,
  consumePendingPushNavigation,
  disablePhoneNotifications,
  enablePhoneNotifications,
  extractPushNotificationId,
  getPhoneNotificationState,
  peekPendingPushReadIds,
  stopPhoneNotificationsBeforeSignOut,
  usePhoneNotifications,
} from './pushNotifications'

const { mockRpc, mockInvoke } = vi.hoisted(() => ({
  mockRpc: vi.fn<(fn: string, args?: Record<string, unknown>) => Promise<unknown>>(),
  mockInvoke: vi.fn<(fn: string, opts?: unknown) => Promise<unknown>>(),
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string, args?: Record<string, unknown>) => mockRpc(fn, args),
    functions: {
      invoke: (fn: string, opts?: unknown) => mockInvoke(fn, opts),
    },
  }),
}))

function setNavigatorProp(key: string, value: unknown) {
  Object.defineProperty(window.navigator, key, {
    value,
    configurable: true,
    writable: true,
  })
}

function deleteWindowProp(key: string) {
  try {
    Reflect.deleteProperty(window, key)
  } catch {
    Object.defineProperty(window, key, { value: undefined, configurable: true })
  }
}

describe('pushNotifications', () => {
  const origNotification = window.Notification
  const origPushManager = window.PushManager
  const origUA = navigator.userAgent
  const origStandalone = (navigator as { standalone?: boolean }).standalone

  beforeEach(() => {
    mockRpc.mockReset()
    mockInvoke.mockReset()
  })

  afterEach(() => {
    Object.defineProperty(window, 'Notification', { value: origNotification, configurable: true })
    Object.defineProperty(window, 'PushManager', { value: origPushManager, configurable: true })
    setNavigatorProp('userAgent', origUA)
    setNavigatorProp('standalone', origStandalone)
  })

  it('reports needs_install in iOS Safari tab before Add to Home Screen', async () => {
    setNavigatorProp('userAgent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)')
    setNavigatorProp('standalone', false)
    deleteWindowProp('PushManager')
    deleteWindowProp('Notification')

    expect(await getPhoneNotificationState()).toBe('needs_install')
  })

  it('calls Notification.requestPermission first on tap and saves Web Push subscription against signed-in account', async () => {
    const callOrder: string[] = []
    const mockSub = {
      endpoint: 'https://web.push.apple.com/Q-TEST-IPHONE',
      toJSON: () => ({
        endpoint: 'https://web.push.apple.com/Q-TEST-IPHONE',
        keys: { p256dh: 'p256dh-val', auth: 'auth-val' },
      }),
      unsubscribe: vi.fn().mockResolvedValue(true),
    }

    const requestPermission = vi.fn().mockImplementation(() => {
      callOrder.push('requestPermission')
      return Promise.resolve('granted' as NotificationPermission)
    })

    Object.defineProperty(window, 'Notification', {
      value: { permission: 'default', requestPermission },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue(null),
        subscribe: vi.fn().mockResolvedValue(mockSub),
      },
    }
    setNavigatorProp('serviceWorker', {
      register: vi.fn().mockResolvedValue(reg),
      getRegistration: vi.fn().mockResolvedValue(reg),
      ready: Promise.resolve(reg),
    })

    mockInvoke.mockImplementation(() => {
      callOrder.push('fetchPublicKey')
      return Promise.resolve({ data: { publicKey: 'BEl6TestPublicKey123' }, error: null })
    })
    mockRpc.mockImplementation(() => {
      callOrder.push('saveRpc')
      return Promise.resolve({ data: 'sub-uuid-1', error: null })
    })

    const nextState = await enablePhoneNotifications()
    expect(nextState).toBe('on')
    expect(callOrder[0]).toBe('requestPermission')
    expect(mockRpc).toHaveBeenCalledWith(
      'rpc_save_my_push_subscription',
      expect.objectContaining({
        p_endpoint: 'https://web.push.apple.com/Q-TEST-IPHONE',
        p_p256dh: 'p256dh-val',
        p_auth: 'auth-val',
      }),
    )
  })

  it('shows off when another account previously subscribed this device', async () => {
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted', requestPermission: vi.fn() },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-OTHER-USER',
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })
    mockRpc.mockResolvedValue({ data: { enabled: false, device_label: null }, error: null })

    expect(await getPhoneNotificationState()).toBe('off')
  })

  it('revokes device binding and unsubscribes on sign-out', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true)
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-SIGNOUT',
          unsubscribe,
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })
    mockRpc.mockResolvedValue({ data: 1, error: null })

    await stopPhoneNotificationsBeforeSignOut()

    expect(mockRpc).toHaveBeenCalledWith('rpc_stop_my_push_subscription', {
      p_endpoint: 'https://web.push.apple.com/Q-SIGNOUT',
      p_reason: 'signed_out',
    })
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('keeps local subscription and throws when manual Turn off fails server cleanup', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true)
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-TURNOFF-FAIL',
          unsubscribe,
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })
    mockRpc.mockResolvedValue({ data: null, error: { message: 'Network down' } })

    await expect(disablePhoneNotifications('turned_off')).rejects.toThrow(
      /Could not turn off phone notifications on the server/i,
    )
    expect(unsubscribe).not.toHaveBeenCalled()
  })

  it('throws when browser unsubscribe returns false during manual Turn off', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(false)
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-UNSUB-FALSE',
          unsubscribe,
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })
    mockRpc.mockResolvedValue({ data: 1, error: null })

    await expect(disablePhoneNotifications('turned_off')).rejects.toThrow(
      /could not clear its local subscription/i,
    )
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('consumes and clears pending wake-up navigation from Cache Storage while rejecting expired or external paths', async () => {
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

    // Valid recent warehouse request wake-up target
    await fakeCache.put(
      '/__onehub_pending_nav',
      new Response(JSON.stringify({ path: '/inventory/requests?request=fs-123', ts: Date.now() })),
    )
    expect(await consumePendingPushNavigation()).toBe('/inventory/requests?request=fs-123')
    expect(await consumePendingPushNavigation()).toBeNull()

    // Expired (>60s) wake-up target is discarded
    await fakeCache.put(
      '/__onehub_pending_nav',
      new Response(JSON.stringify({ path: '/services/requests/r1', ts: Date.now() - 120_000 })),
    )
    expect(await consumePendingPushNavigation()).toBeNull()

    // External URL is rejected
    await fakeCache.put(
      '/__onehub_pending_nav',
      new Response(JSON.stringify({ path: 'https://evil.example/phish', ts: Date.now() })),
    )
    expect(await consumePendingPushNavigation()).toBeNull()
  })

  it('extracts notification UUIDs from bare UUIDs or onehub tags and rejects invalid strings', () => {
    const id = '11111111-2222-4333-8444-555555555555'
    expect(extractPushNotificationId(id)).toBe(id)
    expect(extractPushNotificationId(`onehub:${id}`)).toBe(id)
    expect(extractPushNotificationId(`  onehub:${id}  `)).toBe(id)
    expect(extractPushNotificationId('onehub:not-a-uuid')).toBeNull()
    expect(extractPushNotificationId(null)).toBeNull()
  })

  it('tracks, acknowledges, expires, and clears pending push read IDs independently of navigation', async () => {
    const id1 = '11111111-2222-4333-8444-555555555555'
    const id2 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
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

    await fakeCache.put(
      '/__onehub_pending_nav',
      new Response(JSON.stringify({ path: '/services/requests/r1', ts: Date.now() })),
    )
    await fakeCache.put(
      '/__onehub_pending_read',
      new Response(JSON.stringify({ ids: [id1, `onehub:${id2}`, 'invalid', id1], ts: Date.now() })),
    )

    // Clearing nav keeps pending read IDs intact
    await clearPendingPushNavigation()
    expect(store.has('/__onehub_pending_nav')).toBe(false)
    expect(await peekPendingPushReadIds()).toEqual([id1, id2])

    await acknowledgePendingPushReadId(id1)
    expect(await peekPendingPushReadIds()).toEqual([id2])

    await acknowledgePendingPushReadId(id2)
    expect(await peekPendingPushReadIds()).toEqual([])
    expect(store.has('/__onehub_pending_read')).toBe(false)

    // Expired entries (>5 min) are discarded automatically
    await fakeCache.put(
      '/__onehub_pending_read',
      new Response(JSON.stringify({ ids: [id1], ts: Date.now() - 6 * 60_000 })),
    )
    expect(await peekPendingPushReadIds()).toEqual([])
    expect(store.has('/__onehub_pending_read')).toBe(false)

    // clearAllPendingPushState wipes both nav and read entries
    await fakeCache.put(
      '/__onehub_pending_nav',
      new Response(JSON.stringify({ path: '/services/requests/r1', ts: Date.now() })),
    )
    await fakeCache.put(
      '/__onehub_pending_read',
      new Response(JSON.stringify({ ids: [id1], ts: Date.now() })),
    )
    await clearAllPendingPushState()
    expect(store.has('/__onehub_pending_nav')).toBe(false)
    expect(store.has('/__onehub_pending_read')).toBe(false)
  })

  it('rejects sign-out when both server revoke and local unsubscribe fail or time out', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(false)
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-BOTH-FAIL',
          unsubscribe,
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })

    // Case 1: RPC rejects (network offline) AND local unsubscribe returns false
    mockRpc.mockRejectedValueOnce(new Error('Network error'))
    await expect(stopPhoneNotificationsBeforeSignOut(50)).rejects.toThrow(
      /Could not disconnect phone notifications on this device/i,
    )

    // Case 2: RPC hangs past timeout AND local unsubscribe rejects
    unsubscribe.mockRejectedValueOnce(new Error('PushService unavailable'))
    mockRpc.mockImplementationOnce(() => new Promise(() => undefined))
    await expect(stopPhoneNotificationsBeforeSignOut(20)).rejects.toThrow(
      /Could not disconnect phone notifications on this device/i,
    )
  })

  it('allows sign-out when at least one of server revoke or local unsubscribe succeeds', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true)
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-ONE-SUCCEEDS',
          unsubscribe,
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })

    // Offline server revoke fails, but local unsubscribe succeeds -> device token invalidated
    mockRpc.mockRejectedValueOnce(new Error('Offline'))
    await expect(stopPhoneNotificationsBeforeSignOut(50)).resolves.toBeUndefined()

    // Server revoke succeeds, even if local unsubscribe returns false -> server stops sending
    unsubscribe.mockResolvedValueOnce(false)
    mockRpc.mockResolvedValueOnce({ data: 1, error: null })
    await expect(stopPhoneNotificationsBeforeSignOut(50)).resolves.toBeUndefined()
  })

  it('cleans up orphaned browser push subscriptions on login only when server reports unowned', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true)
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-ORPHAN',
          unsubscribe,
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })

    // RPC error -> do not accidentally delete subscription
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'Temporary error' } })
    expect(await cleanupOrphanedPushSubscriptionIfUnowned()).toBe(false)
    expect(unsubscribe).not.toHaveBeenCalled()

    // Owned by current user -> keep active
    mockRpc.mockResolvedValueOnce({ data: { enabled: true, device_label: 'iPhone' }, error: null })
    expect(await cleanupOrphanedPushSubscriptionIfUnowned()).toBe(false)
    expect(unsubscribe).not.toHaveBeenCalled()

    // Orphaned (belongs to previous account or revoked) -> unsubscribe locally
    mockRpc.mockResolvedValueOnce({ data: { enabled: false, device_label: null }, error: null })
    expect(await cleanupOrphanedPushSubscriptionIfUnowned()).toBe(true)
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('bounds hanging browser unsubscribe by timeout on sign-out', async () => {
    const neverEndingUnsubscribe = vi.fn(() => new Promise<boolean>(() => undefined))
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-HANG-UNSUB',
          unsubscribe: neverEndingUnsubscribe,
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })

    // Server succeeds while browser unsubscribe hangs -> resolves promptly
    mockRpc.mockResolvedValueOnce({ data: 1, error: null })
    await expect(stopPhoneNotificationsBeforeSignOut(25)).resolves.toBeUndefined()

    // Server fails while browser unsubscribe hangs -> rejects promptly after timeout
    mockRpc.mockRejectedValueOnce(new Error('Network down'))
    await expect(stopPhoneNotificationsBeforeSignOut(25)).rejects.toThrow(
      /Could not disconnect phone notifications on this device/i,
    )
  })

  it('distinguishes failed or timed-out subscription lookup from genuinely empty subscription', async () => {
    const getSubscription = vi.fn()
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription,
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })

    // Rejected lookup during sign-out must NOT pretend there was no subscription
    getSubscription.mockRejectedValueOnce(new Error('PushManager broken'))
    await expect(stopPhoneNotificationsBeforeSignOut(25)).rejects.toThrow(
      /Could not verify phone notifications on this device/i,
    )

    // Timed-out lookup during sign-out also throws
    getSubscription.mockImplementationOnce(() => new Promise(() => undefined))
    await expect(stopPhoneNotificationsBeforeSignOut(25)).rejects.toThrow(
      /Could not verify phone notifications on this device/i,
    )

    // Rejected lookup during manual Turn off also throws
    getSubscription.mockRejectedValueOnce(new Error('PushManager broken'))
    await expect(disablePhoneNotifications('turned_off')).rejects.toThrow(
      /Could not verify phone notifications on this device/i,
    )

    // Genuine null lookup -> no active subscription, resolves cleanly
    getSubscription.mockResolvedValueOnce(null)
    await expect(stopPhoneNotificationsBeforeSignOut(25)).resolves.toBeUndefined()
  })

  it('does not let a delayed login cleanup unsubscribe a newly enabled opt-in', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true)
    const sub = {
      endpoint: 'https://web.push.apple.com/Q-RACE-OPTIN',
      toJSON: () => ({
        endpoint: 'https://web.push.apple.com/Q-RACE-OPTIN',
        keys: { p256dh: 'p256dh-val', auth: 'auth-val' },
      }),
      unsubscribe,
    }
    Object.defineProperty(window, 'Notification', {
      value: {
        permission: 'granted',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue(sub),
        subscribe: vi.fn().mockResolvedValue(sub),
      },
    }
    setNavigatorProp('serviceWorker', {
      register: vi.fn().mockResolvedValue(reg),
      getRegistration: vi.fn().mockResolvedValue(reg),
      ready: Promise.resolve(reg),
    })

    let resolveDelayedStatus!: (val: unknown) => void
    const delayedStatusPromise = new Promise((resolve) => {
      resolveDelayedStatus = resolve
    })

    mockInvoke.mockResolvedValueOnce({ data: { publicKey: 'BEl6TestPublicKey123' }, error: null })
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'rpc_get_my_push_subscription_status') {
        return delayedStatusPromise
      }
      if (fn === 'rpc_save_my_push_subscription') {
        return Promise.resolve({ data: 'sub-uuid-race', error: null })
      }
      return Promise.resolve({ data: null, error: null })
    })

    // Start background login cleanup before user opts in
    const cleanupPromise = cleanupOrphanedPushSubscriptionIfUnowned()

    // Wait a microtask so cleanup is in-flight waiting on status RPC, then user completes opt-in
    await Promise.resolve()
    expect(await enablePhoneNotifications()).toBe('on')

    // Now the stale login cleanup response arrives saying enabled: false
    resolveDelayedStatus({ data: { enabled: false, device_label: null }, error: null })
    expect(await cleanupPromise).toBe(false)
    expect(unsubscribe).not.toHaveBeenCalled()
  })

  it('uses a single shared timeout budget on sign-out instead of stacking timeouts', async () => {
    const neverEnding = () => new Promise<never>(() => undefined)
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    Object.defineProperty(window, 'caches', {
      value: { open: vi.fn(neverEnding) },
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-SINGLE-BUDGET',
          unsubscribe: neverEnding,
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })
    mockRpc.mockImplementation(neverEnding)

    const started = Date.now()
    await expect(stopPhoneNotificationsBeforeSignOut(40)).rejects.toThrow(
      /Could not disconnect phone notifications on this device/i,
    )
    expect(Date.now() - started).toBeLessThan(110)
  })

  it('bounds hanging manual Turn off across lookup, server revoke, and browser unsubscribe', async () => {
    const getSubscription = vi.fn()
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted' },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription,
      },
    }
    setNavigatorProp('serviceWorker', {
      getRegistration: vi.fn().mockResolvedValue(reg),
    })

    // 1. Lookup hangs -> rejects promptly
    getSubscription.mockImplementationOnce(() => new Promise(() => undefined))
    await expect(disablePhoneNotifications('turned_off', { timeoutMs: 25 })).rejects.toThrow(
      /Could not verify phone notifications on this device/i,
    )

    // 2. Server revoke hangs -> rejects promptly
    getSubscription.mockResolvedValueOnce({
      endpoint: 'https://web.push.apple.com/Q-TURNOFF-HANG-RPC',
      unsubscribe: vi.fn().mockResolvedValue(true),
    })
    mockRpc.mockImplementationOnce(() => new Promise(() => undefined))
    await expect(disablePhoneNotifications('turned_off', { timeoutMs: 25 })).rejects.toThrow(
      /Could not turn off phone notifications on the server/i,
    )

    // 3. Local browser unsubscribe hangs -> rejects promptly
    getSubscription.mockResolvedValueOnce({
      endpoint: 'https://web.push.apple.com/Q-TURNOFF-HANG-UNSUB',
      unsubscribe: vi.fn(() => new Promise<boolean>(() => undefined)),
    })
    mockRpc.mockResolvedValueOnce({ data: 1, error: null })
    await expect(disablePhoneNotifications('turned_off', { timeoutMs: 25 })).rejects.toThrow(
      /could not clear its local subscription/i,
    )
  })

  it('waits for an already-in-progress cleanup unsubscribe before opting in and rejects if it stalls', async () => {
    const oldSub = {
      endpoint: 'https://web.push.apple.com/Q-OLD-DOOMED',
      toJSON: () => ({
        endpoint: 'https://web.push.apple.com/Q-OLD-DOOMED',
        keys: { p256dh: 'old-p256dh', auth: 'old-auth' },
      }),
      unsubscribe: vi.fn(),
    }
    const freshSub = {
      endpoint: 'https://web.push.apple.com/Q-FRESH-OPTIN',
      toJSON: () => ({
        endpoint: 'https://web.push.apple.com/Q-FRESH-OPTIN',
        keys: { p256dh: 'fresh-p256dh', auth: 'fresh-auth' },
      }),
      unsubscribe: vi.fn().mockResolvedValue(true),
    }

    let currentSub: typeof oldSub | typeof freshSub | null = oldSub
    let resolveInFlightUnsubscribe!: (v: boolean) => void
    oldSub.unsubscribe.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolveInFlightUnsubscribe = (v: boolean) => {
            if (v) currentSub = null
            resolve(v)
          }
        }),
    )

    const callOrder: string[] = []
    const requestPermission = vi.fn().mockImplementation(() => {
      callOrder.push('requestPermission')
      return Promise.resolve('granted')
    })

    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted', requestPermission },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const subscribe = vi.fn().mockImplementation(() => {
      callOrder.push('subscribe')
      currentSub = freshSub
      return Promise.resolve(freshSub)
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn(() => Promise.resolve(currentSub)),
        subscribe,
      },
    }
    setNavigatorProp('serviceWorker', {
      register: vi.fn().mockResolvedValue(reg),
      getRegistration: vi.fn().mockResolvedValue(reg),
      ready: Promise.resolve(reg),
    })

    mockInvoke.mockImplementation(() => {
      callOrder.push('fetchVapidKey')
      return Promise.resolve({ data: { publicKey: 'BEl6TestPublicKey123' }, error: null })
    })
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'rpc_get_my_push_subscription_status') {
        return Promise.resolve({ data: { enabled: false, device_label: null }, error: null })
      }
      if (fn === 'rpc_save_my_push_subscription') {
        callOrder.push('saveRpc')
        return Promise.resolve({ data: 'sub-uuid-fresh', error: null })
      }
      return Promise.resolve({ data: null, error: null })
    })

    // Start login cleanup and advance until latestSub.unsubscribe() is mid-flight
    const cleanupPromise = cleanupOrphanedPushSubscriptionIfUnowned()
    await waitFor(() => expect(oldSub.unsubscribe).toHaveBeenCalledTimes(1))

    // User taps Enable phone notifications while oldSub.unsubscribe() is still in flight
    const enablePromise = enablePhoneNotifications({ timeoutMs: 200 })
    await waitFor(() => expect(requestPermission).toHaveBeenCalledTimes(1))
    // Must not subscribe or save before the in-progress unsubscribe finishes
    expect(subscribe).not.toHaveBeenCalled()

    // Finish the old unsubscribe; Enable now creates and saves the fresh subscription
    resolveInFlightUnsubscribe(true)
    expect(await cleanupPromise).toBe(true)
    expect(await enablePromise).toBe('on')
    expect(callOrder).toEqual(['requestPermission', 'fetchVapidKey', 'subscribe', 'saveRpc'])
    expect(mockRpc).toHaveBeenCalledWith(
      'rpc_save_my_push_subscription',
      expect.objectContaining({
        p_endpoint: 'https://web.push.apple.com/Q-FRESH-OPTIN',
      }),
    )

    // Case 2: If in-progress cleanup unsubscribe stalls past timeout, opt-in fails cleanly instead of saving doomed endpoint
    let releaseStalled!: (v: boolean) => void
    currentSub = oldSub
    oldSub.unsubscribe.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          releaseStalled = resolve
        }),
    )
    const stalledCleanup = cleanupOrphanedPushSubscriptionIfUnowned()
    await waitFor(() => expect(oldSub.unsubscribe).toHaveBeenCalledTimes(2))
    await expect(enablePhoneNotifications({ timeoutMs: 25 })).rejects.toThrow(
      /Previous phone notification cleanup is still finishing/i,
    )
    releaseStalled(true)
    await stalledCleanup
  })

  it('keeps On and Off aligned with last confirmed state when Enable or Turn off fails', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(false)
    Object.defineProperty(window, 'Notification', {
      value: {
        permission: 'granted',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      },
      configurable: true,
    })
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
    })
    const reg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://web.push.apple.com/Q-HOOK-STATE',
          toJSON: () => ({
            endpoint: 'https://web.push.apple.com/Q-HOOK-STATE',
            keys: { p256dh: 'k1', auth: 'k2' },
          }),
          unsubscribe,
        }),
      },
    }
    setNavigatorProp('serviceWorker', {
      register: vi.fn().mockResolvedValue(reg),
      getRegistration: vi.fn().mockResolvedValue(reg),
      ready: Promise.resolve(reg),
    })

    // Initial confirmed state is 'on'
    mockRpc.mockResolvedValueOnce({ data: { enabled: true, device_label: 'iPhone' }, error: null })
    const { result } = renderHook(() => usePhoneNotifications('user-1'))
    await waitFor(() => expect(result.current.state).toBe('on'))

    // Even if server revoke succeeded, browser unsubscribe returned false -> state MUST remain 'on' (not falsely 'off')
    mockRpc.mockResolvedValueOnce({ data: 1, error: null })
    await act(async () => {
      await result.current.disable()
    })
    expect(result.current.state).toBe('on')
    expect(result.current.error).toMatch(/could not clear its local subscription/i)

    // When both server revoke and local unsubscribe succeed -> transitions to confirmed 'off'
    mockRpc.mockResolvedValueOnce({ data: 1, error: null })
    unsubscribe.mockResolvedValueOnce(true)
    await act(async () => {
      await result.current.disable()
    })
    expect(result.current.state).toBe('off')
    expect(result.current.error).toBeNull()

    // When Enable fails to save on server -> state stays 'off' with visible error
    mockInvoke.mockResolvedValueOnce({ data: { publicKey: 'BEl6TestPublicKey123' }, error: null })
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'Save denied' } })
    await act(async () => {
      await result.current.enable()
    })
    expect(result.current.state).toBe('off')
    expect(result.current.error).toMatch(/Save denied/i)
  })
})
