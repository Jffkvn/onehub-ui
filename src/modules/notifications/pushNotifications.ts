import { useCallback, useEffect, useState } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'

export type PhoneNotificationState =
  | 'checking'
  | 'unsupported'
  | 'needs_install'
  | 'not_configured'
  | 'blocked'
  | 'off'
  | 'on'

export function isIOSDevice(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1
}

export function isInstalledStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false
  const iosStandalone = Boolean((window.navigator as { standalone?: boolean }).standalone)
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches
  return iosStandalone || mediaStandalone
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

export function urlBase64ToUint8Array(base64url: string): Uint8Array {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Phone'
  const ua = navigator.userAgent
  if (/iPhone/i.test(ua)) return 'iPhone'
  if (/iPad/i.test(ua)) return 'iPad'
  const androidMatch = ua.match(/Android [\d.]+; ([^;)]+)/)
  if (androidMatch?.[1]) return androidMatch[1].trim().slice(0, 60)
  return 'Phone'
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null
  }
  try {
    return await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
  } catch {
    return null
  }
}

async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null
  const reg =
    (await navigator.serviceWorker.getRegistration('/')) ??
    (await navigator.serviceWorker.getRegistration())
  if (!reg?.pushManager) return null
  return (await reg.pushManager.getSubscription()) ?? null
}

async function fetchVapidPublicKey(): Promise<string | null> {
  const client = getSupabaseClient()
  const res = (await client.functions.invoke('send-push', { method: 'GET' })) as {
    data: unknown
    error: unknown
  }
  if (res.error || !res.data || typeof res.data !== 'object') return null
  const key = (res.data as { publicKey?: unknown }).publicKey
  return typeof key === 'string' && key.trim() ? key.trim() : null
}

let pushSubscriptionGeneration = 0
let pushEnableInFlight = 0
let pendingCleanupUnsubscribe: Promise<boolean> | null = null
const SUBSCRIPTION_LOOKUP_FAILED = Symbol('SUBSCRIPTION_LOOKUP_FAILED')
const PUSH_OPERATION_TIMEOUT_MS = 5000
const SIGN_OUT_PUSH_TIMEOUT_MS = PUSH_OPERATION_TIMEOUT_MS

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, onTimeout: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeoutPromise = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(onTimeout()), Math.max(0, timeoutMs))
  })
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer)
    }
  })
}

async function fetchConfirmedPhoneNotificationState(): Promise<PhoneNotificationState | null> {
  if (!isWebPushSupported()) {
    return isIOSDevice() && !isInstalledStandaloneApp() ? 'needs_install' : 'unsupported'
  }
  if (Notification.permission === 'denied') {
    return 'blocked'
  }
  if (Notification.permission !== 'granted') {
    return 'off'
  }
  let sub: PushSubscription | null
  try {
    sub = await getCurrentPushSubscription()
  } catch {
    return null
  }
  if (!sub) {
    return 'off'
  }
  try {
    const client = getSupabaseClient()
    const res = (await client.rpc('rpc_get_my_push_subscription_status', {
      p_endpoint: sub.endpoint,
    })) as { data: unknown; error: unknown }
    if (res.error) return null
    const row = res.data as { enabled?: boolean } | null
    return row?.enabled === true ? 'on' : 'off'
  } catch {
    return null
  }
}

export async function getPhoneNotificationState(): Promise<PhoneNotificationState> {
  return (await fetchConfirmedPhoneNotificationState()) ?? 'off'
}

