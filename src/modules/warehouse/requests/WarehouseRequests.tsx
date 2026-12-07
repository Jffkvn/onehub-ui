import {
  FieldStockActionDialog,
  SerialNumberList,
  fieldStockActionLabels,
  fieldStockStatusMeta,
} from '../employee-equipment/FieldStockRequests'
import {
  fieldStockApi,
  type FieldStockAction,
  type FieldStockRequest,
} from '../employee-equipment/fieldStockApi'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { z } from 'zod'

import { emitCrossSessionSync } from '@/app/ForegroundSync'
import { PageHeader } from '@/components/patterns/PageHeader'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FieldError, Input } from '@/components/ui/Input'
import { Skeleton } from '@/components/ui/Skeleton'
import { StatusPill } from '@/components/ui/StatusPill'
import { cn } from '@/lib/utils'
import { inventoryViewPermissions } from '@/config/navigation'
import { isAbortError, useProtectedIdentityScope, type IdentityScopeRef } from '@/lib/idempotency/pendingOperations'
import { getTodayIsoInZone } from '@/modules/attendance/lib/zonedTime'
import { useAuth } from '@/modules/auth/AuthProvider'
import { ForbiddenPage } from '@/modules/auth/ForbiddenPage'
import { stockRequestsApi, type StockCommand, type StockLine, type StockRequest, type StockRequestInput } from './requestApi'

const requestPath = '/inventory/requests'
const card = 'rounded-lg border border-line bg-surface p-4 sm:p-5'
const selectStyle = 'h-10 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-emerald'
const fieldStyle = 'block min-w-0 space-y-1 text-sm font-medium text-ink'
const statuses = {
  draft: { label: 'Draft', tone: 'neutral' },
  pending_approval: { label: 'Pending approval', tone: 'warning' },
  approved: { label: 'Approved', tone: 'info' },
  fulfilled: { label: 'Fulfilled', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
} as const
const dateFormat = new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeZone: 'Africa/Kampala' })
const moneyFormat = new Intl.NumberFormat('en-UG', { style: 'currency', currency: 'UGX', maximumFractionDigits: 0 })

function useWarehouseAccess() {
  const auth = useAuth()
  const scope = useProtectedIdentityScope(auth)
  const permissions = auth.access?.permissionKeys ?? []
  const canRead = scope.isAuthReady && Boolean(scope.identityKey)
    && inventoryViewPermissions.requests.some((key) => permissions.includes(key))
  const roles = auth.access?.roleKeys ?? []
  return {
    scope,
    canRead,
    canRequest: permissions.includes('inventory.request'),
    canApprove: permissions.includes('inventory.approve'),
    canIssue: permissions.includes('inventory.issue'),
    assignedProjectsOnly: roles.includes('coordinator') || roles.includes('project_manager'),
  }
}

function requestKey(scope: IdentityScopeRef) {
  return ['warehouse', scope.identityKey, scope.authEpoch, 'stock-requests'] as const
}

function RetryNotice({ text, retry }: { text: string; retry: () => void }) {
  return (
    <div className={card + ' flex items-center justify-between gap-3'}>
      <FieldError>{text}</FieldError>
      <Button size="sm" variant="outline" onClick={retry}>Retry</Button>
    </div>
  )
}

function RequestStatus({ request }: { request: StockRequest }) {
  const { label, tone } = statuses[request.status]
  return (
    <span className="flex flex-wrap items-center gap-2">
      <StatusPill tone={tone}>{label}</StatusPill>
      {request.escalated_to_cfo && request.status === 'pending_approval' && <StatusPill tone="warning">CFO approval required</StatusPill>}
    </span>
  )
}

type DraftLine = { label: string; payload: StockRequestInput }

