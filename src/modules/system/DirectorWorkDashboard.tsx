import { ArrowUpRight, Bike, Boxes, Building2, ClockAlert, Radio, TrafficCone } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getSupabaseClient } from '@/lib/supabase/client'
import { getTodayIsoInZone } from '@/modules/attendance/lib/zonedTime'
import {
  readServiceRequestPage,
  useServiceActivityWindow,
  useServiceMotorbikeRequests,
  useServiceMotorbikes,
  useServiceOverviewCounts,
} from '@/modules/field-services/api/services'
import type { ServiceRequestListRow } from '@/modules/field-services/schemas/services'
import { readCashAdvances, type CashAdvance } from '@/modules/project-cash/projectCashApi'
import { readInventoryOverview } from '@/modules/warehouse/catalog/catalogApi'
import { readRouterFloatOverview } from '@/modules/warehouse/router-float/routerFloatApi'
import { closureStats, dayLabel, fallsOnDay, previousWorkDate, previousWorkDateLabel, readPages, workTimezone } from './workDashboardData'
import { QueueState, WorkDashboard, WorkIcon, type WorkQueue, workPanel } from './WorkDashboardLayout'
import { useWorkRead, type WorkAccess } from './useWorkRead'

type LateProject = {
  id: string
  name: string
  expected_end_date: string | null
}

type ActiveSite = {
  id: string
  name: string
}

type SiteUpdate = {
  id: string
  project_id: string
  summary: string
  status: 'submitted' | 'revision_requested' | 'endorsed'
  projects: { name: string } | null
}

type TopWeeklySpend = {
  projectId: string
  name: string
  totalUgx: number
}

function ticketRow(row: ServiceRequestListRow) {
  return {
    id: row.id,
    title: row.site_name,
    detail: row.internal_code + ' · ' + row.area_label,
    href: '/services/requests/' + row.id + '?from=/dashboard',
  }
}

function daysAgoIso(day: string, offsetDays: number): string {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() - offsetDays)
  return date.toISOString().slice(0, 10)
}

function computeTopWeeklySpend(advances: readonly CashAdvance[], today: string): TopWeeklySpend | null {
  const cutoff = daysAgoIso(today, 6)
  const totals = new Map<string, TopWeeklySpend>()
  for (const row of advances) {
    if (row.status !== 'disbursed' && row.status !== 'completed') continue
    const stamped = row.disbursed_at ?? row.requested_at
    const stampDay = getTodayIsoInZone(workTimezone, new Date(stamped))
    if (stampDay < cutoff || stampDay > today) continue
    const amount = row.amount_disbursed ?? row.amount_requested
    if (!Number.isFinite(amount) || amount <= 0) continue
    const current = totals.get(row.project_id)
    if (current) {
      current.totalUgx += amount
    } else {
      totals.set(row.project_id, {
        projectId: row.project_id,
        name: row.projects?.name ?? 'Site Build project',
        totalUgx: amount,
      })
    }
  }
  let top: TopWeeklySpend | null = null
  for (const entry of totals.values()) {
    if (!top || entry.totalUgx > top.totalUgx) top = entry
  }
  return top
}

