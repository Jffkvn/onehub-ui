import { useId, useState, type FormEvent } from 'react'
import { Bike, Pencil, Plus } from 'lucide-react'
import { PageHeader } from '@/components/patterns/PageHeader'
import { EmptyState } from '@/components/patterns/EmptyState'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FieldError, FormGroup, Input, Textarea } from '@/components/ui/Input'
import { Skeleton } from '@/components/ui/Skeleton'
import { StatusPill } from '@/components/ui/StatusPill'
import { useToast } from '@/components/ui/Toast'
import { useAuth, useHasPermission } from '@/modules/auth/AuthProvider'
import {
  useMotorbikeRecipients,
  useRequestMotorbike,
  useResolveMotorbikeRequest,
  useSaveServiceMotorbike,
  useServiceMotorbikeRequests,
  useServiceMotorbikes,
} from '../api/services'
import { MotorbikeActionDialog, MotorbikeActions } from '../components/MotorbikeActions'
import { PendingServiceOperationsBanner } from '../components/ServiceBadges'
import { extractErrorMessage } from '../lib/pendingOperations'
import {
  motorbikeConditionSchema,
  motorbikeParkingSchema,
  type Motorbike,
  type MotorbikeRequest,
} from '../schemas/motorbikes'

const parkingLabels = {
  unconfirmed: 'Parking unconfirmed',
  workplace: 'Parked at workplace',
  overnight: 'Kept overnight',
  in_field: 'In the field',
}

const conditionLabels = {
  unassessed: 'Condition unconfirmed',
  good: 'Good',
  needs_attention: 'Needs attention',
  out_of_service: 'Out of service',
}

const availabilityLabels = {
  available: { label: 'Available', tone: 'success' },
  assigned: { label: 'Assigned', tone: 'info' },
  unavailable: { label: 'Unavailable', tone: 'danger' },
  check_condition: { label: 'Check condition', tone: 'warning' },
  check_location: { label: 'Check location', tone: 'warning' },
} as const

const displayDate = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Africa/Kampala',
})

const selectClasses = 'h-11 w-full rounded-md border border-line bg-surface px-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-emerald sm:text-sm'

