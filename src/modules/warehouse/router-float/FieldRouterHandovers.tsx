import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FieldError, FormGroup } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { createUuidV4, extractErrorMessage, isAbortError, type IdentityScopeRef } from '@/lib/idempotency/pendingOperations'

import { routerName } from './routerName'
import {
  offerRouterTransfer,
  readMyRouterTransfers,
  resolveRouterTransfer,
  type FieldRouterTransfer,
  type FieldRouterTransferAction,
  type MyFloatItem,
} from './routerFloatApi'

const selectClass = 'h-10 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink'

export function FieldRouterHandovers({ scope, readyRouters }: {
  scope: IdentityScopeRef
  readyRouters: MyFloatItem[]
}) {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [showOffer, setShowOffer] = useState(false)
  const [receipt, setReceipt] = useState<FieldRouterTransfer | null>(null)
  const [custodyId, setCustodyId] = useState('')
  const [recipientId, setRecipientId] = useState('')
  const attempt = useRef<{ custodyId: string; recipientId: string; operationId: string } | null>(null)

  const handovers = useQuery({
    queryKey: ['warehouse', 'my-router-transfers', scope.identityKey, scope.authEpoch],
    queryFn: ({ signal }) => readMyRouterTransfers(scope, signal),
    retry: false,
  })
  const send = useMutation({
    mutationFn: offerRouterTransfer.bind(null, scope),
    onSuccess: () => {
      setShowOffer(false)
      setCustodyId('')
      setRecipientId('')
      attempt.current = null
      void queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      toast('Handover sent. It stays in your float until the recipient confirms receipt.', { tone: 'success' })
    },
  })
  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: FieldRouterTransferAction }) => resolveRouterTransfer(scope, id, action),
    onSuccess: (_, { action }) => {
      setReceipt(null)
      void queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      const message = {
        accept: 'Field receipt confirmed. The router is now in your float.',
        cancel: 'Handover cancelled. The router is ready in your float.',
        decline: 'Field handover declined.',
      }[action]
      toast(message, { tone: 'success' })
    },
    onError: (error, { action }) => {
      if (action !== 'accept' && !isAbortError(error)) toast(extractErrorMessage(error), { tone: 'danger' })
    },
  })

  const recipients = handovers.data?.recipients ?? []
  const pending = handovers.data?.pending ?? []
  const canOffer = readyRouters.length > 0 && recipients.length > 0

  return (
    <section className="space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5" aria-label="Field handovers">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-base font-semibold text-ink">Field handovers</h2>
        {canOffer && (
          <Button variant="outline" size="sm" onClick={() => { send.reset(); setShowOffer(true) }}>
            Hand over a router
          </Button>
        )}
      </div>
      {handovers.isPending ? (
        <p className="text-sm text-muted">Loading field handovers…</p>
      ) : handovers.isError ? (
        <div className="flex flex-wrap items-center gap-3">
          <FieldError>Could not load field handovers.</FieldError>
          <Button variant="outline" size="sm" onClick={() => void handovers.refetch()}>Retry handovers</Button>
        </div>
      ) : pending.length === 0 ? (
        <p className="text-sm text-muted">No field handovers waiting for receipt.</p>
      ) : (
        <ul className="divide-y divide-line">
          {pending.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium text-ink">{routerName(item.model_name)} · {item.serial_number}</p>
                <p className="text-sm text-muted">
                  {item.direction === 'incoming' ? 'From' : 'Waiting for receipt from'} {item.other_name}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {item.direction === 'incoming' && (
                  <Button size="sm" disabled={resolve.isPending} onClick={() => { resolve.reset(); setReceipt(item) }}>
                    Confirm field receipt
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ id: item.id, action: item.direction === 'incoming' ? 'decline' : 'cancel' })}
                >
                  {item.direction === 'incoming' ? 'Decline' : 'Cancel field handover'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {showOffer && (
        <Dialog open title="Hand over a router" description="The router stays in your float until the other technician confirms physical receipt."
          onOpenChange={(open) => { if (!open && !send.isPending) setShowOffer(false) }}>
          <form className="space-y-4" onSubmit={(event) => {
            event.preventDefault()
            if (!custodyId || !recipientId || send.isPending) return
            if (attempt.current?.custodyId !== custodyId || attempt.current?.recipientId !== recipientId) {
              attempt.current = { operationId: createUuidV4(), custodyId, recipientId }
            }
            send.mutate(attempt.current)
          }}>
            <FormGroup label="Router to hand over" htmlFor="field-router-custody" required>
              <select id="field-router-custody" required className={selectClass} value={custodyId} disabled={send.isPending}
                onChange={(event) => setCustodyId(event.target.value)}>
                <option value="">Choose a ready router</option>
                {readyRouters.map((router) => (
                  <option key={router.custody_id} value={router.custody_id}>
                    {routerName(router.model_name)} · {router.serial_number}
                  </option>
                ))}
              </select>
            </FormGroup>
            <FormGroup label="Receiving technician" htmlFor="field-router-recipient" required>
              <select id="field-router-recipient" required className={selectClass} value={recipientId} disabled={send.isPending}
                onChange={(event) => setRecipientId(event.target.value)}>
                <option value="">Choose a technician</option>
                {recipients.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
            </FormGroup>
            <FieldError error={send.isError && !isAbortError(send.error) ? extractErrorMessage(send.error) : undefined} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={send.isPending} onClick={() => setShowOffer(false)}>Close</Button>
              <Button type="submit" disabled={!custodyId || !recipientId} loading={send.isPending}>Send handover</Button>
            </div>
          </form>
        </Dialog>
      )}
      {receipt && (
        <Dialog open title="Confirm field router receipt"
          description={`Check the physical label before accepting ${routerName(receipt.model_name)} · SN ${receipt.serial_number}.`}
          onOpenChange={(open) => { if (!open && !resolve.isPending) setReceipt(null) }}>
          <FieldError error={resolve.isError && !isAbortError(resolve.error) ? extractErrorMessage(resolve.error) : undefined} />
          <div className="flex flex-wrap justify-end gap-2 pt-4">
            <Button variant="outline" disabled={resolve.isPending} onClick={() => setReceipt(null)}>Close</Button>
            <Button loading={resolve.isPending} onClick={() => resolve.mutate({ id: receipt.id, action: 'accept' })}>
              I received this router
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
