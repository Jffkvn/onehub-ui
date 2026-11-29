import { Boxes, Building2, ClipboardCheck, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getSupabaseClient } from '@/lib/supabase/client'
import { getTodayIsoInZone } from '@/modules/attendance/lib/zonedTime'
import { readCashAdvances } from '@/modules/project-cash/projectCashApi'
import { stockRequestsApi } from '@/modules/warehouse/requests/requestApi'
import { dayLabel, readPages, workTimezone } from './workDashboardData'
import { QueuePanel, WorkDashboard, type WorkQueue } from './WorkDashboardLayout'
import { useWorkRead, type WorkAccess } from './useWorkRead'

type SubmittedUpdate = {
  id: string
  project_id: string
  update_date: string
  summary: string
  projects: { name: string } | null
}

type PmAssignment = {
  project_id: string
  role_on_project: 'pm' | 'coordinator'
  projects: {
    name: string
    status: 'planned' | 'active' | 'on_hold'
    expected_end_date: string | null
    health_status: 'on_track' | 'needs_attention' | 'at_risk'
  }
}

const cashStatusLabels: Record<string, string> = {
  pending_approval: 'Awaiting approval',
  approved: 'Ready to disburse',
  disbursed: 'Disbursed',
}

export function ProjectManagerWorkDashboard({ scope, canOpen, hasPermission }: WorkAccess) {
  const today = getTodayIsoInZone(workTimezone)
  const canEndorse = canOpen('projects') && hasPermission('daily_updates.endorse')

  const updates = useWorkRead(scope, ['pm-updates-to-endorse'], canEndorse, (signal, check) =>
    readPages<SubmittedUpdate>(async (offset) => {
      check()
      const response = await getSupabaseClient()
        .from('daily_updates')
        .select('id,project_id,update_date,summary,projects(name)', { count: 'exact' })
        .eq('status', 'submitted')
        .order('update_date', { ascending: false })
        .order('id')
        .range(offset, offset + 99)
        .abortSignal(signal)
      if (response.error || response.count === null) throw new Error('Site updates awaiting endorsement could not be loaded.')
      return { rows: response.data as unknown as SubmittedUpdate[], total: response.count }
    }, signal), 60_000)

  const projects = useWorkRead(scope, ['pm-assigned-projects'], canOpen('projects'), (signal, check) =>
    readPages<PmAssignment>(async (offset) => {
      check()
      const response = await getSupabaseClient()
        .from('project_assignments')
        .select('project_id,role_on_project,projects!inner(name,status,expected_end_date,health_status)', { count: 'exact' })
        .eq('user_id', scope.identityKey ?? '')
        .is('unassigned_at', null)
        .in('projects.status', ['planned', 'active', 'on_hold'])
        .order('project_id')
        .order('id')
        .range(offset, offset + 99)
        .abortSignal(signal)
      if (response.error || response.count === null) throw new Error('Assigned projects could not be loaded.')
      return { rows: response.data as unknown as PmAssignment[], total: response.count }
    }, signal))

  const stock = useWorkRead(scope, ['pm-open-stock'], canOpen('requests'), () => stockRequestsApi(scope).list())
  const cash = useWorkRead(scope, ['pm-open-cash'], canOpen('cash'), () => readCashAdvances(scope))

  const byProject = new Map((projects.data ?? []).map((entry) => [entry.project_id, entry]))
  const assigned = [...byProject.values()].sort((a, b) => {
    const aPast = Boolean(a.projects.expected_end_date && a.projects.expected_end_date < today)
    const bPast = Boolean(b.projects.expected_end_date && b.projects.expected_end_date < today)
    const aRisk = aPast || a.projects.health_status === 'at_risk'
    const bRisk = bPast || b.projects.health_status === 'at_risk'
    if (aRisk !== bRisk) return Number(bRisk) - Number(aRisk)
    return a.projects.name.localeCompare(b.projects.name)
  })

  const queues: WorkQueue[] = []
  if (canEndorse) queues.push({
    key: 'updates-to-endorse',
    title: 'Site updates to endorse',
    context: 'Submitted tracker logs awaiting PM sign-off',
    priority: 'warning',
    accent: { icon: ClipboardCheck, tone: 'amber' },
    load: updates,
    rows: (updates.data ?? []).map((row) => ({
      id: row.id,
      title: row.projects?.name ?? 'Construction project',
      detail: dayLabel(row.update_date) + ' · ' + row.summary,
      href: '/projects/' + row.project_id + '/updates?date=' + row.update_date,
      action: 'Endorse',
    })),
    empty: 'No submitted daily site updates are waiting for endorsement.',
  })
  if (canOpen('projects')) queues.push({
    key: 'assigned-projects',
    title: 'Assigned projects',
    context: 'Planned, active or on hold',
    accent: { icon: Building2, tone: 'blue' },
    load: projects,
    rows: assigned.map((entry) => {
      const target = entry.projects.expected_end_date
      const isPast = Boolean(target && target < today)
      const statusLabel = { active: 'Active', planned: 'Planned', on_hold: 'On hold' }[entry.projects.status]
      return {
        id: entry.project_id,
        title: entry.projects.name,
        detail: [
          statusLabel,
          target ? 'Target ' + dayLabel(target) + (isPast ? ' · past target' : '') : null,
        ].filter(Boolean).join(' · '),
        href: '/projects/' + entry.project_id + '/summary',
        action: 'View project',
      }
    }),
    empty: 'You have no current construction projects assigned.',
    href: '/ops/projects',
  })
  if (canOpen('requests')) queues.push({
    key: 'open-stock',
    title: 'Open stock requests',
    context: 'Waiting for approval or issue',
    accent: { icon: Boxes, tone: 'teal' },
    load: stock,
    rows: (stock.data ?? [])
      .filter((row) => row.status === 'pending_approval' || row.status === 'approved')
      .map((row) => ({
        id: row.id,
        title: row.project_name,
        detail: row.status === 'approved' ? 'Approved · waiting for issue' : 'Awaiting approval',
        href: '/inventory/requests/' + row.id,
        action: 'View',
      })),
    empty: 'No project stock requests are waiting for approval or issue.',
    href: '/inventory/requests',
  })
  if (canOpen('cash')) queues.push({
    key: 'open-cash',
    title: 'Active project cash',
    context: 'Pending approval, approved or disbursed',
    accent: { icon: Wallet, tone: 'violet' },
    load: cash,
    rows: (cash.data ?? [])
      .filter((row) => row.status === 'pending_approval' || row.status === 'approved' || row.status === 'disbursed')
      .map((row) => ({
        id: row.id,
        title: row.projects?.name ?? row.purpose,
        detail: [
          'UGX ' + Math.round(row.amount_requested).toLocaleString('en-UG'),
          cashStatusLabels[row.status],
        ].filter(Boolean).join(' · '),
        href: '/ops/cash/' + row.id,
        action: 'Open',
      })),
    empty: 'No open project cash advances.',
    href: '/ops/cash',
  })

  const detailQueues = queues.filter((queue) => queue.key === 'updates-to-endorse' || queue.key === 'assigned-projects')

  return (
    <WorkDashboard
      title="Projects today"
      queues={queues}
      action={
        <div className="flex flex-wrap items-center gap-3">
          {canOpen('projects') && (
            <Link className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300" to="/ops/projects/tracker">
              Daily tracker
            </Link>
          )}
          {hasPermission('projects.create') && (
            <Link className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700" to="/projects/new">
              New project
            </Link>
          )}
        </div>
      }
    >
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {detailQueues.map((queue) => (
          <QueuePanel key={queue.key} queue={queue} limit={4} />
        ))}
      </div>
    </WorkDashboard>
  )
}