function RequestComposer({ scope, assignedProjectsOnly, initialProject, onClose }: {
  scope: IdentityScopeRef
  assignedProjectsOnly: boolean
  initialProject: string
  onClose: () => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const api = stockRequestsApi(scope)
  const formId = useId()
  const [projectId, setProjectId] = useState(initialProject)
  const [kind, setKind] = useState<'consumable' | 'equipment'>('consumable')
  const [itemId, setItemId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [returnDate, setReturnDate] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([])
  const [issue, setIssue] = useState('')
  const today = getTodayIsoInZone('Africa/Kampala')

  const choices = useQuery({
    queryKey: [...requestKey(scope), 'choices', assignedProjectsOnly],
    queryFn: () => api.choices(assignedProjectsOnly),
    retry: false,
  })
  const mutation = useMutation({
    mutationFn: () => api.create(projectId, lines.map(({ payload }) => payload)),
    onSuccess(id) {
      void queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      void queryClient.invalidateQueries({ queryKey: ['work-dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
      emitCrossSessionSync('warehouse')
      void navigate(requestPath + '/' + id)
    },
    onError() {
      void queryClient.invalidateQueries({ queryKey: ['warehouse'] })
    },
  })
  const options = (
    kind === 'equipment'
      ? (choices.data?.equipment ?? []).map((row) => ({
        id: row.id,
        label: row.model_name + ' · ' + row.serial_number + (row.is_sensitive ? ' · Sensitive' : ''),
      }))
      : (choices.data?.consumables ?? []).map((row) => ({ id: row.id, label: row.name + ' · ' + row.sku }))
  ).filter(({ id }) => !lines.some(({ payload }) => payload.consumable_item_id === id || payload.equipment_asset_id === id))
  const selectedProject = choices.data?.projects.some(({ id }) => id === projectId) ? projectId : ''

  function addItem() {
    mutation.reset()
    setIssue('')
    const selected = options.find(({ id }) => id === itemId)
    if (!selected) return
    const count = kind === 'equipment' ? 1 : Number(quantity)
    if (!Number.isInteger(count) || count < 1 || count > 2147483647) {
      setIssue('Enter a positive whole quantity.')
      return
    }
    if (kind === 'equipment' && returnDate && (!z.string().date().safeParse(returnDate).success || returnDate < today)) {
      setIssue('Choose a return date of today or later.')
      return
    }
    setLines((existing) => [...existing, {
      label: selected.label,
      payload: {
        consumable_item_id: kind === 'consumable' ? selected.id : null,
        equipment_asset_id: kind === 'equipment' ? selected.id : null,
        quantity: count,
        expected_return_date: kind === 'equipment' ? returnDate || null : null,
      },
    }])
    setItemId('')
    setQuantity('1')
    setReturnDate('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (selectedProject && lines.length && !mutation.isPending) mutation.mutate()
  }

  return (
    <Dialog open title="New stock request" description="Choose a project and add the stock or serialized equipment it needs."
      onOpenChange={(open) => { if (!open && !mutation.isPending) onClose() }}
      hasUnsavedChanges={!mutation.isPending && (lines.length > 0 || Boolean(projectId && projectId !== initialProject))}
      footer={<Button type="submit" form={formId} disabled={!selectedProject || !lines.length || mutation.isPending}>
        {mutation.isPending ? 'Submitting…' : 'Submit request'}
      </Button>}>
      {choices.isPending && <p role="status" className="text-sm text-muted">Loading project and stock options…</p>}
      {choices.isError && <RetryNotice text="Could not load project and stock options." retry={() => { void choices.refetch() }} />}
      {choices.isSuccess && choices.data.projects.length === 0 && (
        <p className="text-sm text-muted">No eligible projects are available for this account.</p>
      )}
      {choices.isSuccess && choices.data.projects.length > 0 && (
        <form id={formId} onSubmit={submit} className="space-y-4">
          <label className={fieldStyle}>
            <span>Project</span>
            <select className={selectStyle} value={selectedProject} required onChange={(event) => setProjectId(event.target.value)}>
              <option value="">Choose a project</option>
              {choices.data.projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <fieldset disabled={mutation.isPending} className="grid gap-3 rounded-md border border-line p-3 sm:grid-cols-2">
            <label className={fieldStyle}>
              <span>Item type</span>
              <select className={selectStyle} value={kind} onChange={(event) => {
                setKind(event.target.value === 'equipment' ? 'equipment' : 'consumable')
                setItemId('')
                setIssue('')
              }}>
                <option value="consumable">Consumable</option>
                <option value="equipment">Equipment</option>
              </select>
            </label>
            <label className={fieldStyle}>
              <span>Item</span>
              <select className={selectStyle} value={itemId} onChange={(event) => setItemId(event.target.value)}>
                <option value="">{options.length ? 'Choose an item' : 'No more items available'}</option>
                {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            {kind === 'equipment' ? (
              <label className={fieldStyle}>
                <span>Expected return date</span>
                <Input type="date" value={returnDate} onChange={(event) => setReturnDate(event.target.value)} />
              </label>
            ) : (
              <label className={fieldStyle}>
                <span>Quantity</span>
                <Input type="number" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
              </label>
            )}
            <Button type="button" variant="outline" className="self-end justify-self-start" disabled={!itemId} onClick={addItem}>Add item</Button>
            {issue && <FieldError className="sm:col-span-2">{issue}</FieldError>}
          </fieldset>
          {lines.length > 0 && (
            <ul className="divide-y divide-line rounded-md border border-line">
              {lines.map(({ label, payload }) => {
                const id = payload.equipment_asset_id ?? payload.consumable_item_id
                return (
                  <li key={id} className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium text-ink">{payload.quantity} × {label}</p>
                      {payload.expected_return_date && <p className="text-xs text-muted">Return by {payload.expected_return_date}</p>}
                    </div>
                    <Button type="button" size="sm" variant="ghost" aria-label={'Remove ' + label} disabled={mutation.isPending}
                      onClick={() => setLines((existing) => existing.filter((line) => line.payload !== payload))}>
                      <Trash2 size={16} />
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
          {mutation.isError && !isAbortError(mutation.error) && <FieldError>{mutation.error.message}</FieldError>}
        </form>
      )}
    </Dialog>
  )
}

type QueueStage = 'pending_approval' | 'approved_pickup' | 'completed'

function getProjectStage(status: StockRequest['status']): QueueStage {
  if (status === 'pending_approval') return 'pending_approval'
  if (status === 'approved') return 'approved_pickup'
  return 'completed'
}

function getFieldStage(status: FieldStockRequest['status']): QueueStage {
  if (status === 'requested' || status === 'finance_review' || status === 'finance_cleared') {
    return 'pending_approval'
  }
  if (status === 'approved') return 'approved_pickup'
  return 'completed'
}

const stageTierOrder: Record<QueueStage, number> = {
  pending_approval: 0,
  approved_pickup: 1,
  completed: 2,
}

type UnifiedStockRow =
  | {
      kind: 'field'
      id: string
      stage: QueueStage
      created_at: string
      request: FieldStockRequest
    }
  | {
      kind: 'project'
      id: string
      stage: QueueStage
      created_at: string
      request: StockRequest
    }

function getFieldRequestActions(
  request: FieldStockRequest,
  canIssue: boolean,
  canApprove: boolean,
): FieldStockAction[] {
  const actions: FieldStockAction[] = []
  const awaiting = ['requested', 'finance_review', 'finance_cleared', 'approved'].includes(request.status)
  if (canIssue && ['requested', 'finance_cleared'].includes(request.status)) actions.push('approve')
  if (canApprove && request.status === 'finance_review') actions.push('clear_finance')
  if (canIssue && request.status === 'approved') actions.push('handover')
  if (canIssue && awaiting) actions.push('decline')
  return actions
}

function RequestQueue({ scope, canRequest, canIssue, canApprove, assignedProjectsOnly }: {
  scope: IdentityScopeRef
  canRequest: boolean
  canIssue: boolean
  canApprove: boolean
  assignedProjectsOnly: boolean
}) {
  const FIELD_PAGE_SIZE = 50
  const queryClient = useQueryClient()
  const [search] = useSearchParams()
  const focusedRequestId = search.get('request')
  const [searchText, setSearchText] = useState('')
  const initialStatus = search.get('status') ?? ''
  const [stageFilter, setStageFilter] = useState<'all' | QueueStage>(() => {
    if (initialStatus === 'pending_approval') return 'pending_approval'
    if (initialStatus === 'approved') return 'approved_pickup'
    if (initialStatus === 'fulfilled' || initialStatus === 'rejected') return 'completed'
    return 'all'
  })
  const [statusFilter, setStatusFilter] = useState(Object.hasOwn(statuses, initialStatus) ? initialStatus : '')
  const [sourceFilter, setSourceFilter] = useState<'all' | 'technician' | 'project'>('all')
  const [fieldPage, setFieldPage] = useState(0)
  const [selectedFieldAction, setSelectedFieldAction] = useState<{
    request: FieldStockRequest
    action: FieldStockAction
  }>()
  const [notice, setNotice] = useState('')
  const [compose, setCompose] = useState(false)
  const initialProject = search.get('project') ?? ''
  const canManageFieldStock = canIssue || canApprove
  const trimmedSearch = searchText.trim()
  const hasActiveFieldFilters = stageFilter !== 'all' || Boolean(statusFilter) || Boolean(trimmedSearch)

  const projectQuery = useQuery({
    queryKey: [...requestKey(scope), 'queue'],
    queryFn: () => stockRequestsApi(scope).list(),
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    retry: false,
  })
  const fieldQuery = useQuery({
    enabled: scope.isAuthReady && canManageFieldStock,
    queryKey: [
      'field-stock',
      scope.identityKey,
      scope.authEpoch,
      true,
      focusedRequestId ?? null,
      stageFilter,
      statusFilter,
      trimmedSearch,
      fieldPage,
    ],
    queryFn: ({ signal }) => fieldStockApi(scope).read(true, signal, {
      requestId: focusedRequestId,
      stage: stageFilter !== 'all' ? stageFilter : null,
      status: statusFilter || null,
      search: trimmedSearch || null,
      limit: FIELD_PAGE_SIZE,
      offset: fieldPage * FIELD_PAGE_SIZE,
    }),
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    retry: false,
  })

  const listedFieldRequests = canManageFieldStock ? fieldQuery.data?.requests ?? [] : []
  const mergedFieldRequests = canManageFieldStock
    ? (() => {
        const focused = fieldQuery.data?.focused_request
        if (!hasActiveFieldFilters && fieldPage === 0 && focused && !listedFieldRequests.some((row) => row.id === focused.id)) {
          return [focused, ...listedFieldRequests]
        }
        return listedFieldRequests
      })()
    : []
  const isFocusedUuid = Boolean(focusedRequestId && z.string().uuid().safeParse(focusedRequestId).success)
  const focusedProjectQuery = useQuery({
    enabled:
      scope.isAuthReady &&
      isFocusedUuid &&
      !projectQuery.isPending &&
      !(projectQuery.data ?? []).some((row) => row.id === focusedRequestId) &&
      !mergedFieldRequests.some((row) => row.id === focusedRequestId) &&
      fieldQuery.data?.focused_request?.id !== focusedRequestId,
    queryKey: [...requestKey(scope), 'focused', focusedRequestId],
    queryFn: () => (focusedRequestId ? stockRequestsApi(scope).list(focusedRequestId) : Promise.resolve([])),
    retry: false,
  })

  useEffect(() => {
    if (!focusedRequestId) return
    document.getElementById(`stock-request-row-${focusedRequestId}`)?.scrollIntoView?.({
      behavior: 'smooth',
      block: 'center',
    })
  }, [focusedRequestId, fieldQuery.data?.requests, fieldQuery.data?.focused_request?.id, projectQuery.data, focusedProjectQuery.data])

  const fieldRows: UnifiedStockRow[] = mergedFieldRequests.map(
    (request) => ({
      kind: 'field',
      id: request.id,
      stage: getFieldStage(request.status),
      created_at: request.created_at,
      request,
    }),
  )
  const mergedProjectRequests = (() => {
    const base = projectQuery.data ?? []
    const extra = focusedProjectQuery.data ?? []
    if (extra.length === 0) return base
    const seen = new Set(base.map((row) => row.id))
    return [...extra.filter((row) => !seen.has(row.id)), ...base]
  })()
  const projectRows: UnifiedStockRow[] = mergedProjectRequests.map((request) => ({
    kind: 'project',
    id: request.id,
    stage: getProjectStage(request.status),
    created_at: request.created_at,
    request,
  }))
  const tableProjectRows = fieldPage === 0 ? projectRows : []
  const combined = [...fieldRows, ...tableProjectRows].sort(
    (a, b) => stageTierOrder[a.stage] - stageTierOrder[b.stage] || b.created_at.localeCompare(a.created_at),
  )

  const needle = trimmedSearch.toLowerCase()
  const visible = combined.filter((row) => {
    if (stageFilter !== 'all' && row.stage !== stageFilter) return false
    if (sourceFilter === 'technician' && row.kind !== 'field') return false
    if (sourceFilter === 'project' && row.kind !== 'project') return false
    if (statusFilter) {
      if (row.kind === 'project') {
        if (row.request.status !== statusFilter) return false
      } else {
        if (statusFilter === 'pending_approval' && row.stage !== 'pending_approval') return false
        if (statusFilter === 'approved' && row.request.status !== 'approved') return false
        if (statusFilter === 'fulfilled' && row.request.status !== 'handed_over') return false
        if (statusFilter === 'rejected' && !['declined', 'cancelled'].includes(row.request.status)) return false
        if (statusFilter === 'draft') return false
      }
    }
    if (!needle) return true
    if (row.kind === 'project') {
      return [row.request.project_name, row.request.requester_name]
        .some((part) => part?.toLowerCase().includes(needle))
    }
    return [
      row.request.requester_name,
      row.request.warehouse_name,
      ...row.request.lines.map((line) => line.name),
      ...row.request.lines.flatMap((line) => line.serials),
    ].some((part) => part?.toLowerCase().includes(needle))
  })

  const focusedRow: UnifiedStockRow | null = (() => {
    if (!focusedRequestId) return null
    const fromTable = combined.find((row) => row.id === focusedRequestId)
    if (fromTable) return fromTable
    const focusedField = fieldQuery.data?.focused_request
    if (focusedField && focusedField.id === focusedRequestId) {
      return {
        kind: 'field',
        id: focusedField.id,
        stage: getFieldStage(focusedField.status),
        created_at: focusedField.created_at,
        request: focusedField,
      }
    }
    const focusedProject = focusedProjectQuery.data?.find((row) => row.id === focusedRequestId)
    if (focusedProject) {
      return {
        kind: 'project',
        id: focusedProject.id,
        stage: getProjectStage(focusedProject.status),
        created_at: focusedProject.created_at,
        request: focusedProject,
      }
    }
    return null
  })()

  const fieldTotalCount = fieldQuery.data?.total_count ?? listedFieldRequests.length
  const fieldHasMore = fieldQuery.data?.has_more ?? false
  const pageStart = listedFieldRequests.length > 0 ? fieldPage * FIELD_PAGE_SIZE + 1 : 0
  const pageEnd = fieldPage * FIELD_PAGE_SIZE + listedFieldRequests.length
  const showFieldPagination =
    canManageFieldStock &&
    sourceFilter !== 'project' &&
    (fieldTotalCount > FIELD_PAGE_SIZE || fieldPage > 0)

  useEffect(() => {
    if (
      fieldPage > 0 &&
      !fieldQuery.isPending &&
      !fieldQuery.isFetching &&
      !fieldQuery.isPlaceholderData &&
      listedFieldRequests.length === 0 &&
      fieldTotalCount > 0
    ) {
      setFieldPage(Math.max(0, Math.ceil(fieldTotalCount / FIELD_PAGE_SIZE) - 1))
    }
  }, [
    fieldPage,
    fieldQuery.isPending,
    fieldQuery.isFetching,
    fieldQuery.isPlaceholderData,
    listedFieldRequests.length,
    fieldTotalCount,
  ])

  function refreshAll() {
    void queryClient.invalidateQueries({ queryKey: ['field-stock'] })
    void queryClient.invalidateQueries({ queryKey: ['warehouse'] })
    void queryClient.invalidateQueries({ queryKey: ['work-dashboard'] })
    void queryClient.invalidateQueries({ queryKey: ['employee-equipment'] })
    void queryClient.invalidateQueries({ queryKey: ['notifications'] })
    emitCrossSessionSync('warehouse')
  }

  return (
    <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title="Stock requests" actions={canRequest && (
        <Button leftIcon={<Plus size={16} />} onClick={() => setCompose(true)}>New stock request</Button>
      )} />

      {focusedRow && (
        <section
          aria-label="Focused stock request"
          data-focused-request-id={focusedRow.id}
          className={card + ' border-emerald ring-2 ring-emerald/25 space-y-3'}
        >
          {focusedRow.kind === 'field' ? (() => {
            const req = focusedRow.request
            const meta = fieldStockStatusMeta[req.status]
            const actions = getFieldRequestActions(req, canIssue, canApprove)
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                      Opened Request
                    </p>
                    <h2 className="font-display text-lg font-semibold text-ink">
                      {[req.requester_name ?? 'Technician', req.warehouse_name].filter(Boolean).join(' · ')}
                    </h2>
                    <p className="text-xs text-soft">
                      Requested {dateFormat.format(new Date(req.created_at))}
                    </p>
                  </div>
                  <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                </div>
                <ul className="space-y-2 text-sm text-ink">
                  {req.lines.map((line) => (
                    <li key={line.id}>
                      <span className="font-medium">{line.quantity} × {line.name}</span>
                      <SerialNumberList serials={line.serials} />
                    </li>
                  ))}
                </ul>
                {actions.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {actions.map((action) => (
                      <Button
                        key={action}
                        variant={action === 'approve' || action === 'handover' ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => setSelectedFieldAction({ request: req, action })}
                      >
                        {fieldStockActionLabels[action]}
                      </Button>
                    ))}
                  </div>
                )}
              </>
            )
          })() : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                  Opened Project Stock Request
                </p>
                <h2 className="font-display text-lg font-semibold text-ink">{focusedRow.request.project_name}</h2>
                <RequestStatus request={focusedRow.request} />
              </div>
              <Link to={requestPath + '/' + focusedRow.request.id}>
                <Button size="sm">Open project request</Button>
              </Link>
            </div>
          )}
        </section>
      )}

      <div className={card + ' grid gap-3 sm:grid-cols-2 lg:grid-cols-4'}>
        <label className={fieldStyle}>
          <span>Find a request</span>
          <Input
            type="search"
            value={searchText}
            placeholder="Requester, project, item, or serial"
            onChange={(event) => {
              setSearchText(event.target.value)
              setFieldPage(0)
            }}
          />
        </label>
        <label className={fieldStyle}>
          <span>Queue stage</span>
          <select
            className={selectStyle}
            value={stageFilter}
            onChange={(event) => {
              setStageFilter(event.target.value as 'all' | QueueStage)
              setFieldPage(0)
            }}
          >
            <option value="all">All stages</option>
            <option value="pending_approval">Pending approval</option>
            <option value="approved_pickup">Approved for pickup</option>
            <option value="completed">Completed history</option>
          </select>
        </label>
        <label className={fieldStyle}>
          <span>Status</span>
          <select
            className={selectStyle}
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value)
              setFieldPage(0)
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(statuses).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {canManageFieldStock && (
          <label className={fieldStyle}>
            <span>Request type</span>
            <select
              className={selectStyle}
              value={sourceFilter}
              onChange={(event) => {
                setSourceFilter(event.target.value as 'all' | 'technician' | 'project')
                setFieldPage(0)
              }}
            >
              <option value="all">All requests</option>
              <option value="technician">Technician requests</option>
              <option value="project">Project stock</option>
            </select>
          </label>
        )}
      </div>

      {notice && <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{notice}</p>}
      {(projectQuery.isPending || (canManageFieldStock && fieldQuery.isPending)) && (
        <Skeleton shape="row" className="h-32" />
      )}
      {projectQuery.isError && (
        <RetryNotice text="Could not load project stock requests." retry={() => { void projectQuery.refetch() }} />
      )}
      {canManageFieldStock && fieldQuery.isError && (
        <RetryNotice text="Could not load technician equipment requests." retry={() => { void fieldQuery.refetch() }} />
      )}

      {(!projectQuery.isPending && (!canManageFieldStock || !fieldQuery.isPending)) && (
        <div className="space-y-3">
          {visible.length ? (
            <div className="overflow-x-auto rounded-lg border border-line bg-surface">
              <table className="min-w-full divide-y divide-line text-left text-sm" aria-label="Stock Requests">
                <thead className="bg-canvas text-xs font-semibold uppercase tracking-wide text-soft">
                  <tr>
                    <th scope="col" className="px-4 py-3">Request</th>
                    <th scope="col" className="px-4 py-3">Items &amp; Serials</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3">Date</th>
                    <th scope="col" className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visible.map((row) => {
                    const isFocused = focusedRequestId === row.id
                    if (row.kind === 'field') {
                      const req = row.request
                      const meta = fieldStockStatusMeta[req.status]
                      const actions = getFieldRequestActions(req, canIssue, canApprove)
                      return (
                        <tr
                          key={`field-${req.id}`}
                          id={`stock-request-row-${req.id}`}
                          data-highlighted-request={isFocused ? 'true' : undefined}
                          className={cn(isFocused && 'bg-emerald-tint/30')}
                        >
                          <td className="align-top px-4 py-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-ink">
                                  {req.requester_name ?? 'Technician'}
                                </span>
                                <span className="rounded bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-soft border border-line">
                                  Technician
                                </span>
                              </div>
                              <p className="text-xs text-soft">{req.warehouse_name}</p>
                            </div>
                          </td>
                          <td className="align-top px-4 py-3">
                            <ul className="space-y-1.5 text-ink">
                              {req.lines.map((line) => (
                                <li key={line.id}>
                                  <span className="font-medium">{line.quantity} × {line.name}</span>
                                  <SerialNumberList serials={line.serials} />
                                </li>
                              ))}
                            </ul>
                          </td>
                          <td className="align-top px-4 py-3">
                            <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                          </td>
                          <td className="align-top whitespace-nowrap px-4 py-3 text-xs text-soft">
                            {dateFormat.format(new Date(req.created_at))}
                          </td>
                          <td className="align-top px-4 py-3">
                            <div className="flex flex-wrap justify-end gap-2">
                              {actions.map((action) => (
                                <Button
                                  key={action}
                                  size="sm"
                                  variant={action === 'approve' || action === 'handover' ? 'primary' : 'outline'}
                                  onClick={() => setSelectedFieldAction({ request: req, action })}
                                >
                                  {fieldStockActionLabels[action]}
                                </Button>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )
                    }

                    const req = row.request
                    return (
                      <tr
                        key={`project-${req.id}`}
                        id={`stock-request-row-${req.id}`}
                        data-highlighted-request={isFocused ? 'true' : undefined}
                        className={cn(isFocused && 'bg-emerald-tint/30')}
                      >
                        <td className="align-top px-4 py-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                to={requestPath + '/' + req.id}
                                className="font-semibold text-ink hover:text-emerald hover:underline focus-visible:outline-emerald"
                              >
                                {req.project_name}
                              </Link>
                              <span className="rounded bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-soft border border-line">
                                Project stock
                              </span>
                            </div>
                            <p className="text-xs text-soft">{req.requester_name ?? 'Requester unavailable'}</p>
                          </div>
                        </td>
                        <td className="align-top px-4 py-3 text-ink">
                          <span className="text-xs text-soft">
                            Est. {moneyFormat.format(req.total_estimated_value)}
                          </span>
                        </td>
                        <td className="align-top px-4 py-3">
                          <RequestStatus request={req} />
                        </td>
                        <td className="align-top whitespace-nowrap px-4 py-3 text-xs text-soft">
                          {dateFormat.format(new Date(req.created_at))}
                        </td>
                        <td className="align-top px-4 py-3 text-right">
                          <Link
                            to={requestPath + '/' + req.id}
                            className="inline-flex min-h-9 items-center rounded-md border border-line bg-canvas px-3 text-xs font-semibold text-ink hover:border-emerald"
                          >
                            Open request
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={card + ' text-sm text-muted'}>
              {stageFilter !== 'all' || statusFilter || sourceFilter !== 'all' || needle
                ? 'No requests match these filters.'
                : 'No stock requests yet.'}
            </p>
          )}
          {showFieldPagination && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-canvas/60 px-4 py-3 text-xs text-soft">
              <span>
                {listedFieldRequests.length > 0
                  ? `Showing ${pageStart}–${pageEnd} of ${fieldTotalCount} technician requests`
                  : `${fieldTotalCount} matching technician requests`}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={fieldPage === 0}
                  leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
                  onClick={() => setFieldPage((prev) => Math.max(0, prev - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={fieldQuery.isPlaceholderData || !fieldHasMore}
                  rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
                  onClick={() => setFieldPage((prev) => prev + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {compose && canRequest && <RequestComposer scope={scope} assignedProjectsOnly={assignedProjectsOnly} initialProject={initialProject}
        onClose={() => setCompose(false)} />}
      {selectedFieldAction && (
        <FieldStockActionDialog
          scope={scope}
          {...selectedFieldAction}
          onClose={() => setSelectedFieldAction(undefined)}
          onSaved={(status) => {
            setSelectedFieldAction(undefined)
            setNotice(fieldStockStatusMeta[status].label)
            refreshAll()
          }}
        />
      )}
    </main>
  )
}

function lineName(item: StockLine) {
  return item.consumable_items?.name ?? item.equipment_assets?.model_name ?? 'Stock item'
}

function RequestDetail({ scope, id, canApprove, canIssue }: {
  scope: IdentityScopeRef
  id: string
  canApprove: boolean
  canIssue: boolean
}) {
  const api = stockRequestsApi(scope)
  const queryClient = useQueryClient()
  const [warehouseId, setWarehouseId] = useState('')
  const [condition, setCondition] = useState('')
  const key = [...requestKey(scope), id]
  const validId = z.string().uuid().safeParse(id).success
  const requestQuery = useQuery({ queryKey: key, queryFn: async () => (await api.list(id))[0] ?? null, enabled: validId, retry: false })
  const request = requestQuery.data
  const items = useQuery({ queryKey: [...key, 'items'], queryFn: () => api.lines(id), enabled: Boolean(request), retry: false })
  const canFulfill = canIssue && request?.status === 'approved'
  const warehouses = useQuery({
    queryKey: [...requestKey(scope), 'warehouses'], queryFn: () => api.warehouses(), enabled: canFulfill, retry: false,
  })
  const mutation = useMutation({
    mutationFn: (command: StockCommand) => api.act(command),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      void queryClient.invalidateQueries({ queryKey: ['work-dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
      emitCrossSessionSync('warehouse')
    },
  })
  const actionableApproval = request?.status === 'pending_approval' && items.isSuccess && items.data.length > 0
    && (canApprove || (canIssue && !request.escalated_to_cfo))
  const actionableEscalation = request?.status === 'pending_approval' && !request.escalated_to_cfo && (canIssue || canApprove)
  const remaining = (items.data ?? []).filter((row) => row.quantity_issued < row.quantity)
  const hasEquipmentToIssue = remaining.some((row) => row.equipment_assets !== null)
  const canSendIssue = Boolean(canFulfill && warehouses.data?.some(({ id: optionId }) => optionId === warehouseId) && !mutation.isPending)

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <Link to={requestPath} className="inline-flex items-center gap-2 text-sm text-soft hover:text-ink">
        <ArrowLeft size={16} aria-hidden="true" /> Stock requests
      </Link>
      {validId && requestQuery.isPending && <Skeleton shape="row" className="h-32" />}
      {requestQuery.isError && <RetryNotice text="Could not load this stock request." retry={() => { void requestQuery.refetch() }} />}
      {(!validId || (requestQuery.isSuccess && !request)) && <p className={card}>Stock request unavailable</p>}
      {request && (
        <>
          <PageHeader title={request.project_name} eyebrow="Stock request" />
          <div className={card + ' flex flex-wrap items-center justify-between gap-4'}>
            <div className="space-y-2">
              <RequestStatus request={request} />
              <p className="text-sm text-muted">{request.requester_name ?? 'Requester unavailable'}{request.requester_role && ' · ' + request.requester_role}</p>
            </div>
            <div className="text-sm text-soft">Estimated value <strong className="block text-ink">{moneyFormat.format(request.total_estimated_value)}</strong></div>
          </div>

          {(actionableApproval || actionableEscalation || (canFulfill && remaining.length > 0 && items.isSuccess)) && (
            <section aria-label="Request actions" className={card + ' space-y-3'}>
              <h2 className="font-display font-semibold text-ink">Request actions</h2>
              <div className="flex flex-wrap gap-2">
                {actionableApproval && (
                  <Button disabled={mutation.isPending} onClick={() => mutation.mutate({ kind: 'approve', requestId: id })}>Approve request</Button>
                )}
                {actionableEscalation && (
                  <Button variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate({ kind: 'escalate', requestId: id })}>Send to CFO</Button>
                )}
              </div>
              {canFulfill && remaining.length > 0 && items.isSuccess && (
                <>
                  {warehouses.isPending && <p role="status" className="text-sm text-muted">Loading warehouses…</p>}
                  {warehouses.isError && <RetryNotice text="Could not load warehouses." retry={() => { void warehouses.refetch() }} />}
                  {warehouses.isSuccess && (
                    <div className={'grid items-end gap-3 ' + (hasEquipmentToIssue ? 'md:grid-cols-[1fr_1fr_auto]' : 'md:grid-cols-[1fr_auto]')}>
                      <label className={fieldStyle}>
                        <span>Issue from warehouse</span>
                        <select className={selectStyle} value={warehouseId} disabled={mutation.isPending}
                          onChange={(event) => setWarehouseId(event.target.value)}>
                          <option value="">{warehouses.data.length ? 'Choose a warehouse' : 'No active warehouses'}</option>
                          {warehouses.data.map(({ id: warehouse, name }) => <option key={warehouse} value={warehouse}>{name}</option>)}
                        </select>
                      </label>
                      {hasEquipmentToIssue && (
                        <label className={fieldStyle}>
                          <span>Issue condition</span>
                          <Input placeholder="Required when issuing individual equipment" maxLength={500} value={condition} disabled={mutation.isPending}
                            onChange={(event) => setCondition(event.target.value)} />
                        </label>
                      )}
                      <Button disabled={!canSendIssue} onClick={() => mutation.mutate({ kind: 'issue-all', requestId: id, warehouseId })}>Issue remaining items</Button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
          {mutation.isPending && <p role="status" className="text-sm text-muted">Saving request…</p>}
          {mutation.isSuccess && <p role="status" className="text-sm text-emerald-600">Request updated.</p>}
          {mutation.isError && !isAbortError(mutation.error) && <FieldError>{mutation.error.message}</FieldError>}
          <section aria-label="Requested items" className={card + ' space-y-3'}>
            <h2 className="font-display font-semibold text-ink">Requested items</h2>
            {items.isPending && <Skeleton shape="row" className="h-20" />}
            {items.isError && <RetryNotice text="Could not load request items." retry={() => { void items.refetch() }} />}
            {items.isSuccess && (
              items.data.length ? <ul className="divide-y divide-line">
                {items.data.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium text-ink">{lineName(item)}</p>
                      <p className="font-mono text-xs sm:text-sm font-medium text-ink">
                        {item.consumable_items?.sku ?? item.equipment_assets?.serial_number ?? '—'}
                        {' · '}{item.quantity_issued} of {item.quantity} issued
                        {item.consumable_items?.unit_of_measure ? ' · ' + item.consumable_items.unit_of_measure : ''}
                      </p>
                      {item.expected_return_date && <p className="mt-1 text-xs text-muted">Return by {item.expected_return_date}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-sm text-soft">{moneyFormat.format(item.quantity * item.estimated_unit_price)}</span>
                      {canFulfill && item.equipment_assets && item.quantity_issued < item.quantity && (
                        <Button size="sm" variant="outline" disabled={!canSendIssue || !condition.trim()}
                          onClick={() => mutation.mutate({ kind: 'issue-line', lineId: item.id, warehouseId, condition: condition.trim() })}>
                          Issue {lineName(item)}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul> : <p className="text-sm text-muted">No items were found for this request.</p>
            )}
          </section>
        </>
      )}
    </main>
  )
}

export function WarehouseRequestsPage() {
  const access = useWarehouseAccess()
  if (!access.canRead) return <ForbiddenPage />
  return <RequestQueue key={access.scope.identityKey + ':' + access.scope.authEpoch} {...access} />
}

export function WarehouseRequestDetailPage() {
  const { requestId = '' } = useParams()
  const access = useWarehouseAccess()
  if (!access.canRead) return <ForbiddenPage />
  return <RequestDetail key={JSON.stringify([access.scope.identityKey, access.scope.authEpoch, requestId])} {...access} id={requestId} />
}
