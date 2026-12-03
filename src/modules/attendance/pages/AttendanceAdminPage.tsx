import { useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  FileEdit,
  MapPin,
  Plus,
  Shield,
  Users,
} from 'lucide-react'
import { PageHeader } from '@/components/patterns/PageHeader'
import { KpiCard } from '@/components/patterns/KpiCard'
import { DataTable, type ColumnDef } from '@/components/patterns/DataTable'
import { EmptyState } from '@/components/patterns/EmptyState'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { StatusPill } from '@/components/ui/StatusPill'
import { Tabs } from '@/components/ui/Wrappers'
import { useHasPermission } from '@/modules/auth/AuthProvider'
import {
  addDaysToIsoDate,
  formatLocalDateLabel,
  formatMinutesDuration,
  formatTimeInZone,
  getTodayIsoInZone,
} from '../lib/zonedTime'
import {
  useAttendanceArrangements,
  useAttendanceLinkedCorrection,
  useAttendanceRegister,
  useAttendanceReviewQueues,
  useAttendanceSetupOverview,
} from '../api/attendance'
import type {
  ArrangementRow,
  RegisterRow,
  ReviewCorrectionRow,
  ReviewExplanationRow,
} from '../schemas/attendance'
import {
  LocationCheckPill,
  PendingAttendanceOperationsBanner,
  PolicyProvenancePill,
  PunctualityPill,
  RecordStatePill,
  WorkModePill,
  WorkflowStatusPill,
  formatWeekdaysSummary,
} from '../components/AttendanceBadges'
import {
  DecideArrangementModal,
  FieldEvidenceModal,
  HrCorrectDayModal,
  HrCreateArrangementModal,
  WorkflowDecisionModal,
} from '../components/AttendanceWorkflowModals'
import { EarlyDepartureReview } from '../components/EarlyDepartureReview'
import { AttendanceSetupSection } from '../components/AttendanceSetupSection'

const REGISTER_PAGE_SIZE = 50

function EarlyDeparturePill({ row }: { row: RegisterRow }) {
  if (!row.early_departure_minutes) return null
  return row.early_departure_review?.status === 'without_permission'
    ? <StatusPill tone="warning" size="sm">Left without permission</StatusPill>
    : <StatusPill tone="warning" size="sm">Left early</StatusPill>
}

export function AttendanceAdminPage() {
  const [search] = useSearchParams()
  const { date, employeeId, dayId } = useParams()
  return (
    <AttendanceWorkspace
      key={JSON.stringify([date, employeeId, dayId, search.toString()])}
      search={search}
      linkedRecord={date && employeeId && dayId ? { date, employeeId, dayId } : undefined}
    />
  )
}