function MotorbikeForm({ bike, onClose }: { bike: Motorbike | null; onClose: () => void }) {
  const formId = useId()
  const { toast } = useToast()
  const save = useSaveServiceMotorbike()
  const recipients = useMotorbikeRecipients(!bike)
  const technicians = recipients.data ?? []
  const [parking, setParking] = useState(bike?.parking ?? 'workplace')
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value = (key: string) => {
      const field = data.get(key)
      return typeof field === 'string' ? field.trim() : ''
    }
    setError('')
    try {
      await save.mutateAsync({
        bike,
        details: {
          number_plate: value('plate'),
          make_model: value('model') || null,
          chassis_number: value('chassis') || null,
          holder_profile_id: bike ? bike.holder_profile_id : value('holder') || null,
          parking: bike?.parking ?? parking,
          parking_site: bike ? bike.parking_site : value('workplace') || null,
          condition: motorbikeConditionSchema.parse(value('condition')),
          condition_note: value('note') || null,
        },
      })
      toast('Motorbike saved', { tone: 'success' })
      onClose()
    } catch (cause) {
      setError(extractErrorMessage(cause))
    }
  }

  return (
    <Dialog
      open
      title={bike ? `Edit ${bike.number_plate}` : 'Add motorbike'}
      description="Record the bike’s current assignment and condition."
      hasUnsavedChanges={dirty && !save.isPending}
      onOpenChange={(open) => { if (!open && !save.isPending) onClose() }}
      footer={<>
        {error && <FieldError className="w-full" error={error} />}
        <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
        <Button form={formId} type="submit" loading={save.isPending}>Save motorbike</Button>
      </>}
    >
      <form id={formId} className="space-y-4" onChange={() => setDirty(true)} onSubmit={(event) => void submit(event)}>
        <fieldset disabled={save.isPending} className="grid min-w-0 gap-3 sm:grid-cols-2">
          <FormGroup label="Number plate" required htmlFor={`${formId}-plate`}>
            <Input id={`${formId}-plate`} name="plate" required minLength={3} maxLength={20} defaultValue={bike?.number_plate} autoCapitalize="characters" className="h-11 text-base uppercase sm:text-sm" />
          </FormGroup>
          <FormGroup label="Make and model" htmlFor={`${formId}-model`}>
            <Input id={`${formId}-model`} name="model" maxLength={80} defaultValue={bike?.make_model ?? ''} className="h-11 text-base sm:text-sm" />
          </FormGroup>
          <FormGroup label="Chassis number" htmlFor={`${formId}-chassis`}>
            <Input id={`${formId}-chassis`} name="chassis" maxLength={40} defaultValue={bike?.chassis_number ?? ''} className="h-11 text-base sm:text-sm" />
          </FormGroup>
          {!bike && <>
          <FormGroup label="Current holder" htmlFor={`${formId}-holder`}>
            <select id={`${formId}-holder`} name="holder" className={selectClasses} defaultValue="">
              <option value="">Unassigned (Warehouse pool)</option>
              {technicians.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {recipients.isLoading && <p className="text-xs text-soft">Loading technicians…</p>}
            {recipients.isError && (
              <Button type="button" size="sm" variant="outline" onClick={() => void recipients.refetch()}>Retry technician list</Button>
            )}
          </FormGroup>
          <FormGroup label="Parking" htmlFor={`${formId}-parking`}>
            <select id={`${formId}-parking`} className={selectClasses} value={parking}
              onChange={(event) => setParking(motorbikeParkingSchema.parse(event.target.value))}>
              {Object.entries(parkingLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </FormGroup>
          {parking === 'workplace' && (
            <FormGroup label="Workplace or depot" htmlFor={`${formId}-workplace`}>
              <Input id={`${formId}-workplace`} name="workplace" maxLength={100} defaultValue="" className="h-11 text-base sm:text-sm" />
            </FormGroup>
          )}
          </>}
          <FormGroup label="Condition" htmlFor={`${formId}-condition`}>
            <select id={`${formId}-condition`} name="condition" className={selectClasses} defaultValue={bike?.condition ?? 'unassessed'}>
              {Object.entries(conditionLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </FormGroup>
          <FormGroup label="Condition note" htmlFor={`${formId}-note`} className="sm:col-span-2">
            <Textarea id={`${formId}-note`} name="note" maxLength={500} rows={2} defaultValue={bike?.condition_note ?? ''} className="text-base sm:text-sm" />
          </FormGroup>
        </fieldset>
      </form>
    </Dialog>
  )
}

function RequestMotorbikeDialog({ onClose }: { onClose: () => void }) {
  const id = useId()
  const { toast } = useToast()
  const requestBike = useRequestMotorbike()
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    try {
      await requestBike.mutateAsync({ note: note.trim() || null })
      toast('Motorbike request sent to Warehouse', { tone: 'success' })
      onClose()
    } catch (cause) {
      setError(extractErrorMessage(cause))
    }
  }

  return (
    <Dialog
      open
      title="Request a motorbike"
      description="Warehouse will assign an available bike and send it for your confirmation."
      onOpenChange={(open) => { if (!open && !requestBike.isPending) onClose() }}
      footer={<>
        {error && <FieldError className="w-full" error={error} />}
        <Button type="button" variant="outline" disabled={requestBike.isPending} onClick={onClose}>Cancel</Button>
        <Button form={id} type="submit" loading={requestBike.isPending}>Submit request</Button>
      </>}
    >
      <form id={id} className="space-y-3" onSubmit={(event) => void submit(event)}>
        <FormGroup label="Note for Warehouse (optional)" htmlFor={`${id}-note`}>
          <Textarea
            id={`${id}-note`}
            rows={3}
            maxLength={500}
            value={note}
            placeholder="e.g. Fixed Internet installations in Kololo"
            onChange={(event) => setNote(event.target.value)}
            className="text-base sm:text-sm"
          />
        </FormGroup>
      </form>
    </Dialog>
  )
}

function DeclineRequestDialog({ req, onClose }: { req: MotorbikeRequest; onClose: () => void }) {
  const id = useId()
  const { toast } = useToast()
  const resolve = useResolveMotorbikeRequest()
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    try {
      await resolve.mutateAsync({ requestId: req.id, action: 'decline', note: note.trim() || null })
      toast('Motorbike request declined', { tone: 'success' })
      onClose()
    } catch (cause) {
      setError(extractErrorMessage(cause))
    }
  }

  return (
    <Dialog
      open
      title={`Decline ${req.technician_name}'s request`}
      description="Optionally share a short reason with the technician."
      onOpenChange={(open) => { if (!open && !resolve.isPending) onClose() }}
      footer={<>
        {error && <FieldError className="w-full" error={error} />}
        <Button type="button" variant="outline" disabled={resolve.isPending} onClick={onClose}>Cancel</Button>
        <Button form={id} type="submit" loading={resolve.isPending}>Decline request</Button>
      </>}
    >
      <form id={id} className="space-y-3" onSubmit={(event) => void submit(event)}>
        <FormGroup label="Reason (optional)" htmlFor={`${id}-reason`}>
          <Textarea
            id={`${id}-reason`}
            rows={2}
            maxLength={500}
            value={note}
            placeholder="e.g. No bikes currently available in pool"
            onChange={(event) => setNote(event.target.value)}
            className="text-base sm:text-sm"
          />
        </FormGroup>
      </form>
    </Dialog>
  )
}

function PickBikeForRequestDialog({
  req,
  poolBikes,
  onSelect,
  onRegisterNew,
  onClose,
}: {
  req: MotorbikeRequest
  poolBikes: Motorbike[]
  onSelect: (bike: Motorbike) => void
  onRegisterNew: () => void
  onClose: () => void
}) {
  const id = useId()
  const [selectedId, setSelectedId] = useState(poolBikes[0]?.id ?? '')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const match = poolBikes.find((b) => b.id === selectedId)
    if (match) onSelect(match)
  }

  return (
    <Dialog
      open
      title={`Assign motorbike to ${req.technician_name}`}
      description="Choose an available Warehouse pool motorbike to inspect and hand over."
      onOpenChange={(open) => { if (!open) onClose() }}
      footer={<>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        {poolBikes.length === 0 ? (
          <Button type="button" onClick={() => { onClose(); onRegisterNew() }}>Add motorbike</Button>
        ) : (
          <Button form={id} type="submit" disabled={!selectedId}>Continue to handover</Button>
        )}
      </>}
    >
      {poolBikes.length === 0 ? (
        <p className="text-sm text-soft">
          No unassigned operational motorbikes are currently in the Warehouse pool. Register a motorbike first or wait for a return.
        </p>
      ) : (
        <form id={id} className="space-y-3" onSubmit={submit}>
          <FormGroup label="Available pool motorbike" htmlFor={`${id}-bike`} required>
            <select
              id={`${id}-bike`}
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              className={selectClasses}
            >
              {poolBikes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.number_plate}{b.make_model ? ` · ${b.make_model}` : ''}{b.parking_site ? ` (${b.parking_site})` : ''}
                </option>
              ))}
            </select>
          </FormGroup>
        </form>
      )}
    </Dialog>
  )
}