export function DirectorWorkDashboard({ scope, canOpen, hasPermission }: WorkAccess) {
  const today = getTodayIsoInZone(workTimezone)
  const yesterday = previousWorkDate(today)
  const canReadService = hasPermission('service_requests.read') && canOpen('service-dispatch')
  const canProjects = canOpen('projects')
  const canProjectDetails = canProjects && (hasPermission('projects.read_all') || hasPermission('projects.manage'))
  const canReadTracker = canProjects && hasPermission('daily_updates.read_all')
  const canInventory = canOpen('inventory')
  const canFloat = canOpen('router-float')
  const canMotorbikes = canOpen('service-motorbikes') || canInventory || canReadService
  const canReadCash = hasPermission('cash_advances.view_all')

  const activity = useServiceActivityWindow(canReadService)
  const overview = useServiceOverviewCounts(canReadService, 30_000)
  const motorbikesQuery = useServiceMotorbikes(canMotorbikes)
  const bikeRequestsQuery = useServiceMotorbikeRequests(canMotorbikes)
  const inventory = useWorkRead(scope, ['director-inventory-overview'], canInventory, (signal) =>
    readInventoryOverview(scope, signal),
  )
  const activeSitesQuery = useWorkRead(scope, ['director-active-projects', today], canProjectDetails, (signal, check) =>
    readPages<ActiveSite>(async (offset) => {
      check()
      const response = await getSupabaseClient().from('projects')
        .select('id,name', { count: 'exact' }).eq('status', 'active')
        .order('name').order('id').range(offset, offset + 99).abortSignal(signal)
      if (response.error || response.count === null) throw new Error('Active Site Build projects could not be loaded.')
      return { rows: response.data, total: response.count }
    }, signal),
  )
  const confirmed = useWorkRead(scope, ['director-closed', today], canReadService, (signal, check) => readPages(async (offset) => {
    check()
    const page = await readServiceRequestPage({ status: 'provider_confirmed', limit: 100, offset })
    return { rows: page.rows, total: page.total_count }
  }, signal), 60_000)
  const overdue = useWorkRead(scope, ['director-overdue'], canReadService, (signal, check) => readPages(async (offset) => {
    check()
    const page = await readServiceRequestPage({ overdueOnly: true, limit: 100, offset })
    return { rows: page.rows, total: page.total_count }
  }, signal), 30_000)
  const projects = useWorkRead(scope, ['director-late-projects', today], canProjectDetails, (signal, check) =>
    readPages<LateProject>(async (offset) => {
      check()
      const response = await getSupabaseClient().from('projects')
        .select('id,name,expected_end_date', { count: 'exact' }).in('status', ['planned', 'active', 'on_hold'])
        .lt('expected_end_date', today).order('expected_end_date').order('id')
        .range(offset, offset + 99).abortSignal(signal)
      if (response.error || response.count === null) throw new Error('Site Build projects past target could not be loaded.')
      return { rows: response.data, total: response.count }
    }, signal))
  const updates = useWorkRead(scope, ['director-site-updates', yesterday], canReadTracker, (signal, check) =>
    readPages(async (offset) => {
      check()
      const response = await getSupabaseClient().from('daily_updates')
        .select('id,project_id,summary,status,projects(name)', { count: 'exact' })
        .eq('update_date', yesterday).neq('status', 'draft').order('created_at', { ascending: false })
        .order('id').range(offset, offset + 99).abortSignal(signal)
      if (response.error || response.count === null) throw new Error('Daily Site Build updates could not be loaded.')
      return { rows: response.data as unknown as SiteUpdate[], total: response.count }
    }, signal))
  const routers = useWorkRead(scope, ['director-router-float'], canFloat, (signal) => readRouterFloatOverview(scope, signal))
  const cashAdvances = useWorkRead(scope, ['director-weekly-cash', today], canReadCash, () => readCashAdvances(scope))

  const serviceDay = activity.data?.yesterday.fromDate ?? yesterday
  const serviceDayLabel = activity.data?.yesterday.label ?? dayLabel(yesterday)
  const confirmations = (confirmed.data ?? []).filter((row) => fallsOnDay(row.provider_confirmed_at, serviceDay))
  const closed = (confirmed.data ?? []).filter((row) =>
    row.provider_confirmed_at && Date.parse(row.provider_confirmed_at) < Date.parse(today + 'T00:00:00+03:00'),
  )
  const stats = closureStats(closed)

  const activeSites = activeSitesQuery.data ?? []
  const yesterdayUpdates = updates.data ?? []
  const updatedProjectIds = new Set(yesterdayUpdates.map((row) => row.project_id))
  const missingUpdateSites = activeSites.filter((site) => !updatedProjectIds.has(site.id))
  const missingLoad = {
    isPending: activeSitesQuery.isPending || (canReadTracker && updates.isPending),
    isError: activeSitesQuery.isError || (canReadTracker && updates.isError),
    refetch: () => Promise.all([activeSitesQuery.refetch(), updates.refetch()]),
  }

  const bikes = motorbikesQuery.data ?? []
  const openBikeRequests = (bikeRequestsQuery.data ?? []).filter((req) => req.status === 'requested')
  const totalBikes = bikes.length
  const availableBikes = bikes.filter((b) => !b.holder_profile_id && b.condition !== 'out_of_service').length
  const assignedBikes = bikes.filter((b) => Boolean(b.holder_profile_id)).length
  const outOfServiceBikes = bikes.filter((b) => b.condition === 'out_of_service').length
  const bikeAttentionCount = outOfServiceBikes + openBikeRequests.length
  const fleetLoad = {
    isPending: Boolean(motorbikesQuery.isPending),
    isError: Boolean(motorbikesQuery.isError),
    refetch: () => motorbikesQuery.refetch?.() ?? Promise.resolve(),
  }

  const faultyRouters = (routers.data?.active_float ?? []).filter((row) => row.float_state === 'faulty_to_return')
  const routerPickups = (routers.data?.active_float ?? []).filter((row) => fallsOnDay(row.confirmed_at, yesterday))
  const inWarehouse = routers.data?.available_routers.length ?? 0
  const inFloat = routers.data?.active_float.length ?? 0
  const topWeeklySpend = cashAdvances.data ? computeTopWeeklySpend(cashAdvances.data, today) : null

  const yesterdayDoneCount = activity.data?.yesterday.visitsCompletedCount ?? 0

  const queues: WorkQueue[] = []
  if (canReadService) {
    queues.push({
      key: 'overdue-sla',
      eyebrow: 'Fixed Internet',
      title: 'Overdue tickets',
      context: activity.data
        ? `Past deadline · ${yesterdayDoneCount} done on ${serviceDayLabel}`
        : 'Open tickets past deadline',
      priority: 'danger',
      load: overdue,
      accent: { icon: ClockAlert, tone: 'rose' },
      rows: (overdue.data ?? []).map(ticketRow),
      empty: 'No open Fixed Internet tickets are past their deadline.',
      href: canOpen('service-monitor') ? '/services/monitor?bucket=overdue' : undefined,
    })
  }
  if (canProjectDetails && canReadTracker) {
    queues.push({
      key: 'site-build-missing',
      eyebrow: 'Site Build',
      title: 'Missing updates',
      context: `Of ${activeSites.length} active ${activeSites.length === 1 ? 'site' : 'sites'} for ${dayLabel(yesterday)}`,
      priority: 'warning',
      count: missingUpdateSites.length,
      load: missingLoad,
      accent: { icon: Building2, tone: 'amber' },
      rows: missingUpdateSites.map((site) => ({
        id: site.id,
        title: site.name,
        detail: `No update recorded for ${dayLabel(yesterday)}`,
        href: `/projects/${site.id}/updates?date=${yesterday}`,
        action: 'Open site',
      })),
      empty: `All active Site Build sites logged an update for ${dayLabel(yesterday)}.`,
      href: '/ops/projects',
    })
  }
  if (canProjectDetails) {
    queues.push({
      key: 'projects-past-target',
      eyebrow: 'Site Build',
      title: 'Past target',
      context: 'Open sites past expected end date',
      priority: 'warning',
      load: projects,
      accent: { icon: TrafficCone, tone: 'amber' },
      rows: (projects.data ?? []).map((row) => ({
        id: row.id,
        title: row.name,
        detail: row.expected_end_date
          ? dayLabel(row.expected_end_date) + ' target · ' + Math.round((Date.parse(today) - Date.parse(row.expected_end_date)) / 86_400_000) + ' days past target'
          : undefined,
        href: '/projects/' + row.id + '/summary',
      })),
      empty: 'No Site Build projects are past their expected end date.',
    })
  }
  if (canMotorbikes) {
    const fleetRows = [
      ...openBikeRequests.map((req) => ({
        id: 'req-' + req.id,
        title: `Request · ${req.technician_name}`,
        detail: req.note ?? 'Waiting for Warehouse assignment',
        href: '/inventory/motorbikes',
        action: 'Review',
      })),
      ...bikes.filter((b) => b.condition === 'out_of_service' || b.condition === 'needs_attention').map((b) => ({
        id: b.id,
        title: `${b.number_plate}${b.make_model ? ' · ' + b.make_model : ''}`,
        detail: b.condition_note ?? (b.condition === 'out_of_service' ? 'Out of service' : 'Needs attention'),
        href: '/inventory/motorbikes',
        action: 'Open',
      })),
    ]
    queues.push({
      key: 'fleet-motorbikes',
      eyebrow: 'Fleet',
      title: 'Motorbikes ready',
      displayValue: `${availableBikes} / ${totalBikes}`,
      count: bikeAttentionCount,
      priority: bikeAttentionCount > 0 ? 'warning' : undefined,
      context: `${assignedBikes} assigned · ${outOfServiceBikes} out of service${openBikeRequests.length > 0 ? ` · ${openBikeRequests.length} req` : ''}`,
      load: fleetLoad,
      accent: { icon: Bike, tone: 'teal' },
      rows: fleetRows,
      empty: totalBikes === 0 ? 'No motorbikes registered yet.' : 'All motorbikes are operational.',
      href: '/inventory/motorbikes',
    })
  }

  const focusQueues: WorkQueue[] = [
    ...(canReadService ? [{
      key: 'provider-confirmed',
      title: 'Fixed Internet · Provider confirmations',
      context: 'Yesterday · ' + serviceDayLabel,
      load: confirmed,
      rows: confirmations.map(ticketRow),
      empty: 'No tickets confirmed by provider on ' + serviceDayLabel + '.',
    }] : []),
    ...(canReadTracker ? [{
      key: 'site-build-updates',
      title: 'Site Build updates',
      context: previousWorkDateLabel(today, yesterday),
      load: updates,
      rows: yesterdayUpdates.map((row) => ({
        id: row.id,
        title: row.projects?.name ?? 'Site Build project',
        detail: `${({ endorsed: 'Endorsed', revision_requested: 'Revision requested', submitted: 'Submitted' }[row.status])} · ${row.summary}`,
        href: '/projects/' + row.project_id + '/updates?date=' + yesterday,
        action: 'View update',
      })),
      empty: 'No Site Build updates were recorded for ' + dayLabel(yesterday) + '.',
    }] : []),
    ...(canFloat ? [{
      key: 'router-handover',
      title: 'Router pickups confirmed',
      context: previousWorkDateLabel(today, yesterday) + ' · Units still in technician float',
      load: routers,
      rows: routerPickups.map((row) => ({
        id: row.custody_id,
        title: 'CPE Router (' + row.model_name + ')',
        detail: row.custodian_name + ' · ' + row.serial_number,
        href: '/inventory/router-float?serial=' + encodeURIComponent(row.serial_number),
      })),
      empty: 'No routers currently in float were picked up on ' + dayLabel(yesterday) + '.',
    }] : []),
  ]

  return (
    <WorkDashboard
      title="Operations overview"
      description={'Live status & previous workday (' + dayLabel(yesterday) + ') · Kampala'}
      queues={queues}
      overviewQueues={focusQueues}
      action={canOpen('service-monitor') && (
        <Link className="text-sm font-medium text-emerald-600 hover:underline" to="/services/monitor">
          Operations monitor
        </Link>
      )}
    >
      <h2 className="-mb-2 font-display text-lg font-semibold text-ink">Operational pulse</h2>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {canReadService && (
          <section className={workPanel} aria-label="Fixed Internet">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-3 font-display text-lg font-semibold text-ink">
                <WorkIcon icon={Radio} tone="blue" /> Fixed Internet
              </h2>
              <Link className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300" to="/services/dispatch">
                Dispatch queue
              </Link>
            </div>
            <div className="space-y-3">
              <QueueState load={activity}>
                {activity.data && (
                  <div className="rounded-lg bg-blue-tint p-3.5">
                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-soft">
                      Yesterday · {activity.data.yesterday.label}
                    </p>
                    <dl className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <dt className="text-sm text-soft">Received</dt>
                        <dd className="font-display text-2xl font-semibold tabular-nums text-ink">{activity.data.yesterday.submittedCount}</dd>
                      </div>
                      <div>
                        <dt className="text-sm text-soft">Visits completed</dt>
                        <dd className="font-display text-2xl font-semibold tabular-nums text-ink">{activity.data.yesterday.visitsCompletedCount}</dd>
                      </div>
                      <div>
                        <dt className="text-sm text-soft">Provider confirmed</dt>
                        <dd>
                          <Link
                            to="?focus=provider-confirmed"
                            className="inline-flex items-center gap-1 font-display text-2xl font-semibold tabular-nums text-teal-700 hover:underline dark:text-teal-300"
                          >
                            {activity.data.yesterday.providerConfirmedCount} <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}
              </QueueState>

              {overview.data && (
                <div className="rounded-lg border border-line bg-canvas/70 p-3.5">
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Pending now</p>
                  <dl className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <dt className="text-sm text-soft">Awaiting dispatch</dt>
                      <dd className="font-display text-2xl font-semibold tabular-nums text-ink">{overview.data.queues.submitted_count}</dd>
                    </div>
                    <div>
                      <dt className="text-sm text-soft">In the field</dt>
                      <dd className="font-display text-2xl font-semibold tabular-nums text-ink">
                        {overview.data.queues.assigned_count + overview.data.queues.in_progress_count}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm text-soft">Awaiting review</dt>
                      <dd className="font-display text-2xl font-semibold tabular-nums text-ink">{overview.data.queues.work_completed_count}</dd>
                    </div>
                  </dl>
                </div>
              )}

              {activity.data && (
                <p className="text-xs text-soft">
                  Last 7 days ({activity.data.last7Days.label}): <strong className="text-ink">{activity.data.last7Days.submittedCount}</strong> received ·{' '}
                  <strong className="text-ink">{activity.data.last7Days.visitsCompletedCount}</strong> visits ·{' '}
                  <strong className="text-ink">{activity.data.last7Days.providerConfirmedCount}</strong> confirmed
                </p>
              )}
            </div>
            <div className="mt-3 border-t border-line pt-3">
              <QueueState load={confirmed}>
                <p className="text-sm text-soft">
                  {stats.hours === null ? 'No confirmed tickets with receipt and confirmation times.' : <>
                    <strong className="text-ink">{stats.hours.toFixed(1)} hours</strong> average from request received to provider confirmation
                  </>}
                </p>
                {stats.withDeadline > 0 && (
                  <p className="mt-1 text-sm text-soft">
                    <strong className="text-ink">{stats.onTime} of {stats.withDeadline}</strong> confirmed by deadline
                  </p>
                )}
              </QueueState>
            </div>
          </section>
        )}

        <div className="space-y-4">
          {(canProjectDetails || canReadTracker) && (
            <section className={workPanel} aria-label="Site Build">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-3 font-display text-lg font-semibold text-ink">
                  <WorkIcon icon={Building2} tone="teal" /> Site Build
                </h2>
                <Link to="/ops/projects" className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300">
                  All sites
                </Link>
              </div>
              <QueueState load={missingLoad}>
                <dl className="grid grid-cols-2 gap-3 rounded-lg bg-canvas/70 p-3">
                  <div>
                    <dt className="text-xs text-soft">Updates on {dayLabel(yesterday)}</dt>
                    <dd className="font-display text-xl font-semibold tabular-nums text-ink">
                      {yesterdayUpdates.length} / {activeSites.length}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-soft">Missing updates</dt>
                    <dd>
                      <Link
                        to="?focus=site-build-missing"
                        className="font-display text-xl font-semibold tabular-nums text-ink hover:text-emerald"
                      >
                        {missingUpdateSites.length}
                      </Link>
                    </dd>
                  </div>
                </dl>

                {canReadTracker && (
                  <div className="mt-3 space-y-1.5">
                    {yesterdayUpdates.length > 0 ? (
                      <>
                        {yesterdayUpdates.slice(0, 2).map((row) => (
                          <p key={row.id} className="line-clamp-1 break-words text-sm text-soft">
                            <Link to={`/projects/${row.project_id}/updates?date=${yesterday}`} className="font-medium text-ink hover:underline">
                              {row.projects?.name ?? 'Site Build'}
                            </Link>
                            {' · ' + row.summary}
                          </p>
                        ))}
                        <Link to="?focus=site-build-updates" className="inline-block text-xs font-medium text-emerald-600 hover:underline">
                          View yesterday’s {yesterdayUpdates.length} {yesterdayUpdates.length === 1 ? 'update' : 'updates'}
                        </Link>
                      </>
                    ) : (
                      <p className="text-sm text-soft">No Site Build updates recorded for {dayLabel(yesterday)}.</p>
                    )}

                    {missingUpdateSites.length > 0 && (
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        Missing: {missingUpdateSites.slice(0, 3).map((s) => s.name).join(', ')}
                        {missingUpdateSites.length > 3 ? ` +${missingUpdateSites.length - 3} more` : ''}
                      </p>
                    )}
                  </div>
                )}
              </QueueState>

              {canReadCash && !cashAdvances.isPending && !cashAdvances.isError && (
                <div className="mt-3 border-t border-line pt-2.5 text-xs text-soft">
                  {topWeeklySpend ? (
                    <Link to="/ops/cash" className="hover:underline">
                      Top spend (7d): <strong className="text-ink">{topWeeklySpend.name}</strong> · UGX{' '}
                      {topWeeklySpend.totalUgx.toLocaleString('en-UG')}
                    </Link>
                  ) : (
                    <span>No Site Build cash disbursed in the last 7 days.</span>
                  )}
                </div>
              )}
            </section>
          )}

          {(canInventory || canFloat || canMotorbikes) && (
            <section className={workPanel} aria-label="Warehouse & Fleet">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-3 font-display text-lg font-semibold text-ink">
                  <WorkIcon icon={Boxes} tone="violet" /> Warehouse & Fleet
                </h2>
                {canInventory && (
                  <Link to="/inventory" className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300">
                    Inventory overview
                  </Link>
                )}
              </div>
              <dl className="grid gap-3 sm:grid-cols-3">
                {canMotorbikes && (
                  <div>
                    <dt className="text-xs text-soft">Motorbikes ready</dt>
                    <dd>
                      <Link to="/inventory/motorbikes" className="font-display text-xl font-semibold tabular-nums text-ink hover:text-emerald">
                        {motorbikesQuery.isPending ? '—' : `${availableBikes} / ${totalBikes}`}
                      </Link>
                    </dd>
                  </div>
                )}
                {canInventory && (
                  <div>
                    <dt className="text-xs text-soft">Equipment</dt>
                    <dd>
                      {inventory.data ? (
                        <Link to="/inventory/equipment" className="font-display text-xl font-semibold tabular-nums text-ink hover:text-emerald">
                          {inventory.data.availableEquipment} / {inventory.data.totalEquipment}
                        </Link>
                      ) : (
                        <span className="font-display text-xl font-semibold text-muted">—</span>
                      )}
                    </dd>
                  </div>
                )}
                {canFloat && (
                  <div>
                    <dt className="text-xs text-soft">CPE Routers</dt>
                    <dd>
                      {routers.data ? (
                        <Link to="/inventory/router-float" className="font-display text-lg font-semibold tabular-nums text-ink hover:text-emerald">
                          {inWarehouse} HQ · {inFloat} field
                        </Link>
                      ) : (
                        <span className="font-display text-xl font-semibold text-muted">—</span>
                      )}
                    </dd>
                  </div>
                )}
              </dl>

              {canFloat && (
                <div className="mt-3 border-t border-line pt-2.5 text-xs text-muted">
                  <QueueState load={routers}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link className="font-medium text-emerald-600 hover:underline" to="?focus=router-handover">
                        {routerPickups.length} {routerPickups.length === 1 ? 'router pickup' : 'router pickups'} on {dayLabel(yesterday)} in float
                      </Link>
                      {faultyRouters.length > 0 && (
                        <Link to="/inventory/router-float" className="font-medium text-amber-800 hover:underline dark:text-amber-300">
                          · {faultyRouters.length} faulty to return
                        </Link>
                      )}
                    </div>
                  </QueueState>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </WorkDashboard>
  )
}