export async function enablePhoneNotifications(options?: {
  timeoutMs?: number
}): Promise<PhoneNotificationState> {
  if (!isWebPushSupported()) {
    return getPhoneNotificationState()
  }

  pushSubscriptionGeneration += 1
  pushEnableInFlight += 1
  try {
    // Must invoke Notification.requestPermission immediately inside tap gesture for iOS WebKit.
    const permission = await Notification.requestPermission()
    if (permission === 'denied') return 'blocked'
    if (permission !== 'granted') return 'off'

    const activeCleanup = pendingCleanupUnsubscribe
    if (activeCleanup) {
      const cleanupFinished = await withTimeout<boolean>(
        activeCleanup.then(
          () => true,
          () => true,
        ),
        options?.timeoutMs ?? SIGN_OUT_PUSH_TIMEOUT_MS,
        () => false,
      )
      if (!cleanupFinished) {
        throw new Error(
          'Previous phone notification cleanup is still finishing. Tap Enable phone notifications again.',
        )
      }
    }

    const publicKey = await fetchVapidPublicKey()
    if (!publicKey) return 'not_configured'

    await registerPushServiceWorker()
    const reg = await navigator.serviceWorker.ready
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      }))

    const json = sub.toJSON()
    const p256dh = json.keys?.p256dh
    const authSecret = json.keys?.auth
    if (!sub.endpoint || !p256dh || !authSecret) {
      throw new Error('This device did not return a usable Web Push subscription.')
    }

    const client = getSupabaseClient()
    const { error } = await client.rpc('rpc_save_my_push_subscription', {
      p_endpoint: sub.endpoint,
      p_p256dh: p256dh,
      p_auth: authSecret,
      p_device_label: getDeviceLabel(),
    })
    if (error) {
      throw new Error(error.message || 'Could not save phone notification settings.')
    }

    return 'on'
  } finally {
    pushEnableInFlight = Math.max(0, pushEnableInFlight - 1)
    pushSubscriptionGeneration += 1
  }
}

const PUSH_NAV_CACHE = 'onehub-push-nav'
const PUSH_NAV_KEY = '/__onehub_pending_nav'
const PUSH_NAV_TTL_MS = 60_000
const PUSH_READ_KEY = '/__onehub_pending_read'
const PUSH_READ_TTL_MS = 5 * 60_000
const PUSH_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PUSH_TAG_UUID_RE = /^onehub:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

export function extractPushNotificationId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (PUSH_UUID_RE.test(trimmed)) return trimmed
  const match = trimmed.match(PUSH_TAG_UUID_RE)
  return match ? match[1] : null
}

export function extractPushNotificationParam(search: string): string | null {
  if (!search) return null
  const raw = new URLSearchParams(search).get('push_notification')
  return extractPushNotificationId(raw)
}

export function stripPushNotificationParam(
  pathname: string,
  search: string,
  hash: string,
): string {
  const params = new URLSearchParams(search)
  params.delete('push_notification')
  const nextSearch = params.toString()
  return `${pathname}${nextSearch ? `?${nextSearch}` : ''}${hash}`
}

export async function consumePendingPushNavigation(): Promise<string | null> {
  if (typeof caches === 'undefined') return null
  try {
    const cache = await caches.open(PUSH_NAV_CACHE)
    const match = await cache.match(PUSH_NAV_KEY)
    if (!match) return null
    await cache.delete(PUSH_NAV_KEY)
    const parsed = (await match.json()) as { path?: unknown; ts?: unknown } | null
    const path = typeof parsed?.path === 'string' ? parsed.path.trim() : ''
    const ts = typeof parsed?.ts === 'number' ? parsed.ts : 0
    if (!path || !path.startsWith('/') || path.startsWith('//')) return null
    const ageMs = Date.now() - ts
    if (ageMs > PUSH_NAV_TTL_MS || ageMs < -5_000) return null
    return path
  } catch {
    return null
  }
}

