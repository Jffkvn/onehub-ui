import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2, FilePlus2, Send, Save } from 'lucide-react'
import { PageHeader } from '@/components/patterns/PageHeader'
import { EmptyState } from '@/components/patterns/EmptyState'
import { Button } from '@/components/ui/Button'
import { FormGroup, Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { StatusPill } from '@/components/ui/StatusPill'
import { Checkbox } from '@/components/ui/Toggles'
import { Skeleton } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/modules/auth/AuthProvider'
import {
  SERVICE_PRIORITIES,
  SERVICE_PRIORITY_LABELS,
  SERVICE_RECEIVED_SOURCES,
  SERVICE_REQUEST_TYPES,
  SERVICE_SOURCE_LABELS,
  SERVICE_TYPE_LABELS,
  type ServicePriority,
  type ServiceReceivedSource,
  type ServiceRequestStatus,
  type ServiceRequestType,
  formatServiceLocation,
} from '../schemas/services'
import {
  assertProtectedSessionCurrent,
  captureProtectedSessionSnapshot,
  extractErrorMessage,
  isAbortError,
  isProtectedSessionCurrent,
  isProviderRefDuplicateError,
  useProtectedIdentityScope,
} from '../lib/pendingOperations'
import {
  getEffectiveServiceAccess,
  useSaveServiceDraft,
  useServiceRequestDetail,
  useServiceRequests,
  useSubmitServiceRequest,
} from '../api/services'
import {
  PendingServiceOperationsBanner,
  ServicePaginationBar,
  ServicePriorityPill,
  ServiceStatusPill,
  ServiceTimestamp,
  ServiceTypeBadge,
} from '../components/ServiceBadges'

function toLocalDatetimeInputValue(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function toIsoStringOrNull(localValue: string): string | null {
  if (!localValue.trim()) return null
  const date = new Date(localValue)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

export function ServiceIntakePage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { toast } = useToast()
  const auth = useAuth()
  const identityScope = useProtectedIdentityScope(auth)
  const { hasPermission } = getEffectiveServiceAccess(auth)

  const canIntake = hasPermission('service_requests.intake')
  const canReadAll = hasPermission('service_requests.read')
  const draftParamId = searchParams.get('draft')
  const rawQueue = searchParams.get('queue')
  const intakeQueues = [
    'incoming_today',
    'ready_to_report',
    'awaiting_customer_confirmation',
    'reported_to_provider',
    'closed_today',
    'draft',
    'queued',
    'ongoing',
  ] as const
  type IntakeQueue = 'all' | typeof intakeQueues[number]
  const ticketSearch = searchParams.get('ticket') ?? ''
  const queueFilter: IntakeQueue = intakeQueues.find((queue) => queue === rawQueue) ?? 'all'
  const rawQueuePage = Number.parseInt(searchParams.get('queuePage') ?? '1', 10)
  const queuePage = Number.isFinite(rawQueuePage) && rawQueuePage > 0 ? rawQueuePage : 1
  const INTAKE_PAGE_SIZE = 25
  const isNewRoute = location.pathname.endsWith('/new') || Boolean(draftParamId)

  const [showForm, setShowForm] = useState(isNewRoute)
  const [editingId, setEditingId] = useState<string | null>(draftParamId)
  const [editingVersion, setEditingVersion] = useState<number | null>(null)

  const [providerName, setProviderName] = useState('')
  const [providerReference, setProviderReference] = useState('')
  const [requestType, setRequestType] = useState<ServiceRequestType>('installation')
  const [priority, setPriority] = useState<ServicePriority>('normal')
  const [receivedSource, setReceivedSource] = useState<ServiceReceivedSource>('provider_email')
  const [providerReceivedAt, setProviderReceivedAt] = useState('')
  const [providerDeadlineAt, setProviderDeadlineAt] = useState('')
  const [siteName, setSiteName] = useState('')
  const [areaLabel, setAreaLabel] = useState('')
  const [physicalAddress, setPhysicalAddress] = useState('')
  const [accessInstructions, setAccessInstructions] = useState('')
  const [customerContactName, setCustomerContactName] = useState('')
  const [customerContactPhone, setCustomerContactPhone] = useState('')
  const [summary, setSummary] = useState('')
  const [intakeInternalNotes, setIntakeInternalNotes] = useState('')
  const [confirmDuplicate, setConfirmDuplicate] = useState(false)
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const isDateScopedQueue =
    queueFilter === 'incoming_today' ||
    queueFilter === 'closed_today' ||
    queueFilter === 'ready_to_report' ||
    queueFilter === 'awaiting_customer_confirmation'
  const queues: Record<IntakeQueue, ServiceRequestStatus[]> = {
    all: ['draft', 'submitted', 'coordinator_reviewed', 'work_completed', 'reported_to_provider'],
    incoming_today: [],
    closed_today: [],
    draft: ['draft'],
    queued: ['submitted'],
    ongoing: ['assigned', 'in_progress'],
    ready_to_report: [],
    awaiting_customer_confirmation: [],
    reported_to_provider: ['reported_to_provider'],
  }
  const draftDetailQuery = useServiceRequestDetail(draftParamId ?? undefined, Boolean(draftParamId))
  const listQuery = useServiceRequests(
    {
      statuses:
        isDateScopedQueue || (ticketSearch.trim() && queueFilter === 'all')
          ? undefined
          : queues[queueFilter],
      ...(isDateScopedQueue ? { dateScope: queueFilter } : {}),
      ...(ticketSearch.trim() ? { search: ticketSearch.trim() } : {}),
      limit: INTAKE_PAGE_SIZE,
      offset: (queuePage - 1) * INTAKE_PAGE_SIZE,
    },
    canReadAll,
  )
  const saveMutation = useSaveServiceDraft()
  const submitMutation = useSubmitServiceRequest()

  const updateQueueFilter = (nextFilter: IntakeQueue) => {
    const next = new URLSearchParams(searchParams)
    if (nextFilter === 'all') {
      next.delete('queue')
    } else {
      next.set('queue', nextFilter)
    }
    next.delete('queuePage')
    setSearchParams(next, { replace: true })
  }

  const updateQueuePage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) {
      next.delete('queuePage')
    } else {
      next.set('queuePage', String(nextPage))
    }
    setSearchParams(next, { replace: true })
  }

  useEffect(() => {
    setShowForm(isNewRoute)
  }, [isNewRoute])

  useEffect(() => {
    const d = draftDetailQuery.data
    if (!d || d.id !== draftParamId) return
    setEditingId(d.id)
    setEditingVersion(d.version)
    setProviderName(d.provider_name)
    setProviderReference(d.provider_reference ?? '')
    setRequestType(d.request_type)
    setPriority(d.priority)
    setReceivedSource(d.received_source ?? 'provider_email')
    setProviderReceivedAt(toLocalDatetimeInputValue(d.provider_received_at))
    setProviderDeadlineAt(d.provider_deadline_at ? toLocalDatetimeInputValue(d.provider_deadline_at) : '')
    setSiteName(d.site_name)
    setAreaLabel(d.area_label)
    setPhysicalAddress(d.physical_address ?? '')
    setAccessInstructions(d.access_instructions ?? '')
    setCustomerContactName(d.customer_contact_name ?? '')
    setCustomerContactPhone(d.customer_contact_phone ?? '')
    setSummary(d.summary)
    setIntakeInternalNotes(d.intake_internal_notes ?? '')
    setDuplicateWarning(null)
    setFormError(null)
  }, [draftDetailQuery.data, draftParamId])

  const resetForm = () => {
    setEditingId(null)
    setEditingVersion(null)
    setProviderName('')
    setProviderReference('')
    setRequestType('installation')
    setPriority('normal')
    setReceivedSource('provider_email')
    setProviderReceivedAt('')
    setProviderDeadlineAt('')
    setSiteName('')
    setAreaLabel('')
    setPhysicalAddress('')
    setAccessInstructions('')
    setCustomerContactName('')
    setCustomerContactPhone('')
    setSummary('')
    setIntakeInternalNotes('')
    setConfirmDuplicate(false)
    setDuplicateWarning(null)
    setFormError(null)
  }

  const validateFields = (): string | null => {
    if (providerReference.trim().length === 1) return 'Enter at least two characters for the provider reference.'
    if (areaLabel.trim().length < 2) return 'Area / neighbourhood label is required.'
    if (physicalAddress.trim().length < 3) return 'Physical address (at least 3 chars) is required.'
    if (customerContactName.trim().length < 2) return 'Customer contact name is required.'
    if (customerContactPhone.trim().length < 5) return 'Customer contact phone (at least 5 chars) is required.'
    if (summary.trim().length < 5) return 'Work summary (at least 5 characters) is required.'
    return null
  }

  const handleSaveOrSubmit = async (submitAfterSave: boolean) => {
    setFormError(null)
    const validationErr = validateFields()
    if (validationErr) {
      setFormError(validationErr)
      return
    }
    const receivedIso = toIsoStringOrNull(providerReceivedAt)
    const deadlineIso = providerDeadlineAt ? toIsoStringOrNull(providerDeadlineAt) : null
    if (deadlineIso && receivedIso && new Date(deadlineIso).getTime() < new Date(receivedIso).getTime()) {
      setFormError('Provider target date/time cannot be earlier than Provider Received timestamp.')
      return
    }

    const startSnap = captureProtectedSessionSnapshot({
      identityKey: identityScope.identityKey,
      authEpoch: identityScope.authEpoch,
      isReady: identityScope.isAuthReady,
    })

    try {
      assertProtectedSessionCurrent(
        startSnap,
        identityScope.latestRef.current,
        'Authenticated session is unavailable.',
      )

      const saveEnv = await saveMutation.mutateAsync({
        id: editingId,
        providerName: providerName.trim() || null,
        providerReference: providerReference.trim() || null,
        requestType,
        priority,
        siteName: siteName.trim() || null,
        areaLabel: areaLabel.trim(),
        physicalAddress: physicalAddress.trim(),
        accessInstructions: accessInstructions.trim() || null,
        customerContactName: customerContactName.trim(),
        customerContactPhone: customerContactPhone.trim(),
        summary: summary.trim(),
        intakeInternalNotes: intakeInternalNotes.trim() || null,
        receivedSource,
        providerReceivedAt: receivedIso,
        providerDeadlineAt: deadlineIso,
        expectedVersion: editingVersion,
        confirmDuplicate,
        pinnedSessionSnapshot: startSnap,
      })

      assertProtectedSessionCurrent(
        startSnap,
        identityScope.latestRef.current,
        'Account session changed before completing intake workflow.',
      )

      const savedId = typeof saveEnv.result.id === 'string' ? saveEnv.result.id : (editingId ?? '')
      const rawVersion = saveEnv.result.version
      const savedVersion =
        typeof rawVersion === 'number' ? rawVersion : (editingVersion ?? 1)
      setEditingId(savedId)
      setEditingVersion(savedVersion)
      setDuplicateWarning(null)

      if (submitAfterSave) {
        const submitEnv = await submitMutation.mutateAsync({
          id: savedId,
          expectedVersion: savedVersion,
          confirmDuplicate,
          pinnedSessionSnapshot: startSnap,
        })
        assertProtectedSessionCurrent(
          startSnap,
          identityScope.latestRef.current,
          'Account session changed after intake submission.',
        )
        toast(
          submitEnv.replayed
            ? 'Ticket already submitted to Dispatch'
            : 'Ticket submitted to Dispatch',
          { tone: 'success' },
        )
        resetForm()
        setShowForm(false)
        void navigate(`/services/requests/${savedId}?from=${encodeURIComponent('/services/intake')}`)
      } else {
        toast(saveEnv.replayed ? 'Draft save confirmed' : 'Draft saved', { tone: 'success' })
        setSearchParams({ draft: savedId }, { replace: true })
      }
    } catch (error) {
      if (isAbortError(error) || !isProtectedSessionCurrent(startSnap, identityScope.latestRef.current)) {
        return
      }
      const msg = extractErrorMessage(error)
      if (isProviderRefDuplicateError(error)) {
        setDuplicateWarning(msg.replace(/^PROVIDER_REF_EXISTS:\s*/, ''))
      }
      setFormError(msg)
    }
  }

  const intakeQueueRows = listQuery.data?.rows ?? []
  const totalQueueCount = listQuery.data?.total_count ?? intakeQueueRows.length

  const formHeading = editingId ? 'Edit Draft Ticket' : 'New Ticket'

  return (
    <div className="space-y-6">
      <PageHeader
        title={canIntake && showForm ? formHeading : 'Service Intake & Provider Handoff'}
        subtitle={
          canIntake && showForm
            ? 'Save as draft to refine details, or submit directly to Dispatch coordinators.'
            : 'Log ISP installation or maintenance jobs and report completed work back to providers.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!(canIntake && showForm) && (
              <Link to="/services" className="hidden lg:inline-flex">
                <Button type="button" variant="ghost" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                  Service Overview
                </Button>
              </Link>
            )}
            {canIntake && !showForm && (
              <Button
                type="button"
                variant="primary"
                className="min-h-11"
                leftIcon={<FilePlus2 className="h-4 w-4" />}
                onClick={() => {
                  resetForm()
                  void navigate('/services/intake/new')
                }}
              >
                New Ticket
              </Button>
            )}
            {canIntake && showForm && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-10"
                onClick={() => {
                  resetForm()
                  setShowForm(false)
                  void navigate('/services/intake', { replace: true })
                }}
              >
                Close Form
              </Button>
            )}
          </div>
        }
      />

      <PendingServiceOperationsBanner intentPrefix="service:" />

      {canIntake && showForm && (
        <div className="rounded-lg border border-line bg-surface p-5 shadow-xs space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormGroup label="Intake Source" htmlFor="ticket-source" required>
              <Select
                id="ticket-source"
                value={receivedSource}
                onValueChange={(v) => setReceivedSource(v as ServiceReceivedSource)}
                options={SERVICE_RECEIVED_SOURCES.map((src) => ({
                  value: src,
                  label: SERVICE_SOURCE_LABELS[src],
                }))}
              />
            </FormGroup>
            <FormGroup label="Service Category" htmlFor="ticket-category" required>
              <Select
                id="ticket-category"
                value={requestType}
                onValueChange={(v) => setRequestType(v as ServiceRequestType)}
                options={SERVICE_REQUEST_TYPES.map((t) => ({
                  value: t,
                  label: SERVICE_TYPE_LABELS[t],
                }))}
              />
            </FormGroup>
            <FormGroup label="Priority" htmlFor="ticket-priority" required>
              <Select
                id="ticket-priority"
                value={priority}
                onValueChange={(v) => setPriority(v as ServicePriority)}
                options={SERVICE_PRIORITIES.map((p) => ({
                  value: p,
                  label: SERVICE_PRIORITY_LABELS[p],
                }))}
              />
            </FormGroup>
            <FormGroup label="Area / Neighbourhood" htmlFor="ticket-area" required>
              <Input
                id="ticket-area"
                value={areaLabel}
                onChange={(e) => setAreaLabel(e.target.value)}
                placeholder="e.g. Kololo"
              />
            </FormGroup>
            <FormGroup label="Customer Contact Name" htmlFor="ticket-contact-name" required>
              <Input
                id="ticket-contact-name"
                value={customerContactName}
                onChange={(e) => setCustomerContactName(e.target.value)}
                placeholder="Customer contact full name"
              />
            </FormGroup>
            <FormGroup label="Customer Contact Phone" htmlFor="ticket-contact-phone" required>
              <Input
                id="ticket-contact-phone"
                value={customerContactPhone}
                onChange={(e) => setCustomerContactPhone(e.target.value)}
                placeholder="+256 7XX XXX XXX"
              />
            </FormGroup>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <FormGroup label="Service Address & Landmark" htmlFor="ticket-address" required>
              <Textarea
                id="ticket-address"
                value={physicalAddress}
                onChange={(e) => setPhysicalAddress(e.target.value)}
                placeholder="Plot, floor, suite, gate directions..."
              />
            </FormGroup>
            <FormGroup label="Access Instructions (Optional)" htmlFor="ticket-access">
              <Textarea
                id="ticket-access"
                value={accessInstructions}
                onChange={(e) => setAccessInstructions(e.target.value)}
                placeholder="e.g. Call on arrival or use the side gate"
              />
            </FormGroup>
          </div>

          <div>
            <FormGroup label="Work Needed" htmlFor="ticket-work" required>
              <Textarea
                id="ticket-work"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Describe installation work or fault symptoms..."
              />
            </FormGroup>
          </div>

          <details className="rounded-lg border border-line px-4 py-3">
            <summary className="cursor-pointer text-sm font-semibold text-ink">Provider details (optional)</summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <FormGroup label="Provider Reference" htmlFor="ticket-provider-ref">
                <Input
                  id="ticket-provider-ref"
                  value={providerReference}
                  maxLength={120}
                  onChange={(event) => {
                    setProviderReference(event.target.value)
                    setDuplicateWarning(null)
                    setConfirmDuplicate(false)
                  }}
                  placeholder="e.g. LT-99812"
                />
              </FormGroup>
              <FormGroup label="Received from Provider" htmlFor="ticket-received-time">
                <Input
                  id="ticket-received-time"
                  aria-label="Received from Provider"
                  type="datetime-local"
                  value={providerReceivedAt}
                  onChange={(event) => setProviderReceivedAt(event.target.value)}
                />
              </FormGroup>
              <FormGroup label="Provider Deadline" htmlFor="ticket-deadline">
                <Input
                  id="ticket-deadline"
                  aria-label="Provider Deadline"
                  type="datetime-local"
                  value={providerDeadlineAt}
                  onChange={(event) => setProviderDeadlineAt(event.target.value)}
                />
              </FormGroup>
            </div>
          </details>

          {duplicateWarning && (
            <div
              role="alert"
              className="rounded-md border border-amber/40 bg-amber-tint p-3.5 text-xs space-y-2"
            >
              <div className="flex items-start gap-2 text-ink">
                <AlertTriangle className="h-4 w-4 text-amber shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Possible Duplicate Provider Reference</p>
                  <p className="mt-0.5 text-soft">{duplicateWarning}</p>
                </div>
              </div>
              <Checkbox
                checked={confirmDuplicate}
                onCheckedChange={(checked) => setConfirmDuplicate(Boolean(checked))}
                label="Confirm intentional separate ticket for this provider reference"
              />
            </div>
          )}

          {formError && !duplicateWarning && (
            <p role="alert" className="text-xs font-medium text-rose">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
            <Button
              type="button"
              variant="outline"
              loading={saveMutation.isPending && !submitMutation.isPending}
              disabled={saveMutation.isPending || submitMutation.isPending}
              leftIcon={<Save className="h-4 w-4" />}
              onClick={() => void handleSaveOrSubmit(false)}
            >
              Save Draft
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={submitMutation.isPending}
              disabled={saveMutation.isPending || submitMutation.isPending}
              leftIcon={<Send className="h-4 w-4" />}
              onClick={() => void handleSaveOrSubmit(true)}
            >
              Submit to Dispatch
            </Button>
          </div>
        </div>
      )}

      {canReadAll && !(canIntake && showForm) && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-ink">
              Ticket queues
            </h2>
            <span className="text-xs text-muted tabular-nums">
              {totalQueueCount} ticket(s)
            </span>
          </div>

          <Input
            aria-label="Search by ticket number"
            placeholder="OneHub ticket number or provider reference"
            type="search"
            className="sm:max-w-sm"
            value={ticketSearch}
            onChange={(event) => {
              const next = new URLSearchParams(searchParams)
              if (event.target.value) next.set('ticket', event.target.value)
              else next.delete('ticket')
              next.delete('queuePage')
              next.delete('queue')
              setSearchParams(next, { replace: true })
            }}
          />

          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter intake queue">
            {(
              [
                ['all', 'All Queue'],
                ['incoming_today', 'Incoming today'],
                ['ready_to_report', 'Ready to report'],
                ['awaiting_customer_confirmation', 'Awaiting customer confirmation'],
                ['reported_to_provider', 'Awaiting provider confirmation'],
                ['closed_today', 'Closed today'],
                ['draft', 'Drafts to Submit'],
                ['queued', 'Awaiting Assignment'],
                ['ongoing', 'With Field Team'],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={queueFilter === key ? 'primary' : 'outline'}
                onClick={() => updateQueueFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          {listQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton shape="row" />
              <Skeleton shape="row" />
            </div>
          ) : listQuery.isError ? (
            <EmptyState
              title="Could not load intake queue"
              description={listQuery.error.message}
            />
          ) : intakeQueueRows.length === 0 ? (
            <EmptyState
              title={queuePage > 1 ? 'No tickets on this page' : 'No tickets in this queue'}
              description={
                queuePage > 1
                  ? 'Return to an earlier page below.'
                  : undefined
              }
              action={
                canIntake && !showForm && queuePage === 1 ? (
                  <Button
                    type="button"
                    variant="primary"
                    className="min-h-11"
                    onClick={() => {
                      resetForm()
                      void navigate('/services/intake/new')
                    }}
                  >
                    New Ticket
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-2.5">
              {intakeQueueRows.map((row) => {
                const isPostWorkStatus =
                  row.status === 'coordinator_reviewed' || row.status === 'work_completed'
                const needsCustomerConfirmation =
                  isPostWorkStatus && row.customer_confirmed_working === false

                return (
                  <div
                    key={row.id}
                    className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-ink">
                          {row.internal_code}
                        </span>
                        <ServiceTypeBadge requestType={row.request_type} />
                        <ServicePriorityPill priority={row.priority} />
                        {needsCustomerConfirmation ? (
                          <StatusPill tone="warning" size="sm">
                            Awaiting customer confirmation
                          </StatusPill>
                        ) : (
                          <ServiceStatusPill status={row.status} />
                        )}
                      </div>
                      <p className="text-sm font-medium text-ink break-words">
                        {formatServiceLocation(row.site_name, row.area_label)} — {row.provider_name}{row.provider_reference && ` · Ref ${row.provider_reference}`}
                      </p>
                      <p className="text-xs text-muted flex flex-wrap gap-x-4 gap-y-1">
                        {row.provider_received_at && (
                          <span>Received: <ServiceTimestamp value={row.provider_received_at} /></span>
                        )}
                        {row.provider_deadline_at && (
                          <span>
                            Target: <ServiceTimestamp value={row.provider_deadline_at} />
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {row.status === 'draft' && canIntake && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setShowForm(true)
                            setSearchParams({ draft: row.id })
                          }}
                        >
                          Resume Draft
                        </Button>
                      )}
                      <Link
                        to={`/services/requests/${row.id}?from=${encodeURIComponent(location.pathname + location.search)}`}
                      >
                        <Button
                          type="button"
                          variant={
                            isPostWorkStatus || row.status === 'reported_to_provider'
                              ? 'primary'
                              : 'secondary'
                          }
                          size="sm"
                          leftIcon={
                            isPostWorkStatus ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : undefined
                          }
                        >
                          {needsCustomerConfirmation
                            ? 'Confirm customer service'
                            : isPostWorkStatus
                              ? 'Report to Provider'
                              : row.status === 'reported_to_provider'
                                ? 'Record Confirmation'
                                : 'Open Ticket'}
                        </Button>
                      </Link>
                    </div>
                  </div>
                )
              })}
              <ServicePaginationBar
                page={queuePage}
                pageSize={INTAKE_PAGE_SIZE}
                totalCount={totalQueueCount}
                onPageChange={updateQueuePage}
                label="Intake queue pagination"
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
