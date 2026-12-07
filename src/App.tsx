import { useEffect } from 'react'
import { BrowserRouter, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ToastProvider } from '@/components/ui/Toast'
import { AuthProvider } from '@/modules/auth/AuthProvider'
import { AppRouter } from '@/app/router'
import { AppUpdatePrompt } from '@/app/AppUpdatePrompt'
import { ForegroundSync } from '@/app/ForegroundSync'
import {
  clearPendingPushNavigation,
  consumePendingPushNavigation,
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
  useEffect(() => {
    const checkPending = () => {
      void consumePendingPushNavigation().then((path) => {
        if (path) {
          void navigate(path)
        }
      })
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
      const data = event.data as { type?: unknown; path?: unknown } | null
      if (data?.type !== 'ONEHUB_NAVIGATE' || typeof data.path !== 'string') return
      if (!data.path.startsWith('/') || data.path.startsWith('//')) return
      void clearPendingPushNavigation()
      void navigate(data.path)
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
  }, [navigate])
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
