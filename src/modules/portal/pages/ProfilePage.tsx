import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Router,
  SlidersHorizontal,
  Smartphone,
  Sun,
  UserRound,
} from 'lucide-react'
import { PageHeader } from '@/components/patterns/PageHeader'
import { Button } from '@/components/ui/Button'
import { Switch } from '@/components/ui/Toggles'
import { Avatar } from '@/components/ui/Wrappers'
import { useToast } from '@/components/ui/Toast'
import { MOCK_ROLE_PERMISSIONS } from '@/components/patterns/DevRoleSwitcher'
import { getPermittedNav } from '@/config/navigation'
import { getPhoneWorkTools } from '@/config/phoneNavigation'
import { primaryWorkRole, roleLabels } from '@/config/modules'
import { useThemePreference, type ThemePreference } from '@/lib/theme'
import { useAuth } from '@/modules/auth/AuthProvider'
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_META,
  useNotificationPreferences,
  useSetNotificationEmailPreference,
  type NotificationCategory,
} from '@/modules/notifications/api/notifications'
import { usePhoneNotifications } from '@/modules/notifications/pushNotifications'
import { cn } from '@/lib/utils'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const iosStandalone = Boolean((window.navigator as { standalone?: boolean }).standalone)
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches
  return iosStandalone || mediaStandalone
}

function extractErrMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return 'Could not update notification preference.'
}