function AttendanceWorkspace({ search, linkedRecord }: {
  search: URLSearchParams
  linkedRecord?: { date: string; employeeId: string; dayId: string }
}) {
  const canManage = useHasPermission('attendance.manage')
  const canReadAll = useHasPermission('attendance.read_all')
  const canTeamReview = useHasPermission('attendance.team_review')
  const canApproveQueues = canManage || canTeamReview

  const todayIso = getTodayIsoInZone('Africa/Kampala')
  const from = z.string().date().safeParse(linkedRecord?.date ?? search.get('from'))
  const to = z.string().date().safeParse(linkedRecord?.date ?? search.get('to'))
  const rangeIsValid = from.success && to.success && from.data <= to.data && to.data <= todayIso
    && Date.parse(to.data) - Date.parse(from.data) <= 89 * 86_400_000
  const department = z.string().uuid().safeParse(search.get('department'))
  const [fromDate, setFromDate] = useState(() => rangeIsValid ? from.data : addDaysToIsoDate(todayIso, -6))
  const [toDate, setToDate] = useState(() => rangeIsValid ? to.data : todayIso)
  const [departmentId, setDepartmentId] = useState(() => department.success ? department.data : '')
  const [statusFilter, setStatusFilter] = useState(() => search.get('status') === 'missing_clock_out' ? 'missing_clock_out' : '')
  const employee = z.string().uuid().safeParse(linkedRecord?.employeeId ?? search.get('employee'))
  const linkedDay = z.string().uuid().safeParse(linkedRecord?.dayId)
  const [registerPage, setRegisterPage] = useState(0)
  const correctionParam = z.string().uuid().safeParse(search.get('correction'))
  const linkedCorrectionId = canApproveQueues && correctionParam.success ? correctionParam.data : null
  const [activeTab, setActiveTab] = useState(linkedCorrectionId ? 'approvals' : 'register')
  const [dismissedCorrection, setDismissedCorrection] = useState(false)
  const resultsRef = useRef<HTMLHeadingElement>(null)

  // Modal targets
  const detailsTriggerRef = useRef<HTMLButtonElement>(null)
  const [inspectedRegisterRow, setSelectedRegisterRow] = useState<RegisterRow | null>(null)
  const [dismissedLinkedDay, setDismissedLinkedDay] = useState(false)
  const [hrCorrectionTarget, setHrCorrectionTarget] = useState<RegisterRow | null>(null)
  const [fieldEvidencePunchId, setFieldEvidencePunchId] = useState<string | null>(null)
  const [hrCreateArrOpen, setHrCreateArrOpen] = useState(false)
  const [decisionTarget, setDecisionTarget] = useState<
    | { kind: 'correction'; row: ReviewCorrectionRow }
    | { kind: 'explanation'; row: ReviewExplanationRow }
    | null
  >(null)
  const [arrDecisionTarget, setArrDecisionTarget] = useState<ArrangementRow | null>(null)

  const setupQuery = useAttendanceSetupOverview(canManage || canReadAll || canTeamReview)
  const registerQuery = useAttendanceRegister({
    from: fromDate,
    to: toDate,
    departmentId: departmentId || null,
    status: statusFilter || null,
    employeeId: employee.success ? employee.data : null,
    limit: REGISTER_PAGE_SIZE,
    offset: registerPage * REGISTER_PAGE_SIZE,
  })
  const queuesQuery = useAttendanceReviewQueues('pending', canApproveQueues)
  const linkedCorrectionQuery = useAttendanceLinkedCorrection(dismissedCorrection ? null : linkedCorrectionId)
  const linkedCorrection = linkedCorrectionQuery.data
  const linkedDecisionTarget = useMemo(
    () => !dismissedCorrection && activeTab === 'approvals' && linkedCorrection
      ? { kind: 'correction' as const, row: linkedCorrection }
      : null,
    [activeTab, dismissedCorrection, linkedCorrection],
  )
  const currentDecisionTarget = decisionTarget ?? linkedDecisionTarget
  const arrangementsQuery = useAttendanceArrangements(
    {
      status: 'pending',
      reviewOnly: !canManage && canTeamReview,
    },
    canApproveQueues,
  )

  const register = registerQuery.data
  const linkedRegisterRow = !dismissedLinkedDay && linkedDay.success
    ? register?.rows.find((row) => row.attendance_day_id === linkedDay.data)
    : undefined
  const currentInspectedRow = inspectedRegisterRow && register?.rows.find((row) =>
    row.employee_id === inspectedRegisterRow.employee_id && row.local_date === inspectedRegisterRow.local_date)
  const selectedRegisterRow = currentInspectedRow ?? linkedRegisterRow ?? null
  const setup = setupQuery.data
  const queues = queuesQuery.data
  const pendingClockOutCorrection = queues?.corrections.find((correction) =>
    correction.attendance_day_id === selectedRegisterRow?.attendance_day_id && correction.claimed_out_at)
  const pendingArrangements = arrangementsQuery.data?.rows ?? []

  const pendingTotalCount =
    (queues?.corrections.length ?? 0) +
    (queues?.explanations.length ?? 0) +
    (canManage ? (queues?.field_reviews.length ?? 0) : 0) +
    pendingArrangements.filter((r) => r.can_decide).length

  const roleScopeTitle = canManage
    ? 'HR Attendance Administration Scope'
    : canTeamReview && !canReadAll
      ? 'Team Reviewer Scope (Assigned Reports)'
      : 'Company-Wide Read-Only Oversight'

  const roleScopeDescription = canManage
    ? 'Full register view, approval workflows, direct HR corrections, restricted GPS inspection, and setup configuration.'
    : canTeamReview && !canReadAll
      ? 'Showing employees assigned to you as attendance manager. You can decide team corrections and arrangements without access to raw GPS coordinates or company setup.'
      : 'Company-wide visibility across all departments without raw GPS coordinates, setup changes, or direct edit actions.'

  const registerColumns: ColumnDef<RegisterRow>[] = [
    {
      key: 'employee',
      header: 'Employee',
      accessor: (row) => (
        <div>
          <p className="font-semibold text-ink">{row.employee_name}</p>
          <p className="text-[11px] text-muted">
            <span className="font-mono">{row.employee_number}</span>
            {row.department_name ? ` · ${row.department_name}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date & Mode',
      accessor: (row) => (
        <div className="space-y-1">
          <p className="font-medium text-ink">{formatLocalDateLabel(row.local_date)}</p>
          <div className="flex items-center gap-1.5">
            <WorkModePill mode={row.work_mode} />
            <PunctualityPill punctuality={row.punctuality} />
          </div>
        </div>
      ),
    },
    {
      key: 'times',
      header: 'In / Out',
      accessor: (row) => (
        <div className="text-xs tabular-nums space-y-0.5">
          <p className="text-ink">In: {formatTimeInZone(row.clock_in_at, row.timezone)}</p>
          <p className="text-soft">Out: {formatTimeInZone(row.clock_out_at, row.timezone)}</p>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Location Check',
      accessor: (row) => (
        <div className="flex flex-col items-start gap-1">
          <LocationCheckPill
            locationCheck={row.clock_in_location_check}
            distanceM={row.clock_in_distance_m}
          />
          {row.clock_out_location_check && (
            <LocationCheckPill
              locationCheck={row.clock_out_location_check}
              distanceM={row.clock_out_distance_m}
            />
          )}
        </div>
      ),
    },
    {
      key: 'state',
      header: 'Status',
      accessor: (row) => (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1">
            <RecordStatePill state={row.effective_state} />
            <EarlyDeparturePill row={row} />
            <PolicyProvenancePill
              policyVerified={row.policy_verified}
              recordState={row.effective_state}
            />
          </div>
          {row.extra_minutes > 0 && (
            <p className="text-[11px] text-amber tabular-nums">
              +{formatMinutesDuration(row.extra_minutes)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Inspect',
      align: 'right',
      accessor: (row) => (
        <Button
          size="sm"
          variant="outline"
          leftIcon={<Eye className="h-3.5 w-3.5" />}
          onClick={(event) => openRegisterDetails(row, event.currentTarget)}
        >
          Details
        </Button>
      ),
    },
  ]

  function openRegisterDetails(row: RegisterRow, trigger: HTMLButtonElement) {
    detailsTriggerRef.current = trigger
    setSelectedRegisterRow(row)
  }

  function openRegisterFilter(status: string) {
    setStatusFilter(status)
    setRegisterPage(0)
    resultsRef.current?.focus({ preventScroll: true })
    resultsRef.current?.scrollIntoView?.({ block: 'start' })
  }

  const registerTabContent = (
    <div className="space-y-6">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          title="Register Entries"
          pressed={statusFilter === ''}
          onClick={() => openRegisterFilter('')}
          value={register?.summary.total_rows ?? 0}
          tone="blue"
          loading={registerQuery.isLoading}
          icon={<Users className="h-5 w-5" />}
        />
        <KpiCard
          title="Complete Days"
          pressed={statusFilter === 'complete'}
          onClick={() => openRegisterFilter('complete')}
          value={register?.summary.complete_count ?? 0}
          tone="emerald"
          loading={registerQuery.isLoading}
          icon={<CheckCircle2 className="h-5 w-5" />}
        />
        <KpiCard
          title="Currently Working"
          pressed={statusFilter === 'open'}
          onClick={() => openRegisterFilter('open')}
          value={register?.summary.open_count ?? 0}
          tone="cyan"
          loading={registerQuery.isLoading}
          icon={<Clock className="h-5 w-5" />}
        />
        <KpiCard
          title="Exceptions / Reviews"
          pressed={statusFilter === 'needs_review'}
          onClick={() => openRegisterFilter('needs_review')}
          value={register?.summary.exception_count ?? 0}
          tone="amber"
          loading={registerQuery.isLoading}
          icon={<AlertTriangle className="h-5 w-5" />}
        />
      </div>

      {/* Filters Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-lg border border-line bg-surface p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="mb-1 block text-xs font-semibold text-ink">From Date</label>
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => { setFromDate(e.target.value); setRegisterPage(0) }}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-ink">To Date</label>
          <Input
            type="date"
            value={toDate}
            onChange={(e) => { setToDate(e.target.value); setRegisterPage(0) }}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-ink">Department</label>
          <Select
            value={departmentId}
            onValueChange={(id) => { setDepartmentId(id); setRegisterPage(0) }}
            options={[
              { value: '', label: 'All Departments' },
              ...(setup?.departments ?? []).map((d) => ({ value: d.id, label: d.name })),
            ]}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-ink">Status Filter</label>
          <Select
            value={statusFilter}
            onValueChange={(status) => { setStatusFilter(status); setRegisterPage(0) }}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'needs_review', label: 'Needs Review' },
              { value: 'left_early', label: 'Left early' },
              { value: 'complete', label: 'Complete' },
              { value: 'open', label: 'Working' },
              { value: 'missing_clock_out', label: 'Missing End Day' },
              { value: 'expected', label: 'Scheduled' },
              { value: 'holiday', label: 'Holiday' },
              { value: 'unverified', label: 'Policy Unverified' },
            ]}
          />
        </div>
      </div>

      <h2 ref={resultsRef} tabIndex={-1} className="scroll-mt-20 font-display text-base font-bold text-ink">
        Register results
      </h2>

      {/* Register Table (Desktop) + Cards (Phone) */}
      <div className="hidden md:block">
        <DataTable
          columns={registerColumns}
          data={register?.rows ?? []}
          loading={registerQuery.isLoading}
          keyExtractor={(row) => `${row.employee_id}-${row.local_date}`}
          emptyTitle="No attendance records match your filters"
          emptyDescription="Adjust the date window or status filter above."
        />
      </div>

      <div className="space-y-3 md:hidden">
        {(register?.rows ?? []).length === 0 ? (
          <div className="rounded-lg border border-line bg-surface p-6">
            <EmptyState
              title="No attendance records match your filters"
              description="Try widening the date range above."
            />
          </div>
        ) : (
          (register?.rows ?? []).map((row) => (
            <div
              key={`${row.employee_id}-${row.local_date}`}
              className="rounded-lg border border-line bg-surface p-4 shadow-xs space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-display text-sm font-bold text-ink">{row.employee_name}</p>
                  <p className="text-xs text-muted">{formatLocalDateLabel(row.local_date)}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1">
                  <RecordStatePill state={row.effective_state} />
                  <EarlyDeparturePill row={row} />
                  <PolicyProvenancePill
                    policyVerified={row.policy_verified}
                    recordState={row.effective_state}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <WorkModePill mode={row.work_mode} />
                <PunctualityPill punctuality={row.punctuality} />
                <LocationCheckPill
                  locationCheck={row.clock_in_location_check}
                  distanceM={row.clock_in_distance_m}
                />
              </div>
              <div className="flex items-center justify-between border-t border-line pt-2 text-xs tabular-nums">
                <span>
                  In {formatTimeInZone(row.clock_in_at, row.timezone)} · Out{' '}
                  {formatTimeInZone(row.clock_out_at, row.timezone)}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={(event) => openRegisterDetails(row, event.currentTarget)}
                >
                  Details
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
      {(registerPage > 0 || (register?.total_count ?? 0) > REGISTER_PAGE_SIZE) && (
        <nav aria-label="Attendance register pages" className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-2 text-sm text-muted" role="status">
            Page {registerPage + 1}{register && ` · ${register.total_count} matches`}
          </span>
          <Button size="sm" variant="outline" disabled={registerPage === 0}
            onClick={() => setRegisterPage((page) => page - 1)}>Previous page</Button>
          <Button size="sm" variant="outline"
            disabled={registerQuery.isFetching || !register || register.total_count <= (registerPage + 1) * REGISTER_PAGE_SIZE}
            onClick={() => setRegisterPage((page) => page + 1)}>Next page</Button>
        </nav>
      )}
    </div>
  )

  const approvalsTabContent = (
    <div className="space-y-6">
      {linkedCorrectionId && !dismissedCorrection && (
        <div aria-live="polite">
          {linkedCorrectionQuery.isLoading && <p className="text-sm text-soft">Opening correction request…</p>}
          {linkedCorrectionQuery.isError && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
              <p>Couldn’t open the linked correction.</p>
              <Button variant="outline" size="sm" onClick={() => void linkedCorrectionQuery.refetch()}>Retry</Button>
            </div>
          )}
          {linkedCorrection === null && <p className="text-sm text-ink">This correction is unavailable in your review queue.</p>}
        </div>
      )}
      {/* Pending Corrections */}
      <section className="rounded-lg border border-line bg-surface p-5 shadow-xs space-y-4">
        <h3 className="font-display text-sm font-bold text-ink">
          Pending Correction Requests ({queues?.corrections.length ?? 0})
        </h3>
        {(queues?.corrections.length ?? 0) === 0 ? (
          <p className="text-xs text-muted">No pending correction requests in your scope.</p>
        ) : (
          <div className="space-y-3">
            {queues?.corrections.map((c) => (
              <div
                key={c.id}
                className="flex flex-col gap-3 rounded-md border border-line bg-canvas/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{c.employee_name}</span>
                    <span className="font-mono text-muted">{c.employee_number}</span>
                    <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink border border-line">
                      {c.local_date}
                    </span>
                    <WorkflowStatusPill status={c.request_kind} />
                  </div>
                  <p className="text-soft">{c.reason}</p>
                  <p className="text-[11px] text-muted tabular-nums">
                    Claimed:{' '}
                    {c.claimed_in_at ? `In ${formatTimeInZone(c.claimed_in_at, c.timezone)}` : ''}{' '}
                    {c.claimed_out_at ? `Out ${formatTimeInZone(c.claimed_out_at, c.timezone)}` : ''}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => setDecisionTarget({ kind: 'correction', row: c })}
                >
                  Review
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Pending Work Arrangements */}
      <section className="rounded-lg border border-line bg-surface p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-ink">
            Pending Field &amp; Remote Arrangements ({pendingArrangements.length})
          </h3>
          {canManage && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setHrCreateArrOpen(true)}
            >
              Assign Arrangement (HR)
            </Button>
          )}
        </div>
        {pendingArrangements.length === 0 ? (
          <p className="text-xs text-muted">No pending arrangement requests in your scope.</p>
        ) : (
          <div className="space-y-3">
            {pendingArrangements.map((ar) => (
              <div
                key={ar.id}
                className="flex flex-col gap-3 rounded-md border border-line bg-canvas/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{ar.employee_name}</span>
                    <WorkModePill mode={ar.mode} />
                    <span className="text-ink font-medium">
                      {ar.start_date}
                      {ar.end_date ? ` → ${ar.end_date}` : ' onwards'}
                    </span>
                    {ar.coverage_type === 'weekly' && (
                      <span className="text-muted">({formatWeekdaysSummary(ar.weekdays)})</span>
                    )}
                  </div>
                  {ar.duty_label && <p className="font-medium text-ink">{ar.duty_label}</p>}
                  <p className="text-soft">{ar.reason}</p>
                </div>
                {ar.can_decide ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setArrDecisionTarget(ar)}
                  >
                    Decide
                  </Button>
                ) : (
                  <span className="text-xs text-muted">Self-request locked</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Pending Extra-Time Explanations */}
      <section className="rounded-lg border border-line bg-surface p-5 shadow-xs space-y-4">
        <h3 className="font-display text-sm font-bold text-ink">
          Pending Extra-Time Explanations ({queues?.explanations.length ?? 0})
        </h3>
        {(queues?.explanations.length ?? 0) === 0 ? (
          <p className="text-xs text-muted">No pending extra-time explanations in your scope.</p>
        ) : (
          <div className="space-y-3">
            {queues?.explanations.map((ex) => (
              <div
                key={ex.id}
                className="flex flex-col gap-3 rounded-md border border-line bg-canvas/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink">{ex.employee_name}</span>
                    <span className="text-muted">{ex.local_date}</span>
                    <span className="font-semibold text-amber">
                      +{formatMinutesDuration(ex.extra_minutes)}
                    </span>
                  </div>
                  <p className="text-soft">{ex.reason}</p>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => setDecisionTarget({ kind: 'explanation', row: ex })}
                >
                  Review
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* HR-Only Field Reviews */}
      {canManage && (
        <section className="rounded-lg border border-line bg-surface p-5 shadow-xs space-y-4">
          <h3 className="font-display text-sm font-bold text-ink">
            HR Field &amp; GPS Follow-Up Queue ({queues?.field_reviews.length ?? 0})
          </h3>
          {(queues?.field_reviews.length ?? 0) === 0 ? (
            <p className="text-xs text-muted">No low-precision or flagged field punches awaiting review.</p>
          ) : (
            <div className="space-y-3">
              {queues?.field_reviews.map((fr) => (
                <div
                  key={fr.punch_id}
                  className="flex flex-col gap-3 rounded-md border border-line bg-canvas/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{fr.employee_name}</span>
                      <span className="text-muted">{fr.local_date}</span>
                      <LocationCheckPill locationCheck={fr.location_check} />
                      <WorkflowStatusPill status={fr.status} />
                    </div>
                    {fr.accuracy_m != null && (
                      <p className="text-muted">Reported accuracy: ±{Math.round(fr.accuracy_m)}m</p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<MapPin className="h-3.5 w-3.5" />}
                    onClick={() => setFieldEvidencePunchId(fr.punch_id)}
                  >
                    Inspect GPS Evidence
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )

  const tabs = [
    {
      value: 'register',
      label: (
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-4 w-4" />
          Attendance Register
        </span>
      ),
      content: registerTabContent,
    },
    ...(canApproveQueues
      ? [
          {
            value: 'approvals',
            label: (
              <span className="inline-flex items-center gap-1.5">
                <ClipboardCheck className="h-4 w-4" />
                Approvals ({pendingTotalCount})
              </span>
            ),
            content: approvalsTabContent,
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            value: 'setup',
            label: 'Setup & Enrolment',
            content: setup ? (
              <AttendanceSetupSection setup={setup} />
            ) : (
              <EmptyState title="Loading setup configuration..." description="Fetching workplaces, schedules, and roster." />
            ),
          },
        ]
      : []),
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance & Field Operations"
        actions={canApproveQueues ? (
          <Button
            variant={pendingTotalCount > 0 ? 'primary' : 'outline'}
            className="min-h-11"
            leftIcon={<ClipboardCheck className="h-4 w-4" />}
            onClick={() => setActiveTab('approvals')}
          >
            Review approvals{pendingTotalCount > 0 ? ` (${pendingTotalCount} pending)` : ''}
          </Button>
        ) : undefined}
      />

      <PendingAttendanceOperationsBanner filterScope="admin" />

      {/* Role Scope Notice */}
      <details className="rounded-lg border border-line bg-surface px-4 py-2.5 text-xs">
        <summary className="cursor-pointer font-semibold text-ink">
          <Shield className="mx-1 inline h-3.5 w-3.5 text-emerald" aria-hidden="true" />
          {roleScopeTitle}
        </summary>
        <p className="mt-2 text-soft">{roleScopeDescription}</p>
      </details>

      <Tabs value={activeTab} onValueChange={setActiveTab} tabs={tabs} listClassName="flex-wrap gap-y-0" />

      <Dialog
        open={Boolean(selectedRegisterRow)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedRegisterRow(null)
            setDismissedLinkedDay(true)
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const trigger = detailsTriggerRef.current
          const target = trigger?.isConnected ? trigger : resultsRef.current
          target?.focus({ preventScroll: true })
        }}
        className="max-w-2xl rounded-xl"
        title={selectedRegisterRow && (
          <span className="block break-words text-xl sm:text-2xl">{selectedRegisterRow.employee_name}</span>
        )}
        description={selectedRegisterRow && (
          <span className="text-sm">
            {formatLocalDateLabel(selectedRegisterRow.local_date)}
            {' · '}
            <span className="font-mono text-xs">{selectedRegisterRow.employee_number}</span>
          </span>
        )}
        footer={canManage && selectedRegisterRow && (
          <div className="grid w-full gap-2.5 sm:flex sm:justify-end">
            {(selectedRegisterRow.clock_in_punch_id || selectedRegisterRow.clock_out_punch_id) && (
              <Button
                variant="outline"
                leftIcon={<MapPin className="h-4 w-4" />}
                className="min-h-11"
                onClick={() => setFieldEvidencePunchId(
                  selectedRegisterRow.clock_in_punch_id ?? selectedRegisterRow.clock_out_punch_id ?? null,
                )}
              >
                Inspect Raw GPS
              </Button>
            )}
            <Button
              leftIcon={<FileEdit className="h-4 w-4" />}
              className="min-h-11"
              onClick={() => setHrCorrectionTarget(selectedRegisterRow)}
            >
              Direct HR Correction
            </Button>
          </div>
        )}
      >
        {selectedRegisterRow && (
          <div className="space-y-5">
            <section aria-labelledby="attendance-clock-activity" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="attendance-clock-activity" className="font-display text-base font-semibold text-ink">Clock activity</h3>
                <div className="flex flex-wrap gap-1.5">
                  <RecordStatePill state={selectedRegisterRow.effective_state} />
                  <EarlyDeparturePill row={selectedRegisterRow} />
                  <PolicyProvenancePill
                    policyVerified={selectedRegisterRow.policy_verified}
                    recordState={selectedRegisterRow.effective_state}
                  />
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-2.5 sm:gap-3">
                {[
                  {
                    label: 'Clock-in',
                    at: selectedRegisterRow.clock_in_at,
                    check: selectedRegisterRow.clock_in_location_check,
                    distance: selectedRegisterRow.clock_in_distance_m,
                  },
                  {
                    label: 'Clock-out',
                    at: selectedRegisterRow.clock_out_at,
                    check: selectedRegisterRow.clock_out_location_check,
                    distance: selectedRegisterRow.clock_out_distance_m,
                  },
                ].map(({ label, at, check, distance }) => (
                  <div key={label} className="min-w-0 rounded-lg border border-line bg-canvas px-3 py-2.5 sm:px-4">
                    <dt className="font-medium text-soft">{label}</dt>
                    <dd className="text-2xl font-bold tabular-nums text-ink">
                      {formatTimeInZone(at, selectedRegisterRow.timezone)}
                    </dd>
                    {check && (
                      <dd className="mt-1">
                        <LocationCheckPill locationCheck={check} distanceM={distance} />
                      </dd>
                    )}
                  </div>
                ))}
              </dl>
            </section>

            <section className="space-y-2">
              <h3 className="font-display text-base font-semibold text-ink">Shift details</h3>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-3 rounded-lg border border-line p-3 sm:grid-cols-4 sm:px-4">
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-muted">Work mode</dt>
                  <dd className="mt-1"><WorkModePill mode={selectedRegisterRow.work_mode} /></dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-muted">Punctuality</dt>
                  <dd className="mt-1"><PunctualityPill punctuality={selectedRegisterRow.punctuality} /></dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-muted">Workplace</dt>
                  <dd className="mt-1 break-words font-medium text-ink">{selectedRegisterRow.workplace_name ?? 'None'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-muted">Schedule</dt>
                  <dd className="mt-1 break-words font-medium text-ink">
                    {selectedRegisterRow.policy_verified === false
                      ? 'Unknown / Unverified'
                      : (selectedRegisterRow.schedule_name ?? 'None')}
                  </dd>
                </div>
              </dl>
            </section>

            {selectedRegisterRow.early_departure_review && (
              <section className="space-y-2">
                <h3 className="font-display text-base font-semibold text-ink">Early departure review</h3>
                <div className="rounded-lg border border-line p-3 text-soft sm:px-4">
                  <EarlyDepartureReview
                    key={`${selectedRegisterRow.attendance_day_id}:${selectedRegisterRow.clock_out_at}`}
                    row={selectedRegisterRow}
                    onReviewCorrection={pendingClockOutCorrection
                      ? () => setDecisionTarget({ kind: 'correction', row: pendingClockOutCorrection })
                      : undefined}
                  />
                </div>
              </section>
            )}

            <section className="space-y-2">
              <h3 className="font-display text-base font-semibold text-ink">Review &amp; extra time</h3>
              <div className="space-y-2 rounded-lg border border-line p-3 sm:px-4">
                <dl className="flex flex-wrap gap-x-6 gap-y-2">
                  <div>
                    <dt className="text-xs font-medium text-muted">Attendance review</dt>
                    <dd className="mt-1"><WorkflowStatusPill status={selectedRegisterRow.review_status} /></dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-muted">Extra time explanation</dt>
                    <dd className="mt-1"><WorkflowStatusPill status={selectedRegisterRow.explanation_status} /></dd>
                  </div>
                  {selectedRegisterRow.extra_minutes > 0 && (
                    <div>
                      <dt className="text-xs font-medium text-muted">Time beyond shift</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-ink">+{formatMinutesDuration(selectedRegisterRow.extra_minutes)}</dd>
                    </div>
                  )}
                </dl>
                {Boolean(selectedRegisterRow.early_departure_minutes) && !selectedRegisterRow.early_departure_review && (
                  <p className="font-medium text-amber">
                    Clocked out {formatMinutesDuration(selectedRegisterRow.early_departure_minutes)} before the shift ended.
                  </p>
                )}
              </div>
            </section>
          </div>
        )}
      </Dialog>

      {/* Workflow Modals */}
      <WorkflowDecisionModal
        open={Boolean(currentDecisionTarget)}
        onOpenChange={(open) => {
          if (!open) {
            if (linkedDecisionTarget) setDismissedCorrection(true)
            setDecisionTarget(null)
          }
        }}
        target={currentDecisionTarget}
      />

      <DecideArrangementModal
        open={Boolean(arrDecisionTarget)}
        onOpenChange={(open) => {
          if (!open) setArrDecisionTarget(null)
        }}
        arrangement={arrDecisionTarget}
      />

      <HrCorrectDayModal
        open={Boolean(hrCorrectionTarget)}
        onOpenChange={(open) => {
          if (!open) setHrCorrectionTarget(null)
        }}
        row={hrCorrectionTarget}
      />

      {canManage && setup && (
        <HrCreateArrangementModal
          open={hrCreateArrOpen}
          onOpenChange={setHrCreateArrOpen}
          roster={setup.roster}
        />
      )}

      {canManage && (
        <FieldEvidenceModal
          open={Boolean(fieldEvidencePunchId)}
          onOpenChange={(open) => {
            if (!open) setFieldEvidencePunchId(null)
          }}
          punchId={fieldEvidencePunchId}
        />
      )}
    </div>
  )
}
