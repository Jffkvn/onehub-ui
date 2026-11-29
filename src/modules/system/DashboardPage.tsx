import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowUpRight, Bell, Boxes, Building2, Inbox, UserRoundPlus, Users, Wrench } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEffect, useState, type ComponentType } from 'react'

import { PageHeader } from '@/components/patterns/PageHeader'
import { Button } from '@/components/ui/Button'
import { StatusPill } from '@/components/ui/StatusPill'
import { primaryWorkRole, type UserRole } from '@/config/modules'
import { isItemPermitted, NAV_ITEMS, type NavItem } from '@/config/navigation'
import { cn } from '@/lib/utils'
import { useProtectedIdentityScope } from '@/lib/idempotency/pendingOperations'
import { getSupabaseClient } from '@/lib/supabase/client'
import { getTodayIsoInZone } from '@/modules/attendance/lib/zonedTime'
import { useAuth } from '@/modules/auth/AuthProvider'
import { getEffectiveServiceAccess, useMyAssignedRequests, useServiceMonitorSnapshot, useServiceOverviewCounts } from '@/modules/field-services/api/services'
import { isSafeNotificationPath, useMarkNotificationRead, useNotificationBellState, type NotificationItem } from '@/modules/notifications/api/notifications'
import { listProjects } from '@/modules/projects/projectApi'
import { readInventoryOverview } from '@/modules/warehouse/catalog/catalogApi'
import {
  ServiceCoordinatorDashboard,
  ServiceDeskDashboard,
  ServiceTechnicianDashboard,
} from './FixedInternetDashboards'
import { DirectorWorkDashboard } from './DirectorWorkDashboard'
import { CfoWorkDashboard } from './CfoWorkDashboard'
import { HrWorkDashboard } from './HrWorkDashboard'
import { ProjectManagerWorkDashboard } from './ProjectManagerWorkDashboard'
import { TowerWorkDashboard } from './TowerWorkDashboard'
import { WarehouseWorkDashboard } from './WarehouseWorkDashboard'
import type { WorkAccess } from './useWorkRead'
import { systemSessionGuard } from './systemSession'
import { workTimezone } from './workDashboardData'
import { WorkIcon, type WorkAccent, workCardTones, workPanel as panel } from './WorkDashboardLayout'