export function ProfilePage() {
  const auth = useAuth()
  const { toast } = useToast()
  const { preference, systemTheme, setPreference } = useThemePreference()
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [standalone] = useState(() => isRunningStandalone())
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)

  const previewRole = import.meta.env.DEV ? auth.devPreviewRole : null
  const activeRoles = previewRole ? [previewRole] : auth.access?.roleKeys ?? []
  const activePermissions = previewRole
    ? MOCK_ROLE_PERMISSIONS[previewRole]
    : auth.access?.permissionKeys ?? []

  const hrLinks = getPermittedNav(activePermissions, activeRoles)
    .flatMap((group) => group.section === 'My Self-Service' ? group.items : [])
    .filter((item) => !['my-attendance', 'my-announcements'].includes(item.key)
      && (item.key !== 'my-equipment' || activeRoles.includes('service_technician')))

  const hrLinkKeys = new Set(hrLinks.map((item) => item.key))
  const moreWorkTools = getPhoneWorkTools(activePermissions, activeRoles)
    .filter((item) => !hrLinkKeys.has(item.key) && item.key !== 'my-profile' && item.key !== 'my-equipment')

  const primaryRole = primaryWorkRole(activeRoles) ?? activeRoles[0] ?? 'employee'
  const isTechnician = primaryRole === 'service_technician' || activeRoles.includes('service_technician')
  const showRouterFloat =
    isTechnician &&
    activePermissions.includes('service_visits.work_assigned') &&
    !moreWorkTools.some((item) => item.path === '/services/my-float')
  const roleLabel = roleLabels[primaryRole] ?? primaryRole
  const displayName =
    auth.access?.profile?.displayName || auth.session?.email?.split('@')[0] || 'OneHub User'
  const avatarPath = auth.access?.profile?.avatarPath
  const email = auth.session?.email ?? ''

  const canCompanySettings = activePermissions.includes('company.manage')
  const canWarehouseSettings = activePermissions.includes('inventory.manage_settings')

  const preferencesQuery = useNotificationPreferences()
  const setPreferenceMutation = useSetNotificationEmailPreference()
  const phonePush = usePhoneNotifications(auth.access?.profile?.id ?? auth.session?.userId ?? null)

  const prefMap = useMemo(() => {
    const map = new Map<NotificationCategory, boolean>()
    for (const row of preferencesQuery.data ?? []) {
      map.set(row.category, row.email_enabled)
    }
    return map
  }, [preferencesQuery.data])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onBeforeInstall = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall)
  }, [])

  const handleToggleAlert = async (category: NotificationCategory, enabled: boolean) => {
    if (category === 'service_urgent') return
    try {
      await setPreferenceMutation.mutateAsync({ category, enabled })
      toast(
        `${NOTIFICATION_CATEGORY_META[category].label} emails ${enabled ? 'enabled' : 'muted'}`,
        { tone: 'success' },
      )
    } catch (err) {
      toast(extractErrMessage(err), { tone: 'danger' })
    }
  }

  const handleInstallApp = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null)
    }
  }

  const handleSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await auth.signOut()
    } catch (err) {
      toast(extractErrMessage(err), { tone: 'danger' })
    } finally {
      setSigningOut(false)
    }
  }

  const themeOptions: Array<{
    value: ThemePreference
    label: string
    hint?: string
    icon: typeof Monitor
  }> = [
    { value: 'system', label: 'System', hint: systemTheme === 'dark' ? 'Dark' : 'Light', icon: Monitor },
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
  ]

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title={isTechnician ? 'More' : 'Profile'} />

      {/* Signed-in Identity */}
      <section aria-label="Account summary" className="rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5">
        <div className="flex items-center gap-3.5 min-w-0">
          <Avatar name={displayName} src={avatarPath} size="lg" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-lg font-bold text-ink">{displayName}</h2>
            <p className="truncate text-sm text-soft">{roleLabel}</p>
            {email && <p className="truncate text-xs text-muted">{email}</p>}
          </div>
        </div>

      </section>

      {(moreWorkTools.length > 0 || showRouterFloat) && (
        <section aria-labelledby="more-tools-heading" className="space-y-2.5">
          <h2
            id="more-tools-heading"
            className="font-display text-sm font-bold uppercase tracking-wider text-muted"
          >
            {isTechnician ? 'Field & work tools' : 'Work tools'}
          </h2>
          <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-xs">
            {moreWorkTools.map((item) => {
              const Icon = item.icon
              const label =
                isTechnician && item.key === 'service-motorbikes' ? 'Bike' : item.label
              return (
                <Link
                  key={item.key}
                  to={item.path}
                  className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ink hover:bg-canvas/60"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-tint text-emerald-600 dark:text-emerald">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="truncate">{label}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                </Link>
              )
            })}
            {showRouterFloat && (
              <Link
                to="/services/my-float"
                className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ink hover:bg-canvas/60"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-tint text-emerald-600 dark:text-emerald">
                    <Router className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="truncate">My routers &amp; returns</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              </Link>
            )}
          </div>
        </section>
      )}

      <details className="rounded-xl border border-line bg-surface px-4 shadow-xs sm:px-5">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <UserRound className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald" aria-hidden="true" />
          <span className="flex-1">My HR</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        </summary>
        <Link to="/my/profile" className="flex min-h-11 items-center justify-between gap-2 border-t border-line text-sm font-medium text-ink">
          Employee details &amp; HR record
          <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        </Link>
        {hrLinks.map((item) => (
          <Link key={item.key} to={item.path} className="flex min-h-11 items-center justify-between gap-2 border-t border-line text-sm font-medium text-ink">
            {item.label}
            <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          </Link>
        ))}
      </details>

      {/* Settings */}
      <section aria-labelledby="profile-settings-heading" className="space-y-3">
        <h2
          id="profile-settings-heading"
          className="font-display text-sm font-bold uppercase tracking-wider text-muted"
        >
          Settings
        </h2>

        <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-xs">
          {/* Appearance */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold text-ink">Appearance</p>
                <p className="text-xs text-muted">Choose Light, Dark, or match your phone.</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Theme preference">
              {themeOptions.map((option) => {
                const Icon = option.icon
                const active = preference === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPreference(option.value)}
                    className={cn(
                      'flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-emerald',
                      active
                        ? 'border-emerald bg-emerald-tint text-emerald-600 dark:text-emerald'
                        : 'border-line bg-canvas text-soft hover:text-ink',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{option.label}</span>
                    {option.hint && (
                      <span className="text-[10px] font-normal text-muted">({option.hint})</span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Phone notifications */}
          <div className="p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-tint text-emerald-600 dark:text-emerald">
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-semibold text-ink">Phone notifications</p>
                  <p className="text-xs text-muted">
                    {phonePush.state === 'on'
                      ? 'Enabled on this device'
                      : phonePush.state === 'needs_install'
                        ? 'Add OneHub to your Home Screen from Safari, then open the installed app to enable notifications.'
                        : phonePush.state === 'blocked'
                          ? 'Blocked on this phone. Allow notifications under iPhone Settings → Notifications → OneHub.'
                          : phonePush.state === 'not_configured'
                            ? 'Phone push alerts are not configured on this environment yet.'
                            : phonePush.state === 'unsupported'
                              ? 'This browser does not support Web Push notifications.'
                              : phonePush.state === 'checking'
                                ? 'Checking device notification status…'
                                : 'Get lock-screen alerts for requests, jobs, and urgent field updates.'}
                  </p>
                </div>
              </div>
              {phonePush.state === 'on' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  loading={phonePush.busy}
                  className="min-h-10 shrink-0"
                  onClick={() => void phonePush.disable()}
                >
                  Turn off
                </Button>
              ) : phonePush.state === 'off' || phonePush.state === 'not_configured' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  loading={phonePush.busy}
                  className="min-h-10 shrink-0"
                  onClick={() => {
                    void phonePush.enable().then((next) => {
                      if (next === 'on') {
                        toast('Phone notifications enabled on this device', { tone: 'success' })
                      }
                    })
                  }}
                >
                  Enable phone notifications
                </Button>
              ) : null}
            </div>
            {phonePush.error && (
              <p role="alert" className="text-xs text-rose">
                {phonePush.error}
              </p>
            )}
          </div>

          {/* Email notifications */}
          <div className="p-4">
            <button
              type="button"
              aria-expanded={alertsOpen}
              onClick={() => setAlertsOpen((prev) => !prev)}
              className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-tint text-blue">
                  <Bell className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-sm font-semibold text-ink">
                    Notification alerts
                  </span>
                  <span className="block text-xs text-muted">
                    Manage which updates email you
                  </span>
                </span>
              </span>
              {alertsOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              )}
            </button>

            {alertsOpen && (
              <div className="mt-3 space-y-3 border-t border-line pt-3">
                {preferencesQuery.isError ? (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-rose/40 bg-rose-tint/20 p-3 text-xs text-rose">
                    <span>Could not load saved preferences.</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void preferencesQuery.refetch()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {NOTIFICATION_CATEGORIES.map((category) => {
                      const meta = NOTIFICATION_CATEGORY_META[category]
                      const isLocked = meta.lockedOn === true
                      const enabled = isLocked ? true : (prefMap.get(category) ?? true)
                      return (
                        <li
                          key={category}
                          className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-ink">{meta.label}</span>
                              {isLocked && (
                                <span className="inline-flex items-center gap-1 rounded bg-rose-tint/60 px-1.5 py-0.5 text-[10px] font-semibold text-rose">
                                  <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                                  Required
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-muted">{meta.description}</p>
                          </div>
                          <Switch
                            checked={enabled}
                            disabled={isLocked || setPreferenceMutation.isPending}
                            aria-label={`${meta.label} email alerts`}
                            onCheckedChange={(next) => void handleToggleAlert(category, next)}
                          />
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Admin Settings shortcuts if permitted */}
          {canCompanySettings && (
            <Link
              to="/system/settings"
              className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 hover:bg-canvas/60"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-tint text-emerald-600 dark:text-emerald">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-sm font-semibold text-ink">
                    Company settings
                  </span>
                  <span className="block text-xs text-muted">Organisation and module setup</span>
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            </Link>
          )}

          {canWarehouseSettings && (
            <Link
              to="/inventory/settings"
              className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 hover:bg-canvas/60"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-tint text-amber">
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-sm font-semibold text-ink">
                    Warehouse approval settings
                  </span>
                  <span className="block text-xs text-muted">Stock approval rules</span>
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            </Link>
          )}
        </div>
      </section>

      {/* Home Screen Setup (shown only when opened in a browser tab) */}
      {!standalone && (
        <section
          aria-label="Add to Home Screen"
          className="rounded-xl border border-line bg-surface p-4 shadow-xs space-y-2.5"
        >
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-tint text-emerald-600 dark:text-emerald">
              <Smartphone className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-display text-sm font-semibold text-ink">Add OneHub to Home Screen</p>
              <p className="text-xs text-soft">
                Open OneHub like a phone app: tap Share in Safari, then choose Add to Home Screen.
              </p>
            </div>
          </div>
          {installPrompt && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={() => void handleInstallApp()}
            >
              Install OneHub App
            </Button>
          )}
        </section>
      )}

      {/* Sign Out */}
      <div className="space-y-2 pt-1">
        <Button
          type="button"
          variant="outline"
          loading={signingOut}
          onClick={() => void handleSignOut()}
          leftIcon={<LogOut className="h-4 w-4 text-rose" />}
          className="min-h-12 w-full border-rose/35 text-rose hover:bg-rose-tint/40"
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </Button>
        <p className="text-center text-xs text-muted">
          Signing out clears your session on this device.
        </p>
      </div>
    </div>
  )
}
