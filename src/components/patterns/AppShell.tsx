import React, { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Sidebar, type NavGroup, type NavItem as SidebarNavItem } from './Sidebar'
import { Topbar } from './Topbar'
import { PhoneTabBar, PhoneTopbar } from './PhoneChrome'
import { getPermittedNav, isMonitorOnlyAccount } from '@/config/navigation'
import { getPhoneTabs, resolvePhoneChrome } from '@/config/phoneNavigation'
import { roleLabels } from '@/config/modules'
import { useProtectedIdentityScope } from '@/lib/idempotency/pendingOperations'
import { useCompanyProfile } from '@/modules/system/companyProfile'
import { useAuth } from '@/modules/auth/AuthProvider'
import { useOptionalToast } from '@/components/ui/Toast'
import { NotificationBell } from '@/modules/notifications/NotificationBell'
import { MOCK_ROLE_PERMISSIONS } from './DevRoleSwitcher'
import { cn } from '@/lib/utils'

export interface AppShellProps {
  groups?: NavGroup[]
  activePath?: string
  onNavigate?: (path: string, options?: { delta?: number }) => void
  orgName?: string
  orgSubtitle?: string
  userName?: string
  userRole?: string
  userAvatar?: string
  children: React.ReactNode
  unreadNotifications?: number
  topbarActionSlot?: React.ReactNode
  className?: string
}

function useOptionalPathname(): string | undefined {
  try {
    return useLocation().pathname
  } catch {
    return undefined
  }
}

export function AppShell({
  groups: suppliedGroups,
  activePath: suppliedActivePath,
  onNavigate,
  orgName: suppliedOrgName,
  orgSubtitle: suppliedOrgSubtitle,
  userName: suppliedUserName,
  userRole: suppliedUserRole,
  userAvatar: suppliedUserAvatar,
  children,
  unreadNotifications,
  topbarActionSlot,
  className,
}: AppShellProps) {
  const auth = useAuth()
  const access = auth.access
  const session = auth.session
  const devPreviewRole = auth.devPreviewRole
  const routerPathname = useOptionalPathname()

  // Use dev preview role permissions if selected in DEV mode, otherwise live session permissions
  const activePermissions =
    import.meta.env.DEV && devPreviewRole
      ? MOCK_ROLE_PERMISSIONS[devPreviewRole]
      : access?.permissionKeys ?? []

  const activeRoles =
    import.meta.env.DEV && devPreviewRole ? [devPreviewRole] : access?.roleKeys ?? []

  const monitorOnly = isMonitorOnlyAccount(activeRoles)
  const activeRoleName = suppliedUserRole || roleLabels[activeRoles[0] ?? 'employee']
  const scope = useProtectedIdentityScope(auth)
  const company = useCompanyProfile(scope, !suppliedOrgName && !monitorOnly)

  const userName =
    suppliedUserName || access?.profile?.displayName || session?.email?.split('@')[0] || 'User'
  const userAvatar = suppliedUserAvatar || access?.profile?.avatarPath
  const orgName = suppliedOrgName || company.data?.name || 'Egypro Uganda'
  const orgSubtitle = suppliedOrgSubtitle || 'UGX · Kampala Headquarters'

  // Filter navigation dynamically based on active permissions and roles if groups not explicitly passed
  const groupedSections = getPermittedNav(activePermissions, activeRoles)

  const sidebarGroups: NavGroup[] =
    suppliedGroups ||
    groupedSections.map((sec) => ({
      title: sec.section,
      hideHeader: sec.hideHeader,
      collapsible: sec.collapsible,
      defaultCollapsed: sec.defaultCollapsed,
      items: sec.items.map(
        (item): SidebarNavItem => ({
          id: item.key,
          label: item.label,
          path: item.path,
          icon: <item.icon className="h-4 w-4" />,
        }),
      ),
    }))

  const activePath = suppliedActivePath || routerPathname || window.location.pathname
  const actualPathname = routerPathname || activePath
  const phoneTabs = getPhoneTabs(activePermissions, activeRoles)
  const phoneChrome = resolvePhoneChrome(actualPathname, phoneTabs, { isMonitorOnly: monitorOnly })

  useEffect(() => {
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      return
    }
    try {
      window.scrollTo({ top: 0 })
    } catch {
      // Ignore scroll errors in constrained test environments.
    }
  }, [actualPathname])

  const handleNavigate = (path: string) => {
    if (onNavigate) {
      onNavigate(path)
    } else {
      window.location.href = path
    }
  }

  const handlePhoneBack = () => {
    const historyIdx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (historyIdx > 0 && onNavigate) {
      onNavigate(phoneChrome.fallbackBackPath, { delta: -1 })
      return
    }
    if (historyIdx > 0 && window.history.length > 1) {
      window.history.back()
      return
    }
    handleNavigate(phoneChrome.fallbackBackPath)
  }

  const notificationNode =
    unreadNotifications === undefined ? (
      <NotificationBell onNavigate={handleNavigate} />
    ) : undefined

  const toastCtx = useOptionalToast()
  const handleSignOut = async () => {
    try {
      await auth.signOut()
    } catch (err) {
      toastCtx?.toast(
        err instanceof Error && err.message ? err.message : 'Could not sign out right now. Please try again.',
        { tone: 'danger' },
      )
    }
  }

  return (
    <div
      className={cn(
        'flex min-h-[100dvh] w-full flex-col bg-canvas text-ink lg:h-screen lg:flex-row lg:overflow-hidden',
        className,
      )}
    >
      {/* Desktop Sidebar (lg and up) */}
      <div className="hidden lg:block h-full">
        <Sidebar
          groups={sidebarGroups}
          activePath={activePath}
          onNavigate={handleNavigate}
          orgName={orgName}
          orgSubtitle={orgSubtitle}
          userName={userName}
          userRole={activeRoleName}
          userAvatar={userAvatar}
          onSignOut={() => void handleSignOut()}
        />
      </div>

      {/* Main Canvas Region */}
      <div className="flex min-w-0 flex-1 flex-col lg:overflow-hidden">
        <PhoneTopbar
          title={phoneChrome.headerTitle}
          isTabRoot={phoneChrome.isTabRoot}
          onBack={handlePhoneBack}
          onSignOut={monitorOnly ? () => void handleSignOut() : undefined}
          notificationSlot={notificationNode}
          actionSlot={topbarActionSlot}
        />

        <Topbar
          className="hidden lg:flex"
          userName={userName}
          userAvatar={userAvatar}
          onOpenProfile={() => handleNavigate('/profile')}
          onSignOut={() => void handleSignOut()}
          unreadNotifications={unreadNotifications}
          notificationSlot={notificationNode}
          actionSlot={topbarActionSlot}
        />

        {/* Scrollable Content Region */}
        <main
          className={cn(
            'flex-1 min-w-0 px-4 pt-4 sm:px-6 sm:pt-6 md:p-8 lg:overflow-y-auto',
            phoneTabs.length > 0
              ? 'pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:pb-8'
              : 'pb-8',
          )}
        >
          <div className="mx-auto max-w-7xl min-w-0 space-y-6">{children}</div>
        </main>

        <PhoneTabBar
          tabs={phoneTabs}
          activeTabPath={phoneChrome.activeTabPath}
          onNavigate={handleNavigate}
        />
      </div>
    </div>
  )
}
