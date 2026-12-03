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
import { useDispatchCandidates, useSaveServiceMotorbike, useServiceMotorbikes } from '../api/services'
import { MotorbikeActions } from '../components/MotorbikeActions'
import { PendingServiceOperationsBanner } from '../components/ServiceBadges'
import { extractErrorMessage } from '../lib/pendingOperations'
import { motorbikeConditionSchema, motorbikeParkingSchema, type Motorbike } from '../schemas/motorbikes'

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

const selectClasses = 'h-11 w-full rounded-md border border-line bg-surface px-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-emerald sm:text-sm'

function MotorbikeForm({ bike, onClose }: { bike: Motorbike | null; onClose: () => void }) {
  const formId = useId()
  const { toast } = useToast()
  const save = useSaveServiceMotorbike()
  const candidates = useDispatchCandidates(!bike)
  const technicians = candidates.data?.filter((person) => person.role_keys?.includes('service_technician')) ?? []
  const [parking, setParking] = useState(bike?.parking ?? 'unconfirmed')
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
              <option value="">Unassigned</option>
              {technicians.map((p) => <option key={p.profile_id} value={p.profile_id}>{p.display_name}{p.employee_number ? ` · ${p.employee_number}` : ''}</option>)}
            </select>
            {candidates.isLoading && <p className="text-xs text-soft">Loading technicians…</p>}
            {candidates.isError && (
              <Button type="button" size="sm" variant="outline" onClick={() => void candidates.refetch()}>Retry technician list</Button>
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

export function ServiceMotorbikesPage() {
  const canManage = useHasPermission('service_requests.dispatch')
  const canReadAll = useHasPermission('service_requests.read')
  const canWork = useHasPermission('service_visits.work_assigned')
  const auth = useAuth()
  const actor = auth.access?.profile?.id ?? auth.session?.userId ?? null
  const register = useServiceMotorbikes()
  const [editing, setEditing] = useState<Motorbike | null>()
  const bikes = register.data ?? []

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Fixed Internet" title={canReadAll ? "Motorbikes" : "My Motorbikes"} actions={canManage && (
        <Button leftIcon={<Plus className="h-4 w-4" />} className="min-h-11" onClick={() => setEditing(null)}>
          Add motorbike
        </Button>
      )} />
      <PendingServiceOperationsBanner intentPrefix="motorbike:" />
      {register.isLoading ? <Skeleton shape="kpi" /> : register.isError ? (
        <EmptyState title="Couldn’t load motorbikes" action={
          <Button variant="outline" onClick={() => void register.refetch()}>Retry</Button>
        } />
      ) : bikes.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface p-6">
          <EmptyState icon={<Bike className="h-6 w-6" />} title={canReadAll ? "No motorbikes registered" : "No motorbike assigned"} />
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
                <MotorbikeActions bike={bike} actor={actor} canDispatch={canManage} canWork={canWork} />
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
    </div>
  )
}
