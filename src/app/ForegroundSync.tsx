import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/modules/auth/AuthProvider'

const foregroundSyncKeys = [
  ['field-services'],
  ['work-dashboard'],
  ['field-stock'],
  ['warehouse'],
  ['employee-equipment'],
  ['notifications'],
] as const

export function ForegroundSync() {
  const queryClient = useQueryClient()
  const signedIn = useAuth().status === 'authenticated'

  useEffect(() => {
    if (!signedIn || typeof window === 'undefined' || typeof document === 'undefined') return

    const syncActiveQueues = () => {
      if (document.visibilityState === 'hidden') return
      for (const queryKey of foregroundSyncKeys) {
        void queryClient.invalidateQueries({ queryKey: [...queryKey] })
      }
    }

    document.addEventListener('visibilitychange', syncActiveQueues)
    window.addEventListener('focus', syncActiveQueues)
    window.addEventListener('pageshow', syncActiveQueues)
    window.addEventListener('online', syncActiveQueues)
    return () => {
      document.removeEventListener('visibilitychange', syncActiveQueues)
      window.removeEventListener('focus', syncActiveQueues)
      window.removeEventListener('pageshow', syncActiveQueues)
      window.removeEventListener('online', syncActiveQueues)
    }
  }, [queryClient, signedIn])

  return null
}
