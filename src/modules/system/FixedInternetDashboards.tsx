import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, ArrowUpRight, Bike, CheckCircle2, ClipboardList, Clock, ClockAlert,
  FilePlus2, History, Inbox, Radio, Router, Send, UserRoundPlus, Wrench,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAttendanceTodayContext } from '@/modules/attendance/api/attendance'
import { formatTimeInZone } from '@/modules/attendance/lib/zonedTime'

import { EmptyState } from '@/components/patterns/EmptyState'
import { PageHeader } from '@/components/patterns/PageHeader'
import { Button } from '@/components/ui/Button'
import { StatusPill } from '@/components/ui/StatusPill'
import { cn } from '@/lib/utils'
import { extractErrorMessage, type IdentityScopeRef } from '@/lib/idempotency/pendingOperations'
import {
  useMyAssignedRequests,
  useServiceActivityWindow,
  useServiceMonitorSnapshot,
  useServiceMotorbikes,
  useServiceOverviewCounts,
  useServiceRequests,
  useServiceUrgentFlags,
  type ServiceActivitySummary,
} from '@/modules/field-services/api/services'
import {
  ServiceStatusPill,
  ServiceTimestamp,
  UrgentFlagBadge,
} from '@/modules/field-services/components/ServiceBadges'
import {
  classifyTechnicianAssignmentBucket,
  isServiceRequestOverdue,
  SERVICE_TYPE_LABELS,
  SERVICE_URGENT_REASON_LABELS,
  type ServiceRequestListRow,
  formatServiceLocation,
} from '@/modules/field-services/schemas/services'
import { readMyRouterFloat, readRouterFloatOverview } from '@/modules/warehouse/router-float/routerFloatApi'

import type { UserRole } from '@/config/modules'
import { WorkToolsSection } from './WorkToolsSection'
import { WorkIcon, type WorkAccent, workCardTones, workPanel as panel } from './WorkDashboardLayout'
const liveRefreshMs = 20_000

type DashboardCardTone = 'default' | 'warning' | 'danger' | 'success'

function ActionCard({
  label,
  value,
  hint,
  path,
  tone = 'default',
  accent,
  failed,
  onRetry,
}: {
  label: string
  value?: number | string
  hint?: string
  path: string
  tone?: DashboardCardTone
  accent: WorkAccent
  failed?: boolean
  onRetry?: () => void
}) {
  const formatted =
    value === undefined ? '—' : typeof value === 'number' ? value.toLocaleString('en-UG') : value
  const isZero = formatted === '0'

  return (
    <article className={cn(panel, tone !== 'default' && workCardTones[tone])}>
      <Link
        to={path}
        className="group flex items-start justify-between gap-2 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald"
      >
        <div className="flex min-w-0 items-start gap-3">
          <WorkIcon {...accent} />
          <div className="min-w-0">
            <h2 className="break-words text-base font-medium text-ink">{label}</h2>
            <p className={cn('mt-1 font-display text-3xl font-semibold tabular-nums', isZero ? 'text-muted' : 'text-ink')}>{formatted}</p>
            {hint && <p className="mt-1 text-sm text-soft">{hint}</p>}
          </div>
        </div>
        <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted group-hover:text-emerald" />
      </Link>
      {failed && onRetry && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-soft">
          <span>Count unavailable</span>
          <Button size="sm" variant="ghost" onClick={onRetry}>
            Retry
          </Button>
        </div>
      )}
    </article>
  )
}

function YesterdayHandoff({ summary }: { summary: ServiceActivitySummary }) {
  const day = summary.yesterday
  return (
    <section aria-label="Yesterday’s handoff" className={panel}>
      <div className="flex items-start gap-3">
        <WorkIcon icon={History} tone="blue" />
        <div>
          <h2 className="font-display text-base font-semibold text-ink">Yesterday · {day.label}</h2>
          <p className="mt-1 text-sm text-soft">
            {day.submittedCount} sent to dispatch · {day.visitsCompletedCount} visits completed · {day.providerConfirmedCount} confirmed by provider
          </p>
        </div>
      </div>
    </section>
  )
}

