import { useCallback, useEffect, useRef } from 'react'
import { BrowserRouter, useLocation, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { ToastProvider } from '@/components/ui/Toast'
import { AuthProvider, useAuth } from '@/modules/auth/AuthProvider'
import { AppRouter } from '@/app/router'
import { AppUpdatePrompt } from '@/app/AppUpdatePrompt'
import { ForegroundSync } from '@/app/ForegroundSync'
import { notificationsApi } from '@/modules/notifications/api/notifications'
import {
  acknowledgePendingPushReadId,
  cleanupOrphanedPushSubscriptionIfUnowned,
  clearPendingPushNavigation,
  consumePendingPushNavigation,
  extractPushNotificationId,
  extractPushNotificationParam,
  peekPendingPushReadIds,
  stripPushNotificationParam,
} from '@/modules/notifications/pushNotifications'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: 1,
    },
  },
})

function PushNavigationListener() {
  const location = useLocation()
  const navigate = useNavigate()
  const auth = useAuth()
  const qc = useQueryClient()
  const inFlightReadPromisesRef = useRef<Map<string, Promise<boolean>>>(new Map())
  const lastCleanedUserIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (auth.status === 'unauthenticated') {
      lastCleanedUserIdRef.current = null
      return
    }
    if (
      auth.status === 'authenticated' &&
      auth.session?.userId &&
      lastCleanedUserIdRef.current !== auth.session.userId
    ) {
      lastCleanedUserIdRef.current = auth.session.userId
      void cleanupOrphanedPushSubscriptionIfUnowned()
    }
  }, [auth.session?.userId, auth.status])

  const flushPendingReads = useCallback(
    async (extraId?: unknown): Promise<Set<string>> => {
      const succeeded = new Set<string>()
      if (auth.status !== 'authenticated' || !auth.session?.userId) {
        return succeeded
      }
      const storedIds = await peekPendingPushReadIds()
      const extraValid = extractPushNotificationId(extraId)
      const candidates = new Set<string>(storedIds)
      if (extraValid) {
        candidates.add(extraValid)
      }
      if (candidates.size === 0) return succeeded

      let updatedAny = false
      for (const id of candidates) {
        const existingPromise = inFlightReadPromisesRef.current.get(id)
        if (existingPromise) {
          if (await existingPromise) {
            succeeded.add(id)
          }
          continue
        }
        const markPromise = (async () => {
          try {
            await notificationsApi.markAsRead(id)
            await acknowledgePendingPushReadId(id)
            updatedAny = true
            return true
          } catch {
            // Keep in pending cache for retry on next focus/reload unless expired
            return false
          }
        })()
        inFlightReadPromisesRef.current.set(id, markPromise)
        try {
          if (await markPromise) {
            succeeded.add(id)
          }
        } finally {
          if (inFlightReadPromisesRef.current.get(id) === markPromise) {
            inFlightReadPromisesRef.current.delete(id)
          }
        }
      }

      if (updatedAny) {
        await qc.invalidateQueries({ queryKey: ['notifications'] })
      }
      return succeeded
    },
    [auth.session?.userId, auth.status, qc],
  )

  const handlePushUrlParam = useCallback(async () => {
    if (auth.status !== 'authenticated' || !auth.session?.userId) {
      return
    }
    const id = extractPushNotificationParam(window.location.search)
    if (!id) return
    const startingPathname = window.location.pathname
    void clearPendingPushNavigation()
    const readIds = await flushPendingReads(id)
    if (
      readIds.has(id) &&
      window.location.pathname === startingPathname &&
      extractPushNotificationParam(window.location.search) === id
    ) {
      void navigate(
        stripPushNotificationParam(
          window.location.pathname,
          window.location.search,
          window.location.hash,
        ),
        { replace: true },
      )
    }
  }, [auth.session?.userId, auth.status, flushPendingReads, navigate])

  useEffect(() => {
    void flushPendingReads()
  }, [flushPendingReads])

  useEffect(() => {
    void handlePushUrlParam()
  }, [auth.session?.userId, auth.status, handlePushUrlParam, location.pathname, location.search])

  useEffect(() => {
    let followUpTimer: ReturnType<typeof setTimeout> | undefined

    const checkPending = () => {
      if (extractPushNotificationParam(window.location.search)) {
        void handlePushUrlParam()
        return
      }
      void consumePendingPushNavigation().then((path) => {
        if (path) {
          void navigate(path)
        }
      })
      void flushPendingReads()
    }

    const scheduleCheckWithFollowUp = () => {
      checkPending()
      if (followUpTimer !== undefined) {
        clearTimeout(followUpTimer)
      }
      followUpTimer = setTimeout(checkPending, 350)
    }

    checkPending()

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        scheduleCheckWithFollowUp()
      }
    }

    window.addEventListener('focus', scheduleCheckWithFollowUp)
    window.addEventListener('pageshow', scheduleCheckWithFollowUp)
    document.addEventListener('visibilitychange', onVisibility)

    const handlePushMessage = (rawData: unknown) => {
      const data = rawData as {
        type?: unknown
        path?: unknown
        notificationId?: unknown
      } | null
      if (data?.type !== 'ONEHUB_NAVIGATE' || typeof data.path !== 'string') return
      if (!data.path.startsWith('/') || data.path.startsWith('//')) return
      void clearPendingPushNavigation()
      void navigate(data.path)
      void flushPendingReads(data.notificationId)
    }

    const hasSw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
    const onMessage = (event: MessageEvent) => {
      handlePushMessage(event.data)
    }
    if (hasSw) {
      navigator.serviceWorker.addEventListener('message', onMessage)
    }

    let channel: BroadcastChannel | null = null
    if (typeof BroadcastChannel === 'function') {
      try {
        channel = new BroadcastChannel('onehub-push-nav')
        channel.addEventListener('message', onMessage)
      } catch {
        channel = null
      }
    }

    return () => {
      if (followUpTimer !== undefined) {
        clearTimeout(followUpTimer)
      }
      window.removeEventListener('focus', scheduleCheckWithFollowUp)
      window.removeEventListener('pageshow', scheduleCheckWithFollowUp)
      document.removeEventListener('visibilitychange', onVisibility)
      if (hasSw) {
        navigator.serviceWorker.removeEventListener('message', onMessage)
      }
      if (channel) {
        channel.removeEventListener('message', onMessage)
        channel.close()
      }
    }
  }, [flushPendingReads, handlePushUrlParam, navigate])
  return null
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <ForegroundSync />
            <PushNavigationListener />
            <AppRouter />
            {import.meta.env.PROD && <AppUpdatePrompt currentVersion={__ONEHUB_BUILD_VERSION__} />}
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  )
}
