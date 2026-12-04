import { useState } from 'react'
import { ChevronDown, ChevronRight, ChevronUp, Router } from 'lucide-react'
import { Link } from 'react-router-dom'
import { type UserRole } from '@/config/modules'
import { type NavItem } from '@/config/navigation'
import { getPhoneWorkTools } from '@/config/phoneNavigation'
import { cn } from '@/lib/utils'
import { WorkIcon, workCardTones, workPanel as panel } from './WorkDashboardLayout'

export interface RouterFloatSummary {
  cap: number
  pending_count: number
  confirmed_count: number
  faulty_count: number
  active_total: number
}

const sectionTones: Partial<Record<NavItem['section'], 'teal' | 'blue' | 'violet' | 'amber' | 'rose'>> = {
  'Service Ops': 'blue',
  Operations: 'blue',
  Inventory: 'teal',
  Custody: 'teal',
  Finance: 'violet',
  System: 'blue',
  People: 'violet',
  'My Self-Service': 'teal',
}

const INITIAL_WORK_TOOLS_LIMIT = 8

export function WorkToolsSection({
  permissionKeys,
  roleKeys,
  routerFloat,
  onRetryFloat,
  floatFailed,
}: {
  permissionKeys: readonly string[]
  roleKeys: readonly UserRole[]
  routerFloat?: RouterFloatSummary
  onRetryFloat?: () => void
  floatFailed?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const tools = getPhoneWorkTools(permissionKeys, roleKeys)
  if (tools.length === 0) return null

  const hasFloatIssue = Boolean(routerFloat && (routerFloat.faulty_count > 0 || routerFloat.pending_count > 0))
  const floatTone = routerFloat && routerFloat.faulty_count > 0 ? 'danger' : routerFloat && routerFloat.pending_count > 0 ? 'warning' : undefined

  const isTechnician = roleKeys.includes('service_technician')
  const linkTools = tools.filter((item) => !(routerFloat && (
    item.path === '/services/my-float' || (isTechnician && item.path === '/my/assets')
  )))
  const hasOverflow = linkTools.length > INITIAL_WORK_TOOLS_LIMIT
  const visibleTools = hasOverflow && !expanded ? linkTools.slice(0, INITIAL_WORK_TOOLS_LIMIT) : linkTools
  const hiddenCount = linkTools.length - INITIAL_WORK_TOOLS_LIMIT

  return (
    <section aria-labelledby="home-work-tools" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="home-work-tools" className="font-display text-lg font-semibold text-ink">
          Work tools
        </h2>
      </div>

      {routerFloat !== undefined && (
        <div
          className={cn(
            panel,
            'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between',
            floatTone && workCardTones[floatTone],
          )}
        >
          <Link
            to={isTechnician ? '/my/assets' : '/services/my-float'}
            className="group flex min-w-0 flex-1 items-center justify-between gap-3 rounded focus-visible:outline-2 focus-visible:outline-emerald"
          >
            <div className="flex min-w-0 items-start gap-3">
              <WorkIcon
                icon={Router}
                tone={routerFloat.faulty_count > 0 ? 'rose' : hasFloatIssue ? 'amber' : 'teal'}
              />
              <div className="min-w-0">
                <p className="font-display text-base font-semibold text-ink">
                  {isTechnician ? 'My Equipment' : 'My Router Float'} · Ready to Install{' '}
                  <span className="tabular-nums">{routerFloat.confirmed_count}</span>
                </p>
                <p className="mt-0.5 text-sm text-soft tabular-nums">
                  <strong className="text-ink">
                    {routerFloat.active_total} / {routerFloat.cap}
                  </strong>{' '}
                  in bag · Pending pickup: {routerFloat.pending_count} · Faulty: {routerFloat.faulty_count}
                </p>
              </div>
            </div>
            <ChevronRight
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-muted group-hover:text-emerald"
            />
          </Link>
        </div>
      )}

      {floatFailed && onRetryFloat && (
        <div className={cn(panel, 'flex items-center justify-between gap-3 text-sm text-soft')}>
          <span>Router float summary unavailable.</span>
          <button
            type="button"
            onClick={onRetryFloat}
            className="text-sm font-semibold text-emerald-600 hover:underline dark:text-emerald"
          >
            Retry
          </button>
        </div>
      )}

      {visibleTools.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {visibleTools.map((item) => {
            const tone = sectionTones[item.section] ?? 'teal'
            return (
              <Link
                key={item.key}
                to={item.path}
                className="group flex min-h-12 items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-emerald"
              >
                <WorkIcon icon={item.icon} tone={tone} className="size-9" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <ChevronRight
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-muted group-hover:text-emerald"
                />
              </Link>
            )
          })}
        </div>
      )}

      {hasOverflow && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-soft hover:border-emerald hover:text-ink"
        >
          {expanded ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Show fewer work tools</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Show all work tools ({hiddenCount} more)</span>
            </>
          )}
        </button>
      )}
    </section>
  )
}
