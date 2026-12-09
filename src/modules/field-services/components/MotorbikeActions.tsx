import { useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FieldError, FormGroup, Input, Textarea } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { useMotorbikeEvidence, useMotorbikeRecipients, useServiceMotorbikeAction, type MotorbikeAction } from '../api/services'
import { extractErrorMessage } from '../lib/pendingOperations'
import { motorbikeKit, motorbikePhotoAngles, type Motorbike, type MotorbikeCapture } from '../schemas/motorbikes'
import { LiveMotorbikeCamera } from './LiveMotorbikeCamera'

type MotorbikeDialogAction = MotorbikeAction | 'return'

const labels = {
  offer: { title: 'Hand over motorbike', submit: 'Send handover', saved: 'Handover sent for confirmation' },
  return: { title: 'Return to pool', submit: 'Request return', saved: 'Return sent to Warehouse for confirmation' },
  accept: { title: 'Accept motorbike', submit: 'Confirm receipt', saved: 'Receipt confirmed' },
  decline: { title: 'Decline handover', submit: 'Decline handover', saved: 'Handover declined' },
  cancel: { title: 'Cancel handover', submit: 'Cancel handover', saved: 'Handover cancelled' },
  park: { title: 'Record parking', submit: 'Save parking', saved: 'Parking recorded' },
} as const

const selectClass = 'h-11 w-full rounded-md border border-line bg-surface px-3 text-base text-ink sm:text-sm'
const damagePhotoAngle = ['damage'] as const
const conditionLabels = { unassessed: 'Not checked', good: 'Good', needs_attention: 'Needs attention', out_of_service: 'Out of service' }
const kitLabels = { keys: 'Keys', helmet: 'Helmet', lock: 'Lock', carrier: 'Carrier (if fitted)' }

