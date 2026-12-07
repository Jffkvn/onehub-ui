import { useCallback, useEffect, useRef } from 'react'
import { BrowserRouter, useNavigate } from 'react-router-dom'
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
  peekPendingPushReadIds,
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
  const navigate = useNavigate()
  const auth = useAuth()
  const qc = useQueryClient()
  const inFlightReadIdsRef = useRef<Set<string>>(new Set())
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
    async (extraId?: unknown) => {
      if (auth.status !== 'authenticated' || !auth.session?.userId) {
        return
      }
      const storedIds = await peekPendingPushReadIds()
      const extraValid = extractPushNotificationId(extraId)
      const candidates = new Set<string>(storedIds)
      if (extraValid) {
        candidates.add(extraValid)
      }
      if (candidates.size === 0) return

      let updatedAny = false
      for (const id of candidates) {
        if (inFlightReadIdsRef.current.has(id)) continue
        inFlightReadIdsRef.current.add(id)
        try {
          await notificationsApi.markAsRead(id)
          await acknowledgePendingPushReadId(id)
          updatedAny = true
        } catch {
          // Keep in pending cache for retry on next focus/reload unless expired
        } finally {
          inFlightReadIdsRef.current.delete(id)
        }
      }

      if (updatedAny) {
        await qc.invalidateQueries({ queryKey: ['notifications'] })
      }
    },
    [auth.session?.userId, auth.status, qc],
  )

  useEffect(() => {
    void flushPendingReads()
  }, [flushPendingReads])

  useEffect(() => {
    const checkPending = () => {
      void consumePendingPushNavigation().then((path) => {
        if (path) {
          void navigate(path)
        }
      })
      void flushPendingReads()
    }

    checkPending()

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkPending()
      }
    }

    window.addEventListener('focus', checkPending)
    window.addEventListener('pageshow', checkPending)
    document.addEventListener('visibilitychange', onVisibility)

    const hasSw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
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
    if (hasSw) {
      navigator.serviceWorker.addEventListener('message', onMessage)
    }

    return () => {
      window.removeEventListener('focus', checkPending)
      window.removeEventListener('pageshow', checkPending)
      document.removeEventListener('visibilitychange', onVisibility)
      if (hasSw) {
        navigator.serviceWorker.removeEventListener('message', onMessage)
      }
    }
  }, [flushPendingReads, navigate])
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