const shortcuts = [
  'service-my-jobs', 'my-router-float', 'service-intake', 'service-dispatch', 'service-monitor',
  'projects', 'cash', 'router-float', 'requests', 'employee-equipment', 'returns',
  'employees', 'reports', 'users', 'settings', 'audit',
  'my-attendance', 'my', 'my-leave', 'my-equipment',
]
const roleShortcuts: Partial<Record<UserRole, string[]>> = {
  cfo: ['payroll', 'advances', 'reimbursements', 'cash'],
  project_manager: ['projects', 'cash', 'requests'],
  super_admin: ['users', 'audit', 'settings'],
  employee: ['my-attendance', 'my-leave', 'my-payslips', 'my'],
}
const shortcutTones: Partial<Record<NavItem['section'], WorkAccent['tone']>> = {
  'Service Ops': 'blue',
  Operations: 'blue',
  Inventory: 'teal',
  Custody: 'teal',
  Finance: 'violet',
  System: 'blue',
  People: 'violet',
  'My Self-Service': 'teal',
}
const roleDashboards: Partial<Record<string, ComponentType<WorkAccess>>> = {
  managing_director: DirectorWorkDashboard,
  hr_admin: HrWorkDashboard,
  coordinator: TowerWorkDashboard,
  warehouse_manager: WarehouseWorkDashboard,
  cfo: CfoWorkDashboard,
  project_manager: ProjectManagerWorkDashboard,
}
const dashboardHour = new Intl.DateTimeFormat('en-UG', {
  timeZone: workTimezone,
  hour: 'numeric',
  hourCycle: 'h23',
})
const dashboardDate = new Intl.DateTimeFormat('en-UG', {
  timeZone: workTimezone,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

function DashboardWelcome({ name, now }: { name?: string; now: Date }) {
  const firstName = name?.trim().split(/\s+/, 1)[0]
  const hour = Number(dashboardHour.format(now))
  const period = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'

  return (
    <header className="relative isolate overflow-hidden rounded-xl bg-teal-900 bg-gradient-to-br from-[#07554c] to-[#0d7967] px-5 py-4 text-white sm:px-6 sm:py-5">
      <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-32 -z-10 size-64 rounded-full bg-white/5" />
      <p className="break-words font-display text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
        {'Good ' + period + (firstName ? ', ' + firstName : '')}
      </p>
      <time dateTime={getTodayIsoInZone(workTimezone, now)} className="mt-1.5 block text-base text-teal-50">
        {dashboardDate.format(now) + ' · Kampala'}
      </time>
    </header>
  )
}

type Metric = {
  label: string
  value?: number
  path: string
  accent: WorkAccent
  attention?: 'warning' | 'danger'
  failed: boolean
  retry: () => void
}

function MetricCard({ label, value, path, accent, attention, failed, retry }: Metric) {
  const isZero = value === 0
  return (
    <article className={cn(panel, attention && (value ?? 0) > 0 && workCardTones[attention])}>
      <Link to={path} className="group flex items-start justify-between gap-2 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald">
        <div className="flex min-w-0 items-start gap-3">
          <WorkIcon {...accent} />
          <div className="min-w-0">
            <h2 className="text-base font-medium text-ink">{label}</h2>
            <p className={cn('mt-1 font-display text-2xl font-semibold tabular-nums', isZero ? 'text-muted' : 'text-ink')}>
              {value === undefined ? '—' : value.toLocaleString('en-UG')}
            </p>
          </div>
        </div>
        <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted group-hover:text-emerald" />
      </Link>
      {failed && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-soft">
        <span>{value === undefined ? 'Count unavailable' : 'Showing the last loaded count'}</span>
        <Button size="sm" variant="ghost" onClick={retry}>Retry</Button>
      </div>}
    </article>
  )
}

function RecentNotifications() {
  const feed = useNotificationBellState({ filter: 'unread', limit: 5 })
  const mark = useMarkNotificationRead()
  const entries = feed.data?.rows
  function markRead(item: NotificationItem) {
    if (!item.is_read) void mark.mutateAsync(item.id).catch(() => undefined)
  }
  return (
    <section aria-labelledby="recent-notifications" className={panel}>
      <h2 id="recent-notifications" className="flex items-center gap-3 font-display text-lg font-semibold">
        <WorkIcon icon={Bell} tone="blue" /> Unread notifications
      </h2>
      {feed.isError && <div role="alert" className="mt-3 flex items-center gap-2 text-sm text-soft">
        <span>Could not load notifications.</span>
        <Button size="sm" variant="outline" onClick={() => void feed.refetch()}>Retry</Button>
      </div>}
      {feed.isPending && <p role="status" className="mt-2 text-sm text-soft">Loading notifications…</p>}
      {entries?.length === 0 && <p className="mt-2 text-sm text-soft">You’re up to date.</p>}
      {entries && entries.length > 0 && (
        <ul className="mt-2 divide-y divide-line">
          {entries.map((item) => (
            <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                {item.category === 'service_urgent' && <StatusPill tone="danger">Urgent</StatusPill>}
                {isSafeNotificationPath(item.action_path)
                  ? <Link to={item.action_path} className="block break-words font-medium text-ink underline-offset-4 hover:underline" onClick={() => markRead(item)}>{item.title}</Link>
                  : <p className="break-words font-medium text-ink">{item.title}</p>}
                <p className="mt-0.5 break-words text-soft">{item.message}</p>
              </div>
              <Button size="sm" variant="ghost" disabled={mark.isPending} onClick={() => markRead(item)} aria-label={'Mark as read: ' + item.title}>Mark read</Button>
            </li>
          ))}
        </ul>
      )}
      {mark.isError && <p role="alert" className="mt-2 text-sm text-soft">Could not mark the notification as read.</p>}
    </section>
  )
}

export default function DashboardPage() {
  const auth = useAuth()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const scope = useProtectedIdentityScope(auth)
  const { roleKeys, permissionKeys, hasPermission } = getEffectiveServiceAccess(auth)
  const permitted = NAV_ITEMS.filter((item) => isItemPermitted(item, permissionKeys, roleKeys))
  const canOpen = (key: string) => permitted.some((item) => item.key === key)
  const live = scope.isAuthReady && !(import.meta.env.DEV && auth.devPreviewRole)
  const primaryRole = primaryWorkRole(roleKeys)
  const preferredActions = primaryRole ? roleShortcuts[primaryRole] ?? [] : []
  const actions = [...new Set([...preferredActions, ...shortcuts])]
    .flatMap((key) => permitted.find((item) => item.key === key) ?? [])
  const canReadService = hasPermission('service_requests.read')
  const canMonitor = canOpen('service-monitor')
  const canDispatchOrReview =
    hasPermission('service_requests.dispatch') || hasPermission('service_requests.review')
  const canIntakeOrReport =
    hasPermission('service_requests.intake') || hasPermission('service_requests.report_provider')

  const isServiceCoordinatorView =
    canDispatchOrReview &&
    ((!canOpen('projects') && !canOpen('employees')) ||
      primaryRole === 'service_coordinator' ||
      primaryRole === 'service_dispatch_backup')
  const isServiceDeskView =
    !isServiceCoordinatorView && canIntakeOrReport && !canDispatchOrReview && canReadService
  const isServiceTechnicianView =
    !isServiceCoordinatorView &&
    !isServiceDeskView &&
    hasPermission('service_visits.read_assigned') &&
    !canReadService &&
    ((!canOpen('projects') && !canOpen('employees')) || primaryRole === 'service_technician')

  const isFixedInternetView =
    isServiceCoordinatorView || isServiceDeskView || isServiceTechnicianView

  const RoleDashboard = roleDashboards[primaryRole ?? '']
  const hasWorkDashboard = live && Boolean(RoleDashboard)
  const showFallback = !isFixedInternetView && !hasWorkDashboard

  const needsOverview = showFallback && !canMonitor && canReadService
  const canReadJobs = showFallback && !canMonitor && !needsOverview && canOpen('service-my-jobs')
  const monitor = useServiceMonitorSnapshot(live && showFallback && canMonitor)
  const overview = useServiceOverviewCounts(live && needsOverview)
  const jobs = useMyAssignedRequests(1, 0, { enabled: live && canReadJobs, assignmentScope: 'active' })
  const projects = useQuery({
    queryKey: ['dashboard', scope.identityKey, scope.authEpoch, 'active-projects'],
    enabled: live && showFallback && canOpen('projects'),
    queryFn: async ({ signal }) => (await listProjects(scope, signal, { page: 0, status: 'active', name: '' })).count,
    retry: false,
  })
  const inventory = useQuery({
    queryKey: ['dashboard', scope.identityKey, scope.authEpoch, 'inventory'],
    enabled: live && showFallback && canOpen('inventory') && canOpen('requests'),
    queryFn: ({ signal }) => readInventoryOverview(scope, signal),
    retry: false,
  })
  const employees = useQuery({
    queryKey: ['dashboard', scope.identityKey, scope.authEpoch, 'employee-records'],
    enabled: live && showFallback && canOpen('employees'),
    queryFn: async ({ signal }) => {
      const check = systemSessionGuard(scope)
      const { count, error } = await getSupabaseClient().from('employees').select('id', { count: 'exact', head: true })
        .is('archived_at', null).abortSignal(signal)
      check()
      if (error || count === null) throw new Error('Employee count is unavailable.')
      return count
    },
    retry: false,
  })
  const metrics: Metric[] = []
  if (live && canMonitor) {
    metrics.push(
      { label: 'Service jobs awaiting assignment', accent: { icon: UserRoundPlus, tone: 'blue' }, attention: 'warning', value: monitor.data?.unassigned_count, path: '/services/monitor', failed: monitor.isError, retry: () => void monitor.refetch() },
      { label: 'Open urgent flags', accent: { icon: AlertTriangle, tone: 'blue' }, attention: 'danger', value: monitor.data?.open_urgent_flags_count, path: '/services/monitor', failed: monitor.isError, retry: () => void monitor.refetch() },
    )
  }
  if (live && needsOverview) metrics.push({
    label: 'Tickets needing intake attention', accent: { icon: Inbox, tone: 'blue' }, attention: 'warning', value: overview.data?.queues.intake_attention_count, path: canOpen('service-intake') ? '/services/intake' : '/services/dispatch',
    failed: overview.isError, retry: () => void overview.refetch(),
  })
  if (live && canReadJobs) metrics.push({
    label: 'My active service jobs', accent: { icon: Wrench, tone: 'teal' }, value: jobs.data?.active_count, path: '/services/my-jobs', failed: jobs.isError, retry: () => void jobs.refetch(),
  })
  if (live && canOpen('projects')) metrics.push({
    label: 'Active projects', accent: { icon: Building2, tone: 'blue' }, value: projects.data, path: '/ops/projects', failed: projects.isError, retry: () => void projects.refetch(),
  })
  if (live && canOpen('inventory') && canOpen('requests')) metrics.push({
    label: 'Stock requests awaiting approval', accent: { icon: Boxes, tone: 'teal' }, attention: 'warning', value: inventory.data?.requestsPendingApproval, path: '/inventory/requests',
    failed: inventory.isError, retry: () => void inventory.refetch(),
  })
  if (live && canOpen('employees')) metrics.push({
    label: 'Employee records', accent: { icon: Users, tone: 'violet' }, value: employees.data, path: '/people/employees', failed: employees.isError, retry: () => void employees.refetch(),
  })

  return (
    <div className="space-y-5">
      <DashboardWelcome name={auth.access?.profile?.displayName} now={now} />
      {!hasWorkDashboard && !isServiceDeskView && (
        <PageHeader
          title={isServiceCoordinatorView ? 'Dispatch today' : isServiceTechnicianView ? 'My field jobs today' : 'Dashboard'}
          className="[&_h1]:sm:text-2xl"
        />
      )}
      {hasWorkDashboard && RoleDashboard ? (
        <RoleDashboard scope={scope} canOpen={canOpen} hasPermission={hasPermission} />
      ) : isServiceCoordinatorView ? (
        <ServiceCoordinatorDashboard
          scope={scope}
          live={live}
          canReadService={canReadService}
          canMonitor={canMonitor}
          canRouterFloat={hasPermission('router_float.read')}
        />
      ) : isServiceDeskView ? (
        <ServiceDeskDashboard
          live={live}
          canIntake={hasPermission('service_requests.intake')}
          canReadService={canReadService}
        />
      ) : isServiceTechnicianView ? (
        <ServiceTechnicianDashboard
          scope={scope}
          live={live}
          canMyJobs={canOpen('service-my-jobs')}
          canAttend={canOpen('my-attendance')}
          canWorkVisits={hasPermission('service_visits.work_assigned')}
        />
      ) : (
        <>
          {metrics.length > 0 && <section aria-label="Work overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}
          </section>}
          <section aria-labelledby="dashboard-actions" className="space-y-3">
            <h2 id="dashboard-actions" className="font-display text-lg font-semibold">Quick actions</h2>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {actions.map((item) => (
                <Link key={item.key} to={item.path} className="group flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-base font-medium hover:border-emerald hover:text-emerald-600">
                  <WorkIcon icon={item.icon} tone={shortcutTones[item.section] ?? "teal"} className="size-9" />
                  {item.label}
                  <ArrowUpRight aria-hidden="true" className="ml-auto h-4 w-4 shrink-0 text-muted group-hover:text-emerald" />
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
      {live && showFallback && <RecentNotifications />}
    </div>
  )
}