export function MotorbikeActionDialog({
  bike, action, actor, lockedRecipient, fulfillRequestId, onClose,
}: {
  bike: Motorbike
  action: MotorbikeDialogAction
  actor: string
  lockedRecipient?: { id: string; name: string }
  fulfillRequestId?: string
  onClose: () => void
}) {
  const id = useId()
  const { toast } = useToast()
  const mutate = useServiceMotorbikeAction()
  const recipients = useMotorbikeRecipients(action === 'offer' && !lockedRecipient)
  const evidence = useMotorbikeEvidence()
  const [parking, setParking] = useState(bike.parking === 'overnight' ? 'overnight' : 'workplace')
  const [reading, setReading] = useState('')
  const [damage, setDamage] = useState(false)
  const [photos, setPhotos] = useState<File[]>([])
  const [captureId, setCaptureId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const uploadedAngles = useRef(new Set<string>())
  const uploaded = useRef<{ file: File; path: string } | null>(null)
  const incoming = bike.pending_handover
  const lowerReading = reading !== '' && bike.odometer_km != null && Number(reading) < bike.odometer_km
  const copy = labels[action]
  const captureAction = action === 'park' ? 'park' : action === 'offer' || action === 'return' ? 'offer' : null
  const captureReady = Boolean(captureId && photos.length === motorbikePhotoAngles.length)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const value = (name: string) => {
      const field = data.get(name)
      return typeof field === 'string' ? field.trim() : ''
    }
    setError('')
    setBusy(true)
    try {
      let details: Record<string, unknown> = {}
      if (action === 'offer') {
        details = {
          to_profile_id: lockedRecipient ? lockedRecipient.id : value('recipient'),
          ...(fulfillRequestId ? { request_id: fulfillRequestId } : {}),
        }
      }
      if (action === 'park') details = { parking, parking_site: value('site') || null }
      if (action === 'cancel' || action === 'decline' || action === 'accept') {
        if (!incoming) throw new Error('This handover is no longer pending.')
        details = { handover_id: incoming.id }
      }
      if (captureAction) {
        if (!captureId || !captureReady) throw new Error('Take all four bike photos before saving.')
        for (const photo of photos) {
          if (uploadedAngles.current.has(photo.name)) continue
          await evidence.uploadCondition(captureId, photo)
          uploadedAngles.current.add(photo.name)
        }
        details = { ...details, condition_capture_id: captureId, condition: value('condition'), condition_note: value('note') || null }
      }
      if (action === 'accept' && incoming) {
        let photoPath: string | null = null
        if (damage) {
          const [file] = photos
          if (!file) throw new Error('Take a photo of the new visible damage.')
          if (uploaded.current?.file !== file) {
            uploaded.current = { file, path: await evidence.upload(incoming.id, file) }
          }
          photoPath = uploaded.current.path
        }
        details = {
          ...details,
          odometer_km: Number(reading),
          odometer_note: value('meter-note') || null,
          condition: value('condition'),
          condition_note: value('note') || null,
          condition_checked: data.has('checked'),
          missing_kit: data.getAll('missing'),
          new_visible_damage: damage,
          photo_path: photoPath,
          parking_site: value('site') || null,
        }
      }
      await mutate.mutateAsync({ bikeId: bike.id, action: action === 'return' ? 'offer' : action, details })
      toast(copy.saved, { tone: 'success' })
      onClose()
    } catch (cause) {
      setError(extractErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      title={copy.title}
      description={bike.number_plate}
      onOpenChange={(open) => { if (!open && !busy) onClose() }}
      footer={<>
        {error && <FieldError className="w-full" error={error} />}
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Close</Button>
        <Button type="submit" form={id} loading={busy}
          disabled={Boolean(captureAction && !captureReady || action === 'accept' && damage && !photos.length ||
            action === 'offer' && !lockedRecipient && !recipients.data?.some((p) => p.id !== actor && p.id !== bike.holder_profile_id))}>
          {copy.submit}
        </Button>
      </>}
    >
      <form id={id} onSubmit={(event) => void submit(event)}>
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          {action === 'offer' && (lockedRecipient ? (
            <div className="rounded-md border border-line bg-canvas p-3 text-sm">
              <p className="text-xs font-medium text-soft">Requested by</p>
              <p className="font-semibold text-ink">{lockedRecipient.name}</p>
            </div>
          ) : <>
            <FormGroup label="Recipient" htmlFor={`${id}-recipient`} required>
              <select id={`${id}-recipient`} name="recipient" required defaultValue="" className={selectClass}>
                <option value="">{recipients.isLoading ? 'Loading technicians…' : 'Choose technician'}</option>
                {recipients.data?.filter((p) => p.id !== actor && p.id !== bike.holder_profile_id).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </FormGroup>
            {recipients.isError && <Button type="button" variant="outline" onClick={() => void recipients.refetch()}>Retry technician list</Button>}
          </>)}
          {action === 'return' && <p className="text-sm text-soft">Warehouse will confirm when they receive the bike and keys.</p>}
          {action === 'cancel' && <p className="text-sm text-soft">Withdraw this pending handover.</p>}
          {action === 'decline' && <p className="text-sm text-soft">Decline receipt and leave the bike with its current holder.</p>}
          {action === 'park' && (
            <FormGroup label="Where will the bike stay?" htmlFor={`${id}-parking`}>
              <select id={`${id}-parking`} value={parking} className={selectClass}
                onChange={(event) => setParking(event.target.value === 'overnight' ? 'overnight' : 'workplace')}>
                <option value="workplace">Parked at workplace</option>
                <option value="overnight">Keeping it overnight</option>
              </select>
            </FormGroup>
          )}
          {(action === 'park' && parking === 'workplace' || action === 'accept' && incoming?.to_profile_id === null) && (
            <FormGroup label="Workplace or depot" htmlFor={`${id}-site`}>
              <Input id={`${id}-site`} name="site" maxLength={100} defaultValue={bike.parking_site ?? ''} />
            </FormGroup>
          )}
          {captureAction && <>
            <FormGroup label="Condition" htmlFor={`${id}-condition`} required>
              <select id={`${id}-condition`} name="condition" required className={selectClass}
                defaultValue={bike.condition === 'unassessed' ? '' : bike.condition}>
                <option value="">Choose condition</option>
                <option value="good">Good</option>
                <option value="needs_attention">Needs attention</option>
                <option value="out_of_service">Out of service</option>
              </select>
            </FormGroup>
            <FormGroup label="Condition note" htmlFor={`${id}-note`}>
              <Textarea id={`${id}-note`} name="note" maxLength={500} rows={2} defaultValue={bike.condition_note ?? ''} />
            </FormGroup>
            <LiveMotorbikeCamera angles={motorbikePhotoAngles} files={photos} onChange={setPhotos} onOpen={async () => {
              setCaptureId(await evidence.startCondition(bike.id, captureAction))
              uploadedAngles.current.clear()
              setError('')
            }} />
          </>}
          {action === 'accept' && <>
            <FormGroup label="Odometer (km)" htmlFor={`${id}-meter`} required
              hint={bike.odometer_km == null ? undefined : `Last reading: ${bike.odometer_km.toLocaleString()} km`}>
              <Input id={`${id}-meter`} type="number" required min={0} max={2147483647} step={1}
                value={reading} onChange={(event) => setReading(event.target.value)} />
            </FormGroup>
            {lowerReading && (
              <FormGroup label="Reason for lower reading" htmlFor={`${id}-meter-note`} required>
                <Input id={`${id}-meter-note`} name="meter-note" minLength={3} maxLength={500} required />
              </FormGroup>
            )}
            <FormGroup label="Condition" htmlFor={`${id}-condition`} required>
              <select id={`${id}-condition`} name="condition" required className={selectClass}
                defaultValue={bike.condition === 'unassessed' ? '' : bike.condition}>
                <option value="">Choose condition</option>
                <option value="good">Good</option>
                <option value="needs_attention">Needs attention</option>
                <option value="out_of_service">Out of service</option>
              </select>
            </FormGroup>
            <details className="rounded-md border border-line p-3" open={bike.missing_kit.length > 0 || undefined}>
              <summary className="cursor-pointer font-medium">Check missing kit{bike.missing_kit.length ? ` (${bike.missing_kit.length})` : ''}</summary>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                {motorbikeKit.map((kit) => <label key={kit} className="flex items-center gap-2">
                  <input type="checkbox" name="missing" value={kit} defaultChecked={bike.missing_kit.includes(kit)} /> {kitLabels[kit]}
                </label>)}
              </div>
            </details>
            <label className="flex min-h-9 items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={damage} onChange={(event) => {
                setDamage(event.target.checked)
                setPhotos([])
              }} />
              New visible damage
            </label>
            <FormGroup label="Condition note" htmlFor={`${id}-note`} required={damage}>
              <Textarea id={`${id}-note`} name="note" required={damage} maxLength={500} rows={2}
                defaultValue={bike.condition_note ?? ''} />
            </FormGroup>
            {damage && <LiveMotorbikeCamera angles={damagePhotoAngle} files={photos} onChange={setPhotos} />}
            <label className="flex min-h-9 items-center gap-2 text-sm font-medium">
              <input type="checkbox" name="checked" required /> I checked the bike and kit
            </label>
          </>}
        </fieldset>
      </form>
    </Dialog>
  )
}

const displayDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kampala' })

function ConditionPhotos({ capture }: { capture: MotorbikeCapture }) {
  const evidence = useMotorbikeEvidence()
  const { toast } = useToast()
  return (
    <details className="space-y-1">
      <summary className="cursor-pointer font-medium text-ink">Condition photos · {conditionLabels[capture.condition]}</summary>
      <p className="text-xs text-soft">{displayDate.format(new Date(capture.recorded_at))}</p>
      {capture.condition_note && <p className="break-words text-sm text-soft">{capture.condition_note}</p>}
      <div className="flex flex-wrap gap-1.5">
        {motorbikePhotoAngles.map((angle) => (
          <Button key={angle} type="button" size="sm" variant="outline" aria-label={`View ${angle} photo`} onClick={() => {
            void evidence.open(`${capture.photo_prefix}/${angle}.jpg`, true)
              .catch((error: unknown) => toast(extractErrorMessage(error), { tone: 'danger' }))
          }}><span className="capitalize">{angle}</span></Button>
        ))}
      </div>
    </details>
  )
}

export function MotorbikeActions({ bike, actor, canManage, canWork }: {
  bike: Motorbike; actor: string | null; canManage: boolean; canWork: boolean
}) {
  const [action, setAction] = useState<MotorbikeDialogAction | null>(null)
  const { toast } = useToast()
  const evidence = useMotorbikeEvidence()
  const pending = bike.pending_handover
  const holder = canWork && Boolean(actor && bike.holder_profile_id === actor)
  const canRespond = Boolean(actor && (pending?.to_profile_id === actor && canWork || pending?.to_profile_id === null && canManage))
  const canCancel = canManage || Boolean(canWork && actor && pending && (pending.requested_by === actor || pending.from_profile_id === actor))
  const hasHolder = Boolean(bike.holder_profile_id)

  return (
    <div className="space-y-3">
      {pending && (
        <div className="rounded-md border border-line bg-canvas p-3 text-sm">
          <p className="font-medium text-ink">
            {pending.to_name ? `Awaiting confirmation from ${pending.to_name}` : 'Return awaiting Warehouse confirmation'}
          </p>
          {pending.condition_capture && <ConditionPhotos capture={pending.condition_capture} />}
          {(canRespond || canCancel) && <div className="mt-2 flex flex-wrap gap-2">
            {canRespond && <>
              <Button size="sm" onClick={() => setAction('accept')}>{pending.to_profile_id ? 'Accept bike' : 'Confirm return'}</Button>
              <Button size="sm" variant="outline" onClick={() => setAction('decline')}>Decline</Button>
            </>}
            {canCancel && <Button size="sm" variant="outline" onClick={() => setAction('cancel')}>Cancel handover</Button>}
          </div>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(holder || canManage) && !pending && bike.condition !== 'out_of_service' && (
          <Button size="sm" variant="outline" aria-label={`Hand over ${bike.number_plate}`} onClick={() => setAction('offer')}>Hand over</Button>
        )}
        {(holder || canManage) && hasHolder && <>
          <Button size="sm" variant="outline" onClick={() => setAction('park')}>Record parking</Button>
          {!pending && <Button size="sm" variant="outline" onClick={() => setAction('return')}>Return to pool</Button>}
        </>}
      </div>
      {bike.handover_history.length > 0 && (
        <details className="rounded-md border border-line p-3">
          <summary className="cursor-pointer text-sm font-medium">Handover history</summary>
          <ul className="mt-2 space-y-2">
            {bike.handover_history.map((entry) => (
              <li key={entry.id} className="space-y-1 border-t border-line pt-2 text-sm">
                <p className="font-medium">{entry.from_name ?? 'Pool'} → {entry.to_name ?? 'Pool'}</p>
                <p className="capitalize text-soft">{entry.status} · {displayDate.format(new Date(entry.responded_at ?? entry.requested_at))}
                  {entry.odometer_km == null ? '' : ` · ${entry.odometer_km.toLocaleString()} km`}
                </p>
                {entry.condition_note && <p className="break-words text-soft">{entry.condition_note}</p>}
                {entry.condition_capture && <ConditionPhotos capture={entry.condition_capture} />}
                {entry.photo_path && <Button size="sm" variant="outline" onClick={() => {
                  const path = entry.photo_path
                  if (path) void evidence.open(path).catch((error: unknown) => toast(extractErrorMessage(error), { tone: 'danger' }))
                }}>View photo</Button>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {bike.parking_condition_history.length > 0 && (
        <details className="rounded-md border border-line p-3">
          <summary className="cursor-pointer text-sm font-medium">Parking history</summary>
          <ul className="mt-2 space-y-2">
            {bike.parking_condition_history.map((capture) => (
              <li key={capture.id} className="space-y-1 border-t border-line pt-2 text-sm">
                <p>{capture.parking === 'overnight' ? 'Kept overnight' : 'Parked at workplace'}</p>
                <ConditionPhotos capture={capture} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {action && actor && <MotorbikeActionDialog bike={bike} action={action} actor={actor} onClose={() => setAction(null)} />}
    </div>
  )
}
