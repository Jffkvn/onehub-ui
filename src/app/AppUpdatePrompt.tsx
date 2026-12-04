import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { useAuth } from '@/modules/auth/AuthProvider'

const updateCheckInterval = 60_000

export function AppUpdatePrompt({ currentVersion }: { currentVersion: string }) {
  const signedIn = useAuth().status === 'authenticated'
  const [updateReady, setUpdateReady] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let checking = false

    async function checkForUpdate() {
      if (checking || document.visibilityState !== 'visible') return
      checking = true
      try {
        const response = await fetch(import.meta.env.BASE_URL + 'app-version.json', {
          cache: 'no-store',
          credentials: 'omit',
          signal: controller.signal,
        })
        if (!response.ok) return
        const manifest: unknown = await response.json()
        if (controller.signal.aborted || !manifest || typeof manifest !== 'object' ||
          !('version' in manifest) || typeof manifest.version !== 'string' || !manifest.version.trim()) return

        setUpdateReady(manifest.version !== currentVersion)
      } catch {
        // A network error or a hosting fallback page provides no release information.
      } finally {
        checking = false
      }
    }

    const check = () => { void checkForUpdate() }
    const windowEvents = ['focus', 'pageshow', 'online'] as const
    check()
    const interval = window.setInterval(check, updateCheckInterval)
    document.addEventListener('visibilitychange', check)
    windowEvents.forEach((event) => window.addEventListener(event, check))
    return () => {
      controller.abort()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', check)
      windowEvents.forEach((event) => window.removeEventListener(event, check))
    }
  }, [currentVersion, signedIn])

  if (!updateReady) return null

  return (
    <div
      className={cn(
        'fixed inset-x-3 z-[55] mx-auto flex max-w-md items-center gap-3 rounded-xl border border-line bg-ink px-3 py-2.5 text-surface shadow-lg print:hidden lg:bottom-4',
        signedIn ? 'bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))]' : 'bottom-[calc(1rem+env(safe-area-inset-bottom,0px))]',
      )}
    >
      <RefreshCw aria-hidden="true" className="h-4 w-4 shrink-0" />
      <p role="status" className="min-w-0 flex-1 text-sm font-semibold">A new version of OneHub is ready.</p>
      <Button type="button" variant="secondary" className="min-h-11 shrink-0" onClick={() => window.location.reload()}>
        Refresh
      </Button>
    </div>
  )
}