export async function clearPendingPushNavigation(): Promise<void> {
  if (typeof caches === 'undefined') return
  try {
    const cache = await caches.open(PUSH_NAV_CACHE)
    await cache.delete(PUSH_NAV_KEY)
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function peekPendingPushReadIds(): Promise<string[]> {
  if (typeof caches === 'undefined') return []
  try {
    const cache = await caches.open(PUSH_NAV_CACHE)
    const match = await cache.match(PUSH_READ_KEY)
    if (!match) return []
    const parsed = (await match.json()) as { ids?: unknown; ts?: unknown } | null
    const ts = typeof parsed?.ts === 'number' ? parsed.ts : 0
    const ageMs = Date.now() - ts
    if (ageMs > PUSH_READ_TTL_MS || ageMs < -5_000 || !Array.isArray(parsed?.ids)) {
      await cache.delete(PUSH_READ_KEY)
      return []
    }
    const seen = new Set<string>()
    const result: string[] = []
    for (const rawId of parsed.ids) {
      const valid = extractPushNotificationId(rawId)
      if (!valid) continue
      const lower = valid.toLowerCase()
      if (seen.has(lower)) continue
      seen.add(lower)
      result.push(valid)
    }
    if (result.length === 0) {
      await cache.delete(PUSH_READ_KEY)
    }
    return result
  } catch {
    return []
  }
}

export async function acknowledgePendingPushReadId(notificationId: string): Promise<void> {
  if (typeof caches === 'undefined') return
  const normalized = extractPushNotificationId(notificationId)
  if (!normalized) return
  try {
    const cache = await caches.open(PUSH_NAV_CACHE)
    const match = await cache.match(PUSH_READ_KEY)
    if (!match) return
    const parsed = (await match.json()) as { ids?: unknown; ts?: unknown } | null
    const rawIds = Array.isArray(parsed?.ids) ? parsed.ids : []
    const targetLower = normalized.toLowerCase()
    const remaining: string[] = []
    for (const item of rawIds) {
      const valid = extractPushNotificationId(item)
      if (valid && valid.toLowerCase() !== targetLower) {
        remaining.push(valid)
      }
    }
    if (remaining.length === 0) {
      await cache.delete(PUSH_READ_KEY)
    } else {
      await cache.put(
        PUSH_READ_KEY,
        new Response(JSON.stringify({ ids: remaining, ts: Date.now() }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function clearAllPendingPushState(): Promise<void> {
  if (typeof caches === 'undefined') return
  try {
    const cache = await caches.open(PUSH_NAV_CACHE)
    await Promise.all([cache.delete(PUSH_NAV_KEY), cache.delete(PUSH_READ_KEY)])
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function disablePhoneNotifications(
  reason: 'turned_off' | 'signed_out',
  options?: { timeoutMs?: number },
): Promise<void> {
  pushSubscriptionGeneration += 1
  const timeoutMs = Math.max(0, options?.timeoutMs ?? PUSH_OPERATION_TIMEOUT_MS)
  const deadline = Date.now() + timeoutMs
  const remainingMs = () => Math.max(0, deadline - Date.now())

  if (reason === 'signed_out') {
    const cacheClearPromise = clearAllPendingPushState().catch(() => undefined)
    const sub = await withTimeout<PushSubscription | null | typeof SUBSCRIPTION_LOOKUP_FAILED>(
      getCurrentPushSubscription().catch(() => SUBSCRIPTION_LOOKUP_FAILED),
      remainingMs(),
      () => SUBSCRIPTION_LOOKUP_FAILED,
    )
    if (sub === SUBSCRIPTION_LOOKUP_FAILED) {
      throw new Error(
        'Could not verify phone notifications on this device. Check your connection and try signing out again.',
      )
    }
    if (!sub) {
      await withTimeout(cacheClearPromise, remainingMs(), () => undefined)
      return
    }

    const client = getSupabaseClient()
    const serverStopPromise = withTimeout<boolean>(
      Promise.resolve(
        client.rpc('rpc_stop_my_push_subscription', {
          p_endpoint: sub.endpoint,
          p_reason: 'signed_out',
        }),
      )
        .then((res) => !((res as { error?: unknown } | null)?.error))
        .catch(() => false),
      remainingMs(),
      () => false,
    )
    const localUnsubPromise = withTimeout<boolean>(
      Promise.resolve(sub.unsubscribe())
        .then(Boolean)
        .catch(() => false),
      remainingMs(),
      () => false,
    )

    const [serverStopped, localUnsubscribed] = await Promise.all([
      serverStopPromise,
      localUnsubPromise,
    ])
    await withTimeout(cacheClearPromise, remainingMs(), () => undefined)
    if (!serverStopped && !localUnsubscribed) {
      throw new Error(
        'Could not disconnect phone notifications on this device. Check your connection and try signing out again.',
      )
    }
    return
  }

  const sub = await withTimeout<PushSubscription | null | typeof SUBSCRIPTION_LOOKUP_FAILED>(
    getCurrentPushSubscription().catch(() => SUBSCRIPTION_LOOKUP_FAILED),
    remainingMs(),
    () => SUBSCRIPTION_LOOKUP_FAILED,
  )
  if (sub === SUBSCRIPTION_LOOKUP_FAILED) {
    throw new Error('Could not verify phone notifications on this device. Try turning them off again.')
  }
  if (!sub) return

  const client = getSupabaseClient()
  const res = await withTimeout<{ error: unknown }>(
    Promise.resolve(
      client.rpc('rpc_stop_my_push_subscription', {
        p_endpoint: sub.endpoint,
        p_reason: 'turned_off',
      }),
    )
      .then((rpcRes) => rpcRes as { error: unknown })
      .catch((err: unknown) => ({ error: err ?? new Error('Network error') })),
    remainingMs(),
    () => ({ error: new Error('Request timed out') }),
  )
  if (res.error) {
    throw new Error(
      'Could not turn off phone notifications on the server. Check your connection and try again.',
    )
  }

  const unsubscribed = await withTimeout<boolean>(
    Promise.resolve(sub.unsubscribe())
      .then(Boolean)
      .catch(() => false),
    remainingMs(),
    () => false,
  )
  if (!unsubscribed) {
    throw new Error(
      'Server alerts were stopped, but this device could not clear its local subscription. Tap Turn off again.',
    )
  }
}

export async function stopPhoneNotificationsBeforeSignOut(
  timeoutMs = SIGN_OUT_PUSH_TIMEOUT_MS,
): Promise<void> {
  await disablePhoneNotifications('signed_out', { timeoutMs })
}

export async function cleanupOrphanedPushSubscriptionIfUnowned(): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== 'granted' || pushEnableInFlight > 0) {
    return false
  }
  const startGen = pushSubscriptionGeneration
  const sub = await getCurrentPushSubscription().catch(() => null)
  if (!sub || pushEnableInFlight > 0 || pushSubscriptionGeneration !== startGen) {
    return false
  }
  try {
    const client = getSupabaseClient()
    const res = (await client.rpc('rpc_get_my_push_subscription_status', {
      p_endpoint: sub.endpoint,
    })) as { data: unknown; error: unknown }
    if (res.error || pushEnableInFlight > 0 || pushSubscriptionGeneration !== startGen) {
      return false
    }
    const row = res.data as { enabled?: boolean } | null
    if (row?.enabled === false) {
      const latestSub = await getCurrentPushSubscription().catch(() => null)
      if (
        !latestSub ||
        latestSub.endpoint !== sub.endpoint ||
        pushEnableInFlight > 0 ||
        pushSubscriptionGeneration !== startGen
      ) {
        return false
      }
      const unsubPromise = Promise.resolve(latestSub.unsubscribe())
        .then(Boolean)
        .catch(() => false)
      pendingCleanupUnsubscribe = unsubPromise
      try {
        return await unsubPromise
      } finally {
        if (pendingCleanupUnsubscribe === unsubPromise) {
          pendingCleanupUnsubscribe = null
        }
      }
    }
    return false
  } catch {
    return false
  }
}

export function usePhoneNotifications(identityKey: string | null | undefined) {
  const [state, setState] = useState<PhoneNotificationState>('checking')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!identityKey) {
      setState(
        !isWebPushSupported() && isIOSDevice() && !isInstalledStandaloneApp()
          ? 'needs_install'
          : isWebPushSupported()
            ? 'off'
            : 'unsupported',
      )
      return
    }
    const next = await fetchConfirmedPhoneNotificationState()
    setState((curr) => next ?? (curr === 'checking' ? 'off' : curr))
  }, [identityKey])

  useEffect(() => {
    let active = true
    void refresh().catch(() => {
      if (active) {
        setState((curr) => (curr === 'checking' ? 'off' : curr))
      }
    })
    return () => {
      active = false
    }
  }, [refresh])

  const enable = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const next = await enablePhoneNotifications()
      setState(next)
      if (next === 'not_configured') {
        setError('Phone push keys are not configured on this environment yet.')
      }
      return next
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not enable phone notifications.'
      setError(msg)
      return state
    } finally {
      setBusy(false)
    }
  }, [state])

  const disable = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      await disablePhoneNotifications('turned_off')
      setState('off')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not turn off phone notifications.')
    } finally {
      setBusy(false)
    }
  }, [])

  return { state, busy, error, enable, disable, refresh }
}
