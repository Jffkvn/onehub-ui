import { useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FormGroup, Input } from '@/components/ui/Input'
import { useSetServiceProviderReference } from '../api/services'
import { extractErrorMessage } from '../lib/pendingOperations'
import type { ServiceRequestDetail, ServiceRequestStatus } from '../schemas/services'
import { ServiceTimestamp } from './ServiceBadges'

const stages: Record<ServiceRequestStatus, [string, string]> = {
  draft: ['Draft', 'Service Desk submits the ticket to Dispatch'],
  submitted: ['With Dispatch · Awaiting assignment', 'Dispatch assigns a technician'],
  assigned: ['Assigned · Awaiting visit', 'Technician starts the visit'],
  in_progress: ['Visit in progress', 'Technician submits the visit outcome'],
  follow_up_required: ['Follow-up needed', 'Dispatch coordinates the next visit'],
  work_completed: ['Ready to report to provider', 'Service Desk reports the outcome to the provider'],
  coordinator_reviewed: ['Ready to report to provider', 'Service Desk reports the outcome to the provider'],
  reported_to_provider: ['Awaiting provider confirmation', 'Service Desk records the provider’s confirmation'],
  provider_confirmed: ['Closed · Provider confirmed', 'No further action'],
  cancelled: ['Cancelled', 'No further action'],
}

export const serviceActivity: Record<string, string> = {
  draft_created: 'created the ticket',
  draft_updated: 'updated the draft',
  request_submitted: 'submitted the ticket to Dispatch',
  request_accepted: 'accepted the ticket for dispatch',
  request_cancelled: 'cancelled the ticket',
  crew_assigned: 'assigned a crew',
  crew_reassigned: 'reassigned the job',
  visit_superseded_by_reassignment: 'closed the visit when the job was reassigned',
  assistant_added: 'added an assistant to the crew',
  visit_started: 'started a site visit',
  visit_saved: 'saved the visit details',
  visit_completed: 'completed a visit',
  visit_follow_up_required: 'recorded that a follow-up visit is needed',
  assistant_contribution_logged: 'added notes or evidence to the visit',
  coordinator_approved: 'approved the completed work',
  coordinator_requested_rework: 'asked for more work',
  customer_service_confirmed: 'recorded customer confirmation that service is working',
  reported_to_provider: 'reported the work to the provider',
  provider_confirmed: 'recorded the provider’s confirmation',
  provider_requested_revisit: 'recorded the provider’s request for another visit',
  provider_reference_updated: 'updated the provider reference',
  urgent_flag_raised: 'raised an urgent alert',
  urgent_flag_acknowledged: 'acknowledged an urgent alert',
  urgent_flag_resolved: 'resolved an urgent alert',
}

