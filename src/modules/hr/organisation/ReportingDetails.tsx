import { useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { useOrganisationChanges, useSaveReportingLine, type OrganisationPerson } from './api'

const dateFormat = new Intl.DateTimeFormat('en-UG', {
  timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short',
})

function reportingLabel(topLevel: boolean, manager?: string | null) {
  if (topLevel) return 'Executive leadership'
  return manager ?? 'Needs a reporting line'
}

function EditReportingLine({
  person, employees, onReload, onSaved,
}: {
  person: OrganisationPerson
  employees: OrganisationPerson[]
  onReload: () => Promise<unknown>
  onSaved: () => void
}) {
  const fieldId = useId()
  const [original] = useState(person.is_top_level ? 'top-level' : person.manager_id ?? '')
  const [openedVersion] = useState(person.version)
  const [target, setTarget] = useState(employees.some((employee) => employee.id === original) || person.is_top_level ? original : '')
  const [reason, setReason] = useState('')
  const [reloading, setReloading] = useState(false)
  const [reloadFailed, setReloadFailed] = useState(false)
  const save = useSaveReportingLine()
  const code = save.error && 'code' in save.error ? save.error.code : null
  const stale = code === '40001' || person.version !== openedVersion
  const validReason = reason.trim().length >= 3
  const candidates = employees
    .filter((employee) => employee.id !== person.id)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))

  async function reload() {
    setReloading(true)
    setReloadFailed(false)
    try {
      await onReload()
    } catch {
      setReloadFailed(true)
    } finally {
      setReloading(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (save.isPending || reloading || stale || target === original || !validReason) return
    try {
      await save.mutateAsync({
        p_employee_id: person.id,
        p_manager_id: target === 'top-level' ? null : target || null,
        p_is_top_level: target === 'top-level',
        p_expected_version: openedVersion,
        p_reason: reason.trim(),
      })
      onSaved()
    } catch {
      // The mutation state renders validation and reload feedback.
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-3 rounded-lg border border-line p-3">
      <h3 className="font-semibold text-ink">Change reporting line</h3>
      <label htmlFor={fieldId} className="block text-sm text-ink">New manager</label>
      <select id={fieldId} value={target} onChange={(event) => setTarget(event.target.value)}
        disabled={save.isPending || reloading || stale} className="min-h-10 w-full rounded-md border border-line bg-surface px-2 text-sm text-ink">
        <option value="">Needs a reporting line</option>
        <option value="top-level">Executive leadership</option>
        {candidates.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {[candidate.name, candidate.title, candidate.department].filter(Boolean).join(' · ')}
          </option>
        ))}
      </select>
      <label className="block space-y-1 text-sm text-ink">
        <span>Reason for change</span>
        <textarea required minLength={3} maxLength={500} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} disabled={save.isPending || reloading || stale}
          className="w-full rounded-md border border-line bg-surface p-2 text-sm text-ink" />
      </label>
      {!save.isPending && (save.isError || stale || reloadFailed) && (
        <div role="alert" className="space-y-2 text-sm text-rose">
          <p>{reloadFailed ? 'Could not reload the reporting line. Try again.' : stale ? 'This reporting line changed since you opened it. Load the latest version before editing.' :
            code === '23514' ? 'Choose an active employee and a manager that does not create a reporting loop.' :
              'Could not save the reporting line. Check the latest version and try again.'}</p>
          <Button type="button" variant="outline" disabled={reloading} onClick={() => void reload()}>
            {reloading ? 'Reloading…' : 'Reload reporting line'}
          </Button>
        </div>
      )}
      <Button type="submit" disabled={save.isPending || reloading || stale || target === original || !validReason}>
        {save.isPending ? 'Saving…' : 'Save reporting line'}
      </Button>
    </form>
  )
}

export function ReportingDetails({
  person, employees, canEdit, onClose, onRestoreFocus, onReload,
}: {
  person: OrganisationPerson
  employees: OrganisationPerson[]
  canEdit: boolean
  onClose: () => void
  onRestoreFocus: (event: Event) => void
  onReload: () => Promise<unknown>
}) {
  const [saved, setSaved] = useState(false)
  const [editorRevision, setEditorRevision] = useState(0)
  const history = useOrganisationChanges(person.id, canEdit)
  const manager = employees.find((employee) => employee.id === person.manager_id)

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }} onCloseAutoFocus={onRestoreFocus} title={person.name}
      description={[person.title, person.department].filter(Boolean).join(' · ') || 'Reporting details'}>
      <div className="space-y-4">
        <dl className="text-sm">
          <dt className="font-medium text-ink">Reports to</dt>
          <dd className="text-soft">{reportingLabel(person.is_top_level, manager?.name)}</dd>
        </dl>
        {canEdit && <>
          {saved && <p role="status" className="text-sm text-emerald-600">Reporting line saved.</p>}
          <EditReportingLine key={editorRevision} person={person} employees={employees}
            onSaved={() => {
              setSaved(true)
              setEditorRevision((revision) => revision + 1)
            }}
            onReload={async () => {
              await onReload()
              setSaved(false)
              setEditorRevision((revision) => revision + 1)
            }} />
          <section aria-labelledby="reporting-history-heading" className="space-y-2">
            <h3 id="reporting-history-heading" className="font-semibold text-ink">Change history</h3>
            {history.isPending && <p role="status" className="text-sm text-soft">Loading history…</p>}
            {history.isError && <p role="alert" className="text-sm text-rose">Could not load change history. <button className="underline" onClick={() => void history.refetch()}>Retry</button></p>}
            {history.data?.length === 0 && <p className="text-sm text-soft">No reporting changes recorded.</p>}
            {!!history.data?.length && (
              <ul className="space-y-2">
                {history.data.map((entry) => (
                  <li key={entry.id} className="rounded-md border border-line p-3 text-sm">
                    <p className="font-medium text-ink">{entry.actor_name ?? 'HR administrator'} · {dateFormat.format(new Date(entry.changed_at))}</p>
                    <p className="text-soft">{reportingLabel(entry.previous_top_level, entry.previous_manager_name)} → {reportingLabel(entry.is_top_level, entry.manager_name)}</p>
                    <p className="break-words text-soft">{entry.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>}
      </div>
    </Dialog>
  )
}
