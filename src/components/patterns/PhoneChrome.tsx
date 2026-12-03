import React from 'react'
import { ChevronLeft, LogOut } from 'lucide-react'
import { DevRoleSwitcher } from './DevRoleSwitcher'
import { cn } from '@/lib/utils'
import type { PhoneTab } from '@/config/phoneNavigation'

export interface PhoneTopbarProps {
  title: string
  isTabRoot: boolean
  onBack: () => void
  onSignOut?: () => void
  notificationSlot?: React.ReactNode
  actionSlot?: React.ReactNode
}

export function PhoneTopbar({
  title,
  isTabRoot,
  onBack,
  onSignOut,
  notificationSlot,
  actionSlot,
}: PhoneTopbarProps) {
  return (
    <header
      className="lg:hidden sticky top-0 z-topbar flex w-full items-center justify-between gap-2 border-b border-line bg-surface/95 px-4 backdrop-blur-md"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))',
        minHeight: 'calc(3.5rem + env(safe-area-inset-top, 0px))',
      }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {isTabRoot ? (
          <>
            <img src="/favicon.svg" alt="" className="h-7 w-7 shrink-0 rounded-lg" />
            <span className="truncate font-display text-sm font-bold text-ink">{title}</span>
          </>
        ) : (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-11 -ml-2 items-center gap-0.5 rounded-md px-2 text-sm font-semibold text-emerald-600 hover:bg-line/40 focus-visible:outline-2 focus-visible:outline-emerald dark:text-emerald"
          >
            <ChevronLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Back</span>
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-1">
        <DevRoleSwitcher />
        {actionSlot}
        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold text-rose hover:bg-rose-tint/40 focus-visible:outline-2 focus-visible:outline-emerald"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        )}
        {notificationSlot && (
          <div className="flex min-h-11 min-w-11 items-center justify-center">{notificationSlot}</div>
        )}
      </div>
    </header>
  )
}

export interface PhoneTabBarProps {
  tabs: readonly PhoneTab[]
  activeTabPath: string | null
  onNavigate: (path: string) => void
}

export function PhoneTabBar({ tabs, activeTabPath, onNavigate }: PhoneTabBarProps) {
  if (tabs.length === 0) return null

  return (
    <nav
      aria-label="Primary phone navigation"
      className="lg:hidden fixed inset-x-0 bottom-0 z-topbar flex items-stretch border-t border-line bg-surface/95 backdrop-blur-md print:hidden"
      style={{
        paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(0.25rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(0.25rem, env(safe-area-inset-right, 0px))',
      }}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon
        const isActive = activeTabPath === tab.path

        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => onNavigate(tab.path)}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'relative flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md px-1 pt-1.5 pb-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald',
              isActive
                ? 'font-semibold text-emerald-600 dark:text-emerald'
                : 'text-muted hover:text-ink',
            )}
          >
            {isActive && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-3 h-0.5 rounded-b bg-emerald"
              />
            )}
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="max-w-full truncate leading-tight">{tab.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