export function ServiceDeskDashboard({
  live,
  canIntake,
  canReadService,
  canReadAlerts = false,
}: {
  live: boolean
  canIntake: boolean
  canReadService: boolean
  canReadAlerts?: boolean
}) {
  const overview = useServiceOverviewCounts(live && canReadService, liveRefreshMs)
  const attentionQueue = useServiceRequests(
    {
      statuses: ['coordinator_reviewed', 'work_completed', 'reported_to_provider', 'draft'],
      limit: 8,
      offset: 0,
    },
    live && canReadService,
    liveRefreshMs,
  )
  const deskUrgent = useServiceUrgentFlags({
    routingTarget: 'service_desk',
    status: 'unresolved',
    limit: 6,
    offset: 0,
    enabled: live && canReadService && canReadAlerts,
  })
  const activity = useServiceActivityWindow(live && canReadService)

  const isAwaitingCustomerConfirmation = (row: ServiceRequestListRow) =>
    (row.status === 'coordinator_reviewed' || row.status === 'work_completed') &&
    row.customer_confirmed_working === false

  const queues = overview.data?.queues
  const rows = attentionQueue.data?.rows ?? []
  const sortedRows = [...rows].sort(
    (a, b) => Number(isAwaitingCustomerConfirmation(b)) - Number(isAwaitingCustomerConfirmation(a)),
  )
  const urgentFlags = deskUrgent.data?.rows ?? []
  const queued = queues?.submitted_count
  const inField = queues ? queues.assigned_count + queues.in_progress_count : undefined
  const readyToReportCount =
    queues?.ready_to_report_count ??
    (queues ? queues.coordinator_reviewed_count + queues.work_completed_count : undefined)
  const awaitingCustomerCount =
    queues?.awaiting_customer_confirmation_count ??
    rows.filter(isAwaitingCustomerConfirmation).length

  return (
    <div className="space-y-5">
      <PageHeader title="Service desk" className="[&_h1]:sm:text-2xl" actions={canIntake &&
        <Link to="/services/intake/new" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">
          <FilePlus2 aria-hidden="true" className="h-4 w-4" /> New Ticket
        </Link>} />
      <section className={cn(panel, 'flex flex-wrap items-center justify-between gap-3', overview.isError
        ? workCardTones.warning : 'border-emerald/25 bg-emerald-tint')} aria-label="Live service queue">
        <div className="flex items-center gap-3 text-base font-medium text-ink">
          <WorkIcon icon={Radio} tone={overview.isError ? 'amber' : 'teal'} />
          {overview.isError ? 'Queue update unavailable' : 'Today’s queue'}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-soft">
          {awaitingCustomerCount > 0 && (
            <Link className="hover:underline" to="/services/intake?queue=awaiting_customer_confirmation">
              <strong className="text-ink">{awaitingCustomerCount}</strong> awaiting customer confirmation
            </Link>
          )}
          <Link className="hover:underline" to="/services/intake?queue=queued"><strong className="text-ink">{queued ?? '—'}</strong> awaiting assignment</Link>
          <Link className="hover:underline" to="/services/intake?queue=ongoing"><strong className="text-ink">{inField ?? '—'}</strong> with the field team</Link>
          {(queues?.draft_count ?? 0) > 0 && (
            <Link className="hover:underline" to="/services/intake?queue=draft">
              <strong className="text-ink">{queues?.draft_count}</strong>{' '}
              {queues?.draft_count === 1 ? 'draft' : 'drafts'} to submit
            </Link>
          )}
        </div>
      </section>
      <section aria-label="Service desk work overview" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <ActionCard
          label="Incoming today"
          accent={{ icon: Inbox, tone: "blue" }}
          value={queues?.incoming_today_count}
          path="/services/intake?queue=incoming_today"
          failed={overview.isError}
          onRetry={() => void overview.refetch()}
        />
        <ActionCard
          label="Ready to report"
          accent={{ icon: Send, tone: "teal" }}
          value={readyToReportCount}
          path="/services/intake?queue=ready_to_report"
          tone={(readyToReportCount ?? 0) > 0 ? 'success' : 'default'}
          failed={overview.isError}
          onRetry={() => void overview.refetch()}
        />
        <ActionCard
          label="Awaiting provider confirmation"
          accent={{ icon: Clock, tone: "blue" }}
          value={queues?.reported_to_provider_count}
          path="/services/intake?queue=reported_to_provider"
          failed={overview.isError}
          onRetry={() => void overview.refetch()}
        />
        <ActionCard
          label="Closed today"
          accent={{ icon: CheckCircle2, tone: "teal" }}
          value={queues?.closed_today_count}
          path="/services/intake?queue=closed_today"
          failed={overview.isError}
          onRetry={() => void overview.refetch()}
        />
      </section>

      <section aria-labelledby="desk-needs-attention" className={cn(panel, 'space-y-3')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="desk-needs-attention" className="flex items-center gap-3 font-display text-lg font-semibold text-ink">
              <WorkIcon icon={Inbox} tone="blue" /> Needs your attention
            </h2>
          </div>
          {awaitingCustomerCount > 0 && (
            <Link
              to="/services/intake?queue=awaiting_customer_confirmation"
              className="inline-flex items-center gap-1 text-sm font-medium text-blue hover:underline"
            >
              All awaiting confirmation ({awaitingCustomerCount})
              <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          )}
        </div>

        {attentionQueue.isPending ? (
          <p role="status" className="text-sm text-soft">
            Loading service desk queue…
          </p>
        ) : attentionQueue.isError ? (
          <div role="alert" className="flex items-center gap-2 text-sm text-soft">
            <span>{extractErrorMessage(attentionQueue.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void attentionQueue.refetch()}>
              Retry
            </Button>
          </div>
        ) : rows.length === 0 && urgentFlags.length === 0 ? (
          <EmptyState
            title="All caught up"
            description="No completed jobs, provider handoffs, drafts, or provider alerts need Service Desk action right now."
            icon={<CheckCircle2 className="h-5 w-5" />}
          />
        ) : (
          <ul className="divide-y divide-line">
            {urgentFlags.map((flag) => (
              <li
                key={`urgent-${flag.id}`}
                className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-ink">{flag.internal_code}</span>
                    <UrgentFlagBadge status={flag.status} />
                    <span className="text-xs font-medium text-rose">
                      {SERVICE_URGENT_REASON_LABELS[flag.reason_code]}
                    </span>
                  </div>
                  <p className="break-words text-base font-medium text-ink">
                    {formatServiceLocation(flag.site_name, flag.area_label)}
                  </p>
                  <p className="break-words text-sm text-soft">{flag.summary}</p>
                </div>
                <Link
                  to={`/services/requests/${flag.service_request_id}?urgent=${flag.id}&from=${encodeURIComponent('/dashboard')}`}
                  className="shrink-0 self-start sm:self-auto"
                >
                  <Button type="button" size="sm" variant="danger" className="min-h-10">
                    Review Alert
                  </Button>
                </Link>
              </li>
            ))}
            {sortedRows.map((row) => {
              const targetPath =
                row.status === 'draft'
                  ? `/services/intake?draft=${row.id}`
                  : `/services/requests/${row.id}?from=${encodeURIComponent('/dashboard')}`

              const needsCustomerConfirmation = isAwaitingCustomerConfirmation(row)

              const actionLabel =
                row.status === 'draft'
                  ? 'Resume Draft'
                  : row.status === 'reported_to_provider'
                    ? 'Record Confirmation'
                    : needsCustomerConfirmation
                      ? 'Confirm customer service'
                      : 'Report to Provider'

              return (
                <li key={row.id} className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-ink">{row.internal_code}</span>
                      <span className="text-xs text-soft">· {SERVICE_TYPE_LABELS[row.request_type]}</span>
                      {needsCustomerConfirmation ? (
                        <StatusPill tone="warning" size="sm">
                          Awaiting customer confirmation
                        </StatusPill>
                      ) : (
                        <ServiceStatusPill status={row.status} />
                      )}
                    </div>
                    <p className="break-words text-base font-medium text-ink">
                      {formatServiceLocation(row.site_name, row.area_label)} — {row.provider_name}{row.provider_reference && ` · Ref ${row.provider_reference}`}
                    </p>
                  </div>
                  <Link to={targetPath} className="shrink-0 self-start sm:self-auto">
                    <Button
                      type="button"
                      size="sm"
                      className="min-h-10"
                      variant={row.status === 'draft' ? 'outline' : 'primary'}
                    >
                      {actionLabel}
                    </Button>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {activity.data && !activity.isError && <YesterdayHandoff summary={activity.data} />}
    </div>
  )
}

function getCoordinatorNextStep(row: ServiceRequestListRow): {
  label: string
} {
  if (row.open_urgent_count > 0) return { label: 'Urgent' }
  if (row.status === 'submitted') return { label: 'Assign' }
  if (isServiceRequestOverdue(row)) return { label: 'Check SLA' }
  return { label: 'Follow-Up' }
}

export function ServiceCoordinatorDashboard({
  scope,
  live,
  canReadService,
  canMonitor,
  canRouterFloat,
}: {
  scope: IdentityScopeRef
  live: boolean
  canReadService: boolean
  canMonitor: boolean
  canRouterFloat: boolean
}) {
  const overview = useServiceOverviewCounts(live && canReadService, liveRefreshMs)
  const monitor = useServiceMonitorSnapshot(live && canMonitor)
  const urgentList = useServiceRequests({ urgentOnly: true, limit: 5, offset: 0 }, live && canReadService, liveRefreshMs)
  const overdueList = useServiceRequests({ overdueOnly: true, limit: 6, offset: 0 }, live && canReadService, liveRefreshMs)
  const queueList = useServiceRequests(
    { statuses: ['submitted', 'follow_up_required'], limit: 8, offset: 0 },
    live && canReadService,
    liveRefreshMs,
  )
  const routerFloat = useQuery({
    queryKey: ['warehouse', 'router-float', 'dashboard', scope.identityKey, scope.authEpoch],
    enabled: live && canRouterFloat && scope.isAuthReady && Boolean(scope.identityKey),
    queryFn: ({ signal }) => readRouterFloatOverview(scope, signal),
    retry: false,
  })

  const queues = overview.data?.queues

  const seen = new Set<string>()
  const priorityRows: ServiceRequestListRow[] = []
  for (const row of [
    ...(urgentList.data?.rows ?? []),
    ...(overdueList.data?.rows ?? []),
    ...(queueList.data?.rows ?? []),
  ]) {
    if (!seen.has(row.id)) {
      seen.add(row.id)
      priorityRows.push(row)
    }
    if (priorityRows.length >= 6) break
  }

  const floatItems = routerFloat.data?.active_float ?? []
  const floatPendingCount = floatItems.filter((item) => item.float_state === 'pending_handover').length
  const floatFaultyCount = floatItems.filter((item) => item.float_state === 'faulty_to_return').length
  const overdueCardValue = canMonitor ? monitor.data?.overdue_count : overdueList.data?.total_count

  return (
    <div className="space-y-5">
      <section aria-label="Dispatch and review overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <ActionCard
          label="Awaiting Assignment"
          accent={{ icon: UserRoundPlus, tone: "blue" }}
          value={queues?.submitted_count}
          path="/services/dispatch?status=submitted"
          tone={(queues?.submitted_count ?? 0) > 0 ? 'warning' : 'default'}
          failed={overview.isError}
          onRetry={() => void overview.refetch()}
        />
        <ActionCard
          label="Urgent Escalations"
          hint="Open field escalation flags"
          accent={{ icon: AlertTriangle, tone: (queues?.open_urgent_tickets ?? 0) > 0 ? "rose" : "blue" }}
          value={queues?.open_urgent_tickets}
          path="/services/dispatch?urgent=1"
          tone={(queues?.open_urgent_tickets ?? 0) > 0 ? 'danger' : 'default'}
          failed={overview.isError}
          onRetry={() => void overview.refetch()}
        />
        <ActionCard
          label="Overdue SLA"
          accent={{ icon: ClockAlert, tone: (overdueCardValue ?? 0) > 0 ? "rose" : "blue" }}
          value={overdueCardValue}
          path={canMonitor ? '/services/monitor?bucket=overdue' : '/services/dispatch?overdue=1'}
          tone={(overdueCardValue ?? 0) > 0 ? 'danger' : 'default'}
          failed={canMonitor ? monitor.isError : overdueList.isError}
          onRetry={() => void (canMonitor ? monitor.refetch() : overdueList.refetch())}
        />
        <ActionCard
          label="Follow-Up Needed"
          accent={{ icon: Wrench, tone: "amber" }}
          value={queues?.follow_up_required_count}
          path="/services/dispatch?status=follow_up_required"
          tone={(queues?.follow_up_required_count ?? 0) > 0 ? 'warning' : 'default'}
          failed={overview.isError}
          onRetry={() => void overview.refetch()}
        />
      </section>

      <section aria-labelledby="coord-needs-attention" className={cn(panel, 'space-y-3')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="coord-needs-attention" className="flex items-center gap-3 font-display text-lg font-semibold text-ink">
              <WorkIcon icon={ClipboardList} tone="blue" /> Needs attention now
            </h2>
          </div>
          <Link to="/services/dispatch">
            <Button type="button" size="sm" variant="outline">
              Open Dispatch Queue
            </Button>
          </Link>
        </div>

        {urgentList.isPending || overdueList.isPending || queueList.isPending ? (
          <p role="status" className="text-sm text-soft">
            Loading priority tickets…
          </p>
        ) : urgentList.isError || overdueList.isError || queueList.isError ? (
          <div role="alert" className="flex items-center gap-2 text-sm text-soft">
            <span>Could not load priority tickets.</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void urgentList.refetch()
                void overdueList.refetch()
                void queueList.refetch()
              }}
            >
              Retry
            </Button>
          </div>
        ) : priorityRows.length === 0 ? (
          <EmptyState
            title="Dispatch queue is clear"
            description="No urgent, overdue, unassigned, or follow-up tickets right now."
            icon={<CheckCircle2 className="h-5 w-5" />}
          />
        ) : (
          <ul className="divide-y divide-line">
            {priorityRows.map((row) => {
              const step = getCoordinatorNextStep(row)
              const overdue = isServiceRequestOverdue(row)
              return (
                <li key={row.id} className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-ink">{row.internal_code}</span>
                      <span className="text-xs text-soft">· {SERVICE_TYPE_LABELS[row.request_type]}</span>
                      {(row.priority === 'high' || row.priority === 'urgent') && (
                        <StatusPill tone={row.priority === 'urgent' ? 'danger' : 'warning'} size="sm" withDot={row.priority === 'urgent'}>
                          {row.priority === 'urgent' ? 'Urgent priority' : 'High priority'}
                        </StatusPill>
                      )}
                      <ServiceStatusPill status={row.status} />
                      <UrgentFlagBadge status={row.highest_urgent_status} count={row.open_urgent_count} />
                      {overdue && (
                        <StatusPill tone="danger" size="sm">
                          Overdue SLA
                        </StatusPill>
                      )}
                    </div>
                    <p className="break-words text-base font-medium text-ink">
                      {formatServiceLocation(row.site_name, row.area_label)} · {row.provider_name}
                    </p>
                    <p className="text-sm text-soft">
                      {row.lead_name ? `Lead: ${row.lead_name}` : 'Unassigned'}
                      {row.provider_deadline_at && (
                        <>
                          {' '}
                          · Target: <ServiceTimestamp value={row.provider_deadline_at} />
                        </>
                      )}
                    </p>
                  </div>
                  <Link to={`/services/requests/${row.id}?from=${encodeURIComponent('/dashboard')}`} className="shrink-0 self-start sm:self-auto">
                    <Button type="button" size="sm" variant="secondary" className="min-h-10">
                      {step.label}
                    </Button>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {canRouterFloat && (floatPendingCount > 0 || floatFaultyCount > 0 || routerFloat.isError) && (
        <section aria-label="CPE Router Float oversight" className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <WorkIcon icon={Router} tone={floatFaultyCount > 0 ? "rose" : "amber"} />
              <div>
                <h2 className="font-display text-base font-semibold text-ink">Router handover issues</h2>
                {routerFloat.data ? (
                  <p className="text-xs text-soft">
                    Pending pickup:{' '}
                    <strong className="text-ink">{floatPendingCount}</strong> · Faulty pending return:{' '}
                    <strong className={floatFaultyCount > 0 ? 'text-rose' : 'text-ink'}>{floatFaultyCount}</strong>
                  </p>
                ) : routerFloat.isError ? (
                  <p className="text-xs text-soft">Router float summary unavailable right now.</p>
                ) : (
                  <p className="text-xs text-soft">Loading router float summary…</p>
                )}
              </div>
            </div>
            <Link to="/inventory/router-float">
              <Button type="button" size="sm" variant="outline">
                Open Router Float
              </Button>
            </Link>
          </div>
        </section>
      )}

    </div>
  )
}

export function ServiceTechnicianDashboard({
  scope,
  live,
  canMyJobs,
  canAttend = false,
  canWorkVisits,
  permissionKeys = [],
  roleKeys = [],
}: {
  scope: IdentityScopeRef
  live: boolean
  canMyJobs: boolean
  canAttend?: boolean
  canWorkVisits: boolean
  permissionKeys?: readonly string[]
  roleKeys?: readonly UserRole[]
}) {
  const shift = useAttendanceTodayContext(live && canAttend)
  const activeJobs = useMyAssignedRequests(6, 0, {
    enabled: live && canMyJobs,
    assignmentScope: 'active',
  })
  const myFloat = useQuery({
    queryKey: ['warehouse', 'my-router-float', scope.identityKey, scope.authEpoch],
    enabled: live && canWorkVisits && scope.isAuthReady && Boolean(scope.identityKey),
    queryFn: ({ signal }) => readMyRouterFloat(scope, signal),
    retry: false,
  })

  const bikes = useServiceMotorbikes(live && canWorkVisits)
  const hasBikeToAccept = bikes.data?.some((bike) =>
    bike.pending_handover?.to_profile_id === scope.identityKey)
  const rawRows = activeJobs.data?.rows ?? []
  const actionableRows = rawRows.filter((row) => classifyTechnicianAssignmentBucket(row) === 'active')
  const nextJob = actionableRows.find((job) => job.open_visit_id) ?? actionableRows[0]
  const shiftReadyToStart = shift.data?.enabled && shift.data.enrolled && shift.data.is_workday
    && !shift.data.day?.clock_in_at && !shift.data.day?.clock_out_at
  const hasBucketedServerCounts = activeJobs.data?.awaiting_review_count !== undefined
  const activeCount = activeJobs.data
    ? (hasBucketedServerCounts ? activeJobs.data.active_count : actionableRows.length)
    : undefined
  const awaitingReviewCount = activeJobs.data?.awaiting_review_count
    ?? (activeJobs.data
      ? rawRows.filter((row) => classifyTechnicianAssignmentBucket(row) === 'awaiting_review').length
      : undefined)
  const historicalCount = activeJobs.data?.historical_count

  const floatData = myFloat.data
  const pendingCount = floatData?.pending_count ?? 0
  const faultyCount = floatData?.faulty_count ?? 0
  const effectivePermissions =
    permissionKeys.length > 0
      ? permissionKeys
      : [
          ...(canMyJobs ? ['service_visits.read_assigned'] : []),
          ...(canWorkVisits ? ['service_visits.work_assigned'] : []),
          ...(canAttend ? ['attendance.clock_self', 'attendance.read_self'] : []),
        ]
  const effectiveRoles: readonly UserRole[] = roleKeys.length > 0 ? roleKeys : ['service_technician']

  return (
    <div className="space-y-5">
      {canAttend && (
        <section aria-label="Today’s shift" className={cn(panel, 'flex flex-wrap items-center justify-between gap-3 border-emerald/25 bg-emerald-tint')}>
          <div className="flex min-w-0 items-center gap-3">
            <WorkIcon icon={Clock} tone="teal" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-ink">Today’s shift</h2>
              <p className="mt-0.5 text-sm text-soft">
                {shift.isError ? 'Attendance unavailable' : !shift.data ? 'Checking attendance…'
                  : !shift.data.enabled ? 'Live clock-ins are paused'
                    : !shift.data.enrolled ? 'Attendance is not set up'
                      : shift.data.day?.clock_out_at ? 'Clocked out at ' + formatTimeInZone(shift.data.day.clock_out_at, shift.data.timezone)
                        : shift.data.day?.clock_in_at ? 'Clocked in at ' + formatTimeInZone(shift.data.day.clock_in_at, shift.data.timezone)
                          : shift.data.is_workday ? 'Ready to clock in' : 'No shift scheduled today'}
              </p>
            </div>
          </div>
          <Link to="/my/attendance" className="inline-flex min-h-10 items-center rounded-lg border border-emerald/30 bg-surface px-3 py-2 text-sm font-medium hover:border-emerald">
            {shiftReadyToStart ? 'Start Day' : 'My Attendance'}
          </Link>
        </section>
      )}
      {canMyJobs && <section aria-labelledby="tech-active-jobs" className={cn(panel, 'space-y-3')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="tech-active-jobs" className="flex items-center gap-3 font-display text-lg font-semibold text-ink">
            <WorkIcon icon={Wrench} tone="blue" /> Next job
          </h2>
          <Link to="/services/my-jobs">
            <Button type="button" size="sm" variant="outline" className="min-h-10">
              All jobs
            </Button>
          </Link>
        </div>

        <div className="hidden flex-wrap items-center gap-2 lg:flex" aria-label="Job counts">
          <Link
            to="/services/my-jobs?section=active"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-canvas px-3 py-1 text-xs font-semibold text-ink hover:border-emerald"
          >
            <span>My Active Jobs</span>
            <span className="tabular-nums text-emerald-600 dark:text-emerald">{activeCount ?? '—'}</span>
          </Link>
          <Link
            to="/services/my-jobs?section=awaiting_review"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-canvas px-3 py-1 text-xs font-semibold text-ink hover:border-emerald"
          >
            <span>With Service Desk</span>
            <span className="tabular-nums text-violet">{awaitingReviewCount ?? '—'}</span>
          </Link>
          <Link
            to="/services/my-jobs?section=historical"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-canvas px-3 py-1 text-xs font-semibold text-ink hover:border-emerald"
          >
            <span>Past Jobs{historicalCount !== undefined ? ` (${historicalCount})` : ''}</span>
          </Link>
        </div>

        {activeJobs.isPending ? (
          <p role="status" className="text-sm text-soft">
            Loading assigned jobs…
          </p>
        ) : activeJobs.isError ? (
          <div role="alert" className="flex items-center gap-2 text-sm text-soft">
            <span>{extractErrorMessage(activeJobs.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void activeJobs.refetch()}>
              Retry
            </Button>
          </div>
        ) : actionableRows.length === 0 ? (
          <p className="text-sm text-soft">No jobs assigned yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {actionableRows.map((job) => (
              <li key={job.id} className={cn('flex-col gap-2.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4', job.id === nextJob?.id ? 'flex' : 'hidden lg:flex')}>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-ink">{job.internal_code}</span>
                    <span className="text-xs text-soft">
                      · {SERVICE_TYPE_LABELS[job.request_type]}
                      {job.my_role ? (job.my_role === 'lead' ? ' · Lead' : ' · Assistant') : ''}
                    </span>
                    {(job.priority === 'high' || job.priority === 'urgent') && (
                      <StatusPill tone={job.priority === 'urgent' ? 'danger' : 'warning'} size="sm" withDot={job.priority === 'urgent'}>
                        {job.priority === 'urgent' ? 'Urgent priority' : 'High priority'}
                      </StatusPill>
                    )}
                    {job.open_visit_id ? (
                      <StatusPill tone="success" size="sm">
                        Visit in progress
                      </StatusPill>
                    ) : (
                      <ServiceStatusPill status={job.status} />
                    )}
                  </div>
                  <p className="break-words text-base font-medium text-ink">
                    {formatServiceLocation(job.site_name, job.area_label)} · {job.provider_name}
                  </p>
                </div>
                <Link to={`/services/requests/${job.id}?from=${encodeURIComponent('/dashboard')}`} className="shrink-0 self-start sm:self-auto">
                  <Button type="button" size="sm" variant="primary" className="min-h-10">
                    {job.open_visit_id ? 'Continue Visit' : 'Open Job'}
                  </Button>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>}

      {(pendingCount > 0 || faultyCount > 0 || hasBikeToAccept) && (
        <section aria-labelledby="tech-attention" className="space-y-2">
          <h2 id="tech-attention" className="font-display text-base font-semibold text-ink">Needs attention</h2>
          {pendingCount > 0 && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber/50 bg-amber-tint/20 px-4 py-3 text-sm"
            >
              <div className="flex min-w-0 items-center gap-2.5 text-ink">
                <Router className="h-4 w-4 shrink-0 text-amber" aria-hidden="true" />
                <span>
                  {pendingCount === 1 ? '1 router to pick up' : pendingCount + ' routers to pick up'}
                </span>
              </div>
              <Link to="/services/my-float">
                <Button type="button" size="sm" variant="primary" className="min-h-10">
                  Confirm Pickup
                </Button>
              </Link>
            </div>
          )}

          {faultyCount > 0 && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose/40 bg-rose-tint/15 px-4 py-3 text-sm"
            >
              <div className="flex min-w-0 items-center gap-2.5 text-ink">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose" aria-hidden="true" />
                <span>
                  {faultyCount === 1 ? '1 faulty router to return' : faultyCount + ' faulty routers to return'}
                </span>
              </div>
              <Link to="/services/my-float">
                <Button type="button" size="sm" variant="outline" className="min-h-10">
                  View routers
                </Button>
              </Link>
            </div>
          )}

          {hasBikeToAccept && (
            <Link to="/inventory/motorbikes" className="flex min-h-11 items-center gap-2.5 rounded-xl border border-amber/50 bg-amber-tint/20 px-4 py-2 text-sm font-medium text-ink">
              <Bike className="h-4 w-4 shrink-0" aria-hidden="true" />
              Confirm bike handover
            </Link>
          )}
        </section>
      )}

      <div className="hidden lg:block">
        <WorkToolsSection
          permissionKeys={effectivePermissions}
          roleKeys={effectiveRoles}
          routerFloat={canWorkVisits ? floatData : undefined}
          floatFailed={canWorkVisits && myFloat.isError}
          onRetryFloat={() => void myFloat.refetch()}
        />
      </div>
    </div>
  )
}