export function TicketStatus({ ticket }: { ticket: ServiceRequestDetail }) {
  const [defaultStatus, defaultNextAction] = stages[ticket.status]
  const lead = ticket.active_crew.find((member) => member.assignment_role === 'lead')
  const lastEvent = ticket.events.reduce<ServiceRequestDetail['events'][number] | undefined>(
    (latest, event) => !latest || event.occurred_at > latest.occurred_at ? event : latest,
    undefined,
  )
  const latestVisit = ticket.visits.reduce<ServiceRequestDetail['visits'][number] | undefined>(
    (latest, visit) => !latest || visit.visit_number > latest.visit_number ? visit : latest,
    undefined,
  )
  const latestCompletedVisit = ticket.visits
    .filter((visit) => visit.visit_status === 'work_completed')
    .reduce<ServiceRequestDetail['visits'][number] | undefined>(
      (latest, visit) => !latest || visit.visit_number > latest.visit_number ? visit : latest,
      undefined,
    )
  const needsCustomerConfirmation =
    (ticket.status === 'coordinator_reviewed' || ticket.status === 'work_completed') &&
    latestCompletedVisit?.customer_confirmed_working === false
  const status = needsCustomerConfirmation ? 'Awaiting customer confirmation' : defaultStatus
  const nextAction = needsCustomerConfirmation
    ? 'Confirm with the customer that service is working before reporting to the provider'
    : defaultNextAction
  const followUp = ticket.status === 'follow_up_required'
    ? ticket.rework_reason || latestVisit?.follow_up_reason
    : null
  const latestMilestone = ticket.provider_confirmed_at ?? ticket.reported_to_provider_at
    ?? ticket.coordinator_reviewed_at ?? ticket.work_completed_at ?? latestVisit?.arrival_at
    ?? ticket.assigned_at ?? ticket.accepted_at ?? ticket.submitted_at ?? ticket.created_at

  return (
    <section aria-labelledby="ticket-current-status" className="space-y-3 rounded-xl border border-emerald/30 bg-surface p-4 shadow-xs sm:p-5">
      <h2 id="ticket-current-status" className="text-xs font-semibold text-soft">Current status</h2>
      <p className="font-display text-xl font-bold text-ink">{status}</p>
      {followUp && <p className="break-words text-sm text-soft">{followUp}</p>}
      <dl className="grid gap-3 border-t border-line pt-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {lead && (
          <div>
            <dt className="text-xs font-medium text-muted">Assigned technician</dt>
            <dd className="mt-1 break-words font-medium text-ink">{lead.display_name}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs font-medium text-muted">Next step</dt>
          <dd className="mt-1 font-medium text-ink">{nextAction}</dd>
        </div>
        {(lastEvent || latestMilestone) && (
          <div>
            <dt className="text-xs font-medium text-muted">Last activity</dt>
            <dd className="mt-1 break-words text-soft">
              {lastEvent && (
                <span className="block">
                  {lastEvent.actor_name || 'A team member'} {serviceActivity[lastEvent.event_type] ?? 'updated the ticket'}
                </span>
              )}
              <ServiceTimestamp value={lastEvent?.occurred_at ?? latestMilestone} />
            </dd>
          </div>
        )}
      </dl>
      {ticket.viewer_scope === 'full' && ticket.reported_to_provider_at && (
        <p className="text-sm text-soft">
          Reported to {ticket.provider_name} <ServiceTimestamp value={ticket.reported_to_provider_at} />
          {ticket.provider_confirmed_at && (
            <> · Confirmed <ServiceTimestamp value={ticket.provider_confirmed_at} /></>
          )}
        </p>
      )}
    </section>
  )
}

export function TicketProviderReference({ ticket }: { ticket: ServiceRequestDetail }) {
  const saveReference = useSetServiceProviderReference()
  const [draft, setDraft] = useState<{ value: string; version: number } | null>(null)
  const [error, setError] = useState('')
  const formId = useId()

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || saveReference.isPending) return
    setError('')
    try {
      await saveReference.mutateAsync({
        id: ticket.id,
        reference: draft.value.trim() || null,
        expectedVersion: draft.version,
      })
      setDraft(null)
    } catch (cause) {
      const message = extractErrorMessage(cause)
      setError(message.replace(/^PROVIDER_REF_EXISTS:[^:]*:[^:]*:\s*/, ''))
    }
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          setError('')
          setDraft({ value: ticket.provider_reference ?? '', version: ticket.version })
        }}
      >
        {ticket.provider_reference ? 'Edit provider reference' : 'Add provider reference'}
      </Button>
      <Dialog
        open={draft !== null}
        onOpenChange={(open) => { if (!open && !saveReference.isPending) setDraft(null) }}
        title="Provider reference"
        description="Use the ticket number supplied by the provider."
        footer={<Button type="submit" form={formId} loading={saveReference.isPending}>Save reference</Button>}
      >
        {draft && (
          <form id={formId} onSubmit={(event) => void save(event)} className="space-y-2">
            <FormGroup label="Provider ticket number" htmlFor={`${formId}-reference`}>
              <Input
                id={`${formId}-reference`}
                value={draft.value}
                maxLength={120}
                minLength={2}
                onChange={(event) => setDraft({ ...draft, value: event.target.value })}
              />
            </FormGroup>
            {error && <p role="alert" className="text-sm text-rose">{error}</p>}
          </form>
        )}
      </Dialog>
    </>
  )
}
