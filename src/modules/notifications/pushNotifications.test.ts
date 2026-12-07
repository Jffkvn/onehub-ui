import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  enablePhoneNotifications,
  getPhoneNotificationState,
  stopPhoneNotificationsBeforeSignOut,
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
})
