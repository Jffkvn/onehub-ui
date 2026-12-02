import { useId, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Textarea } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { useReviewEarlyDeparture, type EarlyDepartureDecision } from '../api/attendance'
import { formatMinutesDuration } from '../lib/zonedTime'
import type { RegisterRow } from '../schemas/attendance'

const decisions = {
  approved: {
    label: 'Mark as approved',
    description: 'Record permission given before or after the departure. This closes the early departure review and counts the day as normal attendance.',
  },
  follow_up: {
    label: 'Needs follow-up',
    description: 'Keep the review open while you find out what happened.',
  },
  without_permission: {
    label: 'Left without permission',
    description: 'Use this after checking that the employee left without permission and there was no accepted reason.',
  },
  escalate: {
    label: 'Escalate to HR',
    description: 'Use this when the case needs a decision outside your authority. HR will receive an alert linking to this record.',
  },
} satisfies Record<EarlyDepartureDecision, { label: string; description: string }>

export function EarlyDepartureReview({
  row,
  onReviewCorrection,
}: {
  row: RegisterRow
  onReviewCorrection?: () => void
}) {
  const formId = useId()
  const { toast } = useToast()
  const reviewMutation = useReviewEarlyDeparture()
  const [draft, setDraft] = useState<{ decision: EarlyDepartureDecision; version: number } | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const review = row.early_departure_review
  const dayId = row.attendance_day_id
  const clockOutAt = row.clock_out_at

  if (!review || !dayId || !clockOutAt) return null

  function startDecision(decision: EarlyDepartureDecision, version: number) {
    setError('')
    setNote('')
    setDraft({ decision, version })
  }

  const decision = draft && decisions[draft.decision]
  const noteRequired = draft?.decision === 'without_permission' || draft?.decision === 'escalate'
  const approved = review.status === 'approved'
  const canSave = (!noteRequired || note.trim().length >= 3) && !reviewMutation.isPending

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!dayId || !clockOutAt || !draft || !canSave) return
    setError('')
    try {
      await reviewMutation.mutateAsync({
        dayId, clockOutAt, version: draft.version, decision: draft.decision, note: note.trim() || null,
      })
      setDraft(null)
      toast(draft.decision === 'escalate' ? 'Sent to HR for review' : 'Early departure review saved', { tone: 'success' })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the decision.')
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-ink">
        {approved ? 'Early departure approved' : decisions[review.status].label}
      </p>
      {!approved && row.early_departure_minutes && (
        <p>Clocked out {formatMinutesDuration(row.early_departure_minutes)} before the shift ended.</p>
      )}
      {review.note && <p className="break-words">{review.note}</p>}
      {review.escalated && (
        <p className="break-words">
          <span className="font-semibold">Sent to HR.</span> {review.escalation_note}
        </p>
      )}
      {!approved && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => startDecision('approved', review.version)}>{decisions.approved.label}</Button>
            <Button size="sm" variant="outline" onClick={() => startDecision('follow_up', review.version)}>{decisions.follow_up.label}</Button>
            <Button size="sm" variant="outline" onClick={() => startDecision('without_permission', review.version)}>
              {decisions.without_permission.label}
            </Button>
            {review.can_escalate && (
              <Button size="sm" variant="outline" onClick={() => startDecision('escalate', review.version)}>{decisions.escalate.label}</Button>
            )}
          </div>
          <details className="border-t border-line pt-2">
            <summary className="cursor-pointer font-medium text-ink">Clocked out by mistake?</summary>
            {onReviewCorrection ? (
              <Button size="sm" variant="outline" className="mt-2" onClick={onReviewCorrection}>Review time correction</Button>
            ) : (
              <p className="mt-2">The employee can request a correction with their actual finish time in My Attendance.</p>
            )}
          </details>
        </>
      )}

      {draft && decision && (
        <Dialog
          open
          title={decision.label}
          description={decision.description}
          onOpenChange={(open) => { if (!open && !reviewMutation.isPending) setDraft(null) }}
          footer={(
            <>
              <Button type="button" variant="outline" disabled={reviewMutation.isPending} onClick={() => setDraft(null)}>Cancel</Button>
              <Button type="submit" form={formId} disabled={!canSave} loading={reviewMutation.isPending}>Save decision</Button>
            </>
          )}
        >
          <form id={formId} className="space-y-2" onSubmit={(event) => { void save(event) }}>
            <label htmlFor={`${formId}-note`} className="block text-xs font-semibold text-ink">
              {noteRequired ? 'Review note' : 'Review note (optional)'}
            </label>
            <Textarea
              id={`${formId}-note`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              required={noteRequired}
              maxLength={1000}
              rows={3}
              placeholder="Record the decision without private personal details."
            />
            {error && <p role="alert" className="text-rose">{error}</p>}
          </form>
        </Dialog>
      )}
    </div>
  )
}