export function ServiceMotorbikesPage() {
  const canManage = useHasPermission('inventory.issue')
  const canReadAll = useHasPermission('inventory.issue')
    || useHasPermission('inventory.read')
    || useHasPermission('service_requests.read')
  const canWork = useHasPermission('service_visits.work_assigned')
  const auth = useAuth()
  const actor = auth.access?.profile?.id ?? auth.session?.userId ?? null
  const { toast } = useToast()
  const register = useServiceMotorbikes()
  const requestsQuery = useServiceMotorbikeRequests(canReadAll || canWork)
  const resolveRequest = useResolveMotorbikeRequest()

  const [editing, setEditing] = useState<Motorbike | null>()
  const [requestOpen, setRequestOpen] = useState(false)
  const [declining, setDeclining] = useState<MotorbikeRequest | null>(null)
  const [pickingFor, setPickingFor] = useState<MotorbikeRequest | null>(null)
  const [fulfillingHandover, setFulfillingHandover] = useState<{ req: MotorbikeRequest; bike: Motorbike } | null>(null)

  const bikes = register.data ?? []
  const requests = requestsQuery.data ?? []
  const openRequests = requests.filter((r) => r.status === 'requested')
  const myOpenRequest = actor ? requests.find((r) => r.technician_id === actor && r.status === 'requested') : undefined
  const myLastRequest = actor ? requests.find((r) => r.technician_id === actor && r.status !== 'requested') : undefined
  const holdsBike = Boolean(actor && bikes.some((b) => b.holder_profile_id === actor))
  const hasIncomingHandover = Boolean(actor && bikes.some((b) => b.pending_handover?.to_profile_id === actor))
  const canRequestBike = Boolean(canWork && !canManage && actor && !holdsBike && !hasIncomingHandover && !myOpenRequest)
  const poolBikes = bikes.filter((b) => !b.holder_profile_id && !b.pending_handover && b.condition !== 'out_of_service')

  async function cancelMyRequest(req: MotorbikeRequest) {
    try {
      await resolveRequest.mutateAsync({ requestId: req.id, action: 'cancel' })
      toast('Motorbike request cancelled', { tone: 'success' })
    } catch (cause) {
      toast(extractErrorMessage(cause), { tone: 'danger' })
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Warehouse"
        title={canReadAll ? 'Motorbikes' : 'My Motorbike'}
        actions={<>
          {canManage && (
            <Button leftIcon={<Plus className="h-4 w-4" />} className="min-h-11" onClick={() => setEditing(null)}>
              Add motorbike
            </Button>
          )}
          {canRequestBike && (
            <Button leftIcon={<Plus className="h-4 w-4" />} className="min-h-11" onClick={() => setRequestOpen(true)}>
              Request motorbike
            </Button>
          )}
        </>}
      />
      <PendingServiceOperationsBanner intentPrefix="motorbike:" />

      {myOpenRequest && (
        <section aria-label="My motorbike request" className="rounded-lg border border-line bg-surface p-4 shadow-xs sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold text-ink">Motorbike request</h2>
                <StatusPill tone="warning">Pending Warehouse</StatusPill>
              </div>
              <p className="text-xs text-soft">Submitted {displayDate.format(new Date(myOpenRequest.requested_at))}</p>
              {myOpenRequest.note && <p className="text-sm text-ink">{myOpenRequest.note}</p>}
            </div>
            <Button
              size="sm"
              variant="outline"
              loading={resolveRequest.isPending}
              onClick={() => void cancelMyRequest(myOpenRequest)}
            >
              Cancel request
            </Button>
          </div>
        </section>
      )}

      {!canReadAll && !holdsBike && !hasIncomingHandover && !myOpenRequest && myLastRequest?.status === 'declined' && (
        <section className="rounded-lg border border-line bg-canvas p-4 text-sm text-soft">
          <p className="font-medium text-ink">Previous motorbike request declined</p>
          {myLastRequest.decision_note && <p className="mt-1">{myLastRequest.decision_note}</p>}
        </section>
      )}

      {canReadAll && openRequests.length > 0 && (
        <section aria-label="Motorbike requests" className="space-y-3 rounded-lg border border-line bg-surface p-4 shadow-xs sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-ink">Motorbike requests</h2>
            <StatusPill tone="warning">{openRequests.length} open</StatusPill>
          </div>
          <ul className="divide-y divide-line">
            {openRequests.map((req) => (
              <li key={req.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-ink">{req.technician_name}</p>
                  <p className="text-xs text-soft">{displayDate.format(new Date(req.requested_at))}</p>
                  {req.note && <p className="break-words text-sm text-soft">{req.note}</p>}
                </div>
                {canManage && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => setPickingFor(req)}>Assign & hand over</Button>
                    <Button size="sm" variant="outline" onClick={() => setDeclining(req)}>Decline</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {register.isLoading ? <Skeleton shape="kpi" /> : register.isError ? (
        <EmptyState title="Couldn’t load motorbikes" action={
          <Button variant="outline" onClick={() => void register.refetch()}>Retry</Button>
        } />
      ) : bikes.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface p-6">
          <EmptyState
            icon={<Bike className="h-6 w-6" />}
            title={canReadAll ? 'No motorbikes registered' : 'No motorbike assigned'}
            description={
              canReadAll
                ? 'Register motorbikes in Warehouse so they can be issued to Fixed Internet technicians.'
                : 'Use Request motorbike above when you need a bike from Warehouse.'
            }
          />
        </div>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {bikes.map((bike) => {
            const { label, tone } = bike.pending_handover && bike.availability !== 'unavailable'
              ? { label: 'Handover pending', tone: 'warning' as const }
              : availabilityLabels[bike.availability]
            return (
              <li key={bike.id} className="min-w-0 space-y-4 rounded-lg border border-line bg-surface p-4 shadow-xs sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold text-ink">{bike.number_plate}</h2>
                    {bike.make_model && <p className="text-sm text-soft">{bike.make_model}</p>}
                  </div>
                  <StatusPill tone={tone}>{label}</StatusPill>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-3">
                  <div className="min-w-0">
                    <dt className="text-xs font-medium text-soft">Current holder</dt>
                    <dd className="break-words text-sm font-semibold text-ink">{bike.holder_name ?? 'Unassigned'}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium text-soft">Parking</dt>
                    <dd className="break-words text-sm font-semibold text-ink">{parkingLabels[bike.parking]}</dd>
                    {bike.parking_site && <dd className="break-words text-xs text-soft">{bike.parking_site}</dd>}
                  </div>
                  {bike.odometer_km != null && <div>
                    <dt className="text-xs font-medium text-soft">Last odometer</dt>
                    <dd className="text-sm font-semibold text-ink">{bike.odometer_km.toLocaleString()} km</dd>
                  </div>}
                  {bike.missing_kit.length > 0 && <div>
                    <dt className="text-xs font-medium text-soft">Missing kit</dt>
                    <dd className="text-sm font-semibold capitalize text-ink">{bike.missing_kit.join(', ')}</dd>
                  </div>}
                  <div className="col-span-2 min-w-0">
                    <dt className="text-xs font-medium text-soft">Condition</dt>
                    <dd className="text-sm font-semibold text-ink">{conditionLabels[bike.condition]}</dd>
                    {bike.condition_note && <dd className="break-words text-sm text-soft">{bike.condition_note}</dd>}
                  </div>
                </dl>
                <MotorbikeActions bike={bike} actor={actor} canManage={canManage} canWork={canWork} />
                {canManage && (
                  <Button variant="outline" className="min-h-10" leftIcon={<Pencil className="h-4 w-4" />}
                    aria-label={`Edit ${bike.number_plate}`} onClick={() => setEditing(bike)}>Edit</Button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {canManage && editing !== undefined && <MotorbikeForm bike={editing} onClose={() => setEditing(undefined)} />}
      {requestOpen && <RequestMotorbikeDialog onClose={() => setRequestOpen(false)} />}
      {declining && <DeclineRequestDialog req={declining} onClose={() => setDeclining(null)} />}
      {pickingFor && (
        <PickBikeForRequestDialog
          req={pickingFor}
          poolBikes={poolBikes}
          onRegisterNew={() => setEditing(null)}
          onSelect={(bike) => {
            const req = pickingFor
            setPickingFor(null)
            setFulfillingHandover({ req, bike })
          }}
          onClose={() => setPickingFor(null)}
        />
      )}
      {fulfillingHandover && actor && (
        <MotorbikeActionDialog
          bike={fulfillingHandover.bike}
          action="offer"
          actor={actor}
          lockedRecipient={{ id: fulfillingHandover.req.technician_id, name: fulfillingHandover.req.technician_name }}
          fulfillRequestId={fulfillingHandover.req.id}
          onClose={() => setFulfillingHandover(null)}
        />
      )}
    </div>
  )
}
