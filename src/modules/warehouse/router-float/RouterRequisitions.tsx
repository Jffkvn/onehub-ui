import { useId, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FieldError, FormGroup, Input } from '@/components/ui/Input'
import { StatusPill, type StatusPillProps } from '@/components/ui/StatusPill'
import { useToast } from '@/components/ui/Toast'
import { extractErrorMessage, isAbortError, type IdentityScopeRef } from '@/lib/idempotency/pendingOperations'
import {
  manageRouterRequisition, readRouterRequisitions, submitRouterRequisition,
  type RouterRequisition, type RouterRequisitionAction, type RouterRequisitions,
} from './routerFloatApi'
import { routerName } from './routerName'

const panel = 'space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5'
const selectClass = 'min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-base text-ink'
const statuses: Record<RouterRequisition['status'], { label: string; tone: StatusPillProps['tone'] }> = {
  requested: { label: 'Awaiting approval', tone: 'warning' },
  approved: { label: 'Approved · Awaiting pickup', tone: 'info' },
  handed_over: { label: 'Handed over', tone: 'success' },
  declined: { label: 'Declined', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}

function useRequests(scope: IdentityScopeRef, warehouse: boolean) {
  return useQuery({
    queryKey: ['warehouse', 'router-requisitions', scope.identityKey, scope.authEpoch, warehouse],
    queryFn: ({ signal }) => readRouterRequisitions(scope, warehouse, signal),
    refetchInterval: 20_000,
    retry: false,
  })
}

function useRequestAction(scope: IdentityScopeRef, onSaved?: () => void) {
  const client = useQueryClient()
  const { toast } = useToast()
  return useMutation({
    mutationFn: ({ request, action, assets }: { request: RouterRequisition; action: RouterRequisitionAction; assets?: string[] }) =>
      manageRouterRequisition(scope, request.id, action, assets,
        action === 'replace' ? request.selected_units.map((unit) => unit.id) : undefined),
    onSuccess: async (status, { action }) => {
      await client.invalidateQueries({ queryKey: ['warehouse'] })
      toast(action === 'replace' ? 'Reserved serials updated' : statuses[status].label, { tone: 'success' })
      onSaved?.()
    },
  })
}

function RequestError({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="flex flex-wrap items-center gap-2" role="alert">
    <FieldError>{extractErrorMessage(error)}</FieldError>
    <Button size="sm" variant="outline" onClick={retry}>Retry</Button>
  </div>
}

function RequestSummary({ request, warehouse = false }: { request: RouterRequisition; warehouse?: boolean }) {
  const status = statuses[request.status]
  return <>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="break-words font-semibold text-ink">{request.quantity} × {routerName(request.model_name)}</h3>
        <p className="text-sm text-soft">{warehouse ? `${request.technician_name} · ` : ''}{request.warehouse_name}</p>
      </div>
      <StatusPill tone={status.tone}>{status.label}</StatusPill>
    </div>
    {request.selected_units.length > 0 && <ul aria-label="Router serials" className="flex flex-wrap gap-2">
      {request.selected_units.map((unit) => (
        <li key={unit.id} className="max-w-full break-all rounded bg-canvas px-2 py-1 font-mono text-xs text-ink">
          {unit.serial_number}
        </li>
      ))}
    </ul>}
  </>
}

function catalogKey(item: RouterRequisitions['catalog'][number]) {
  return item.warehouse_id + ':' + item.model_name
}

export function TechnicianRouterRequests({ scope, historyOnly = false }: { scope: IdentityScopeRef; historyOnly?: boolean }) {
  const query = useRequests(scope, false)
  const client = useQueryClient()
  const { toast } = useToast()
  const formId = useId()
  const [choice, setChoice] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [cancelTarget, setCancelTarget] = useState<RouterRequisition | null>(null)
  const selected = query.data?.catalog.find((item) => catalogKey(item) === choice)
  const remaining = query.data?.remaining ?? 0
  const max = Math.min(selected?.available ?? 0, remaining)
  const cancel = useRequestAction(scope, () => setCancelTarget(null))
  const send = useMutation({
    mutationFn: (request: Parameters<typeof submitRouterRequisition>[1]) => submitRouterRequisition(scope, request),
    onSuccess: async () => {
      setChoice('')
      setQuantity('1')
      setRequestId(crypto.randomUUID())
      await client.invalidateQueries({ queryKey: ['warehouse'] })
      toast('Router request sent to Warehouse', { tone: 'success' })
    },
    onError: () => { void query.refetch() },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const count = Number(quantity)
    if (!selected || !Number.isInteger(count) || count < 1 || count > max || send.isPending) return
    send.mutate({ id: requestId, warehouseId: selected.warehouse_id, model: selected.model_name, quantity: count })
  }

  if (historyOnly && !query.data?.requests.length) return null

  return <section aria-label="Router requests" className={panel}>
    <h2 className="font-display text-lg font-semibold text-ink">{historyOnly ? 'Previous router requests' : 'Request routers'}</h2>
    {query.isPending && <p role="status" className="text-sm text-soft">Checking warehouse stock…</p>}
    {query.isError && <RequestError error={query.error} retry={() => void query.refetch()} />}
    {query.data && <>
      {!historyOnly && <>
      <p className="text-sm text-soft">
        {remaining ? `You can request ${remaining} more under the five-router allowance.` : 'All five slots are in use or requested.'}
      </p>
      {query.data.catalog.length === 0 ? (
        <p className="text-sm text-soft">No routers are currently available for pickup.</p>
      ) : (
        <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_auto]">
          <FormGroup label="Router model" htmlFor={formId + '-model'}>
            <select id={formId + '-model'} value={choice} disabled={send.isPending || remaining === 0}
              onChange={(event) => { setChoice(event.target.value); setQuantity('1'); send.reset() }}
              className={selectClass}>
              <option value="">Choose a model and warehouse</option>
              {query.data.catalog.map((item) => <option key={catalogKey(item)} value={catalogKey(item)}>
                {routerName(item.model_name)} · {item.warehouse_name} · {item.available} available
              </option>)}
            </select>
          </FormGroup>
          <FormGroup label="Quantity" htmlFor={formId + '-quantity'}>
            <Input id={formId + '-quantity'} type="number" min={1} max={max} value={quantity}
              disabled={send.isPending || max === 0} onChange={(event) => { setQuantity(event.target.value); send.reset() }}
              className="min-h-11" />
          </FormGroup>
          <Button type="submit" className="min-h-11" loading={send.isPending}
            disabled={!selected || !Number.isInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > max}>
            Send router request
          </Button>
        </form>
      )}
      {selected && (
        <p className="text-sm text-soft">
          {selected.available} available at {selected.warehouse_name}.
          {Number(quantity) > max && ` You can request up to ${max}.`}
        </p>
      )}
      {send.isError && !isAbortError(send.error) && <div role="alert"><FieldError>{extractErrorMessage(send.error)}</FieldError></div>}
      </>}
      {query.data.requests.length > 0 && <div className="space-y-2">
        <h3 className="text-sm font-semibold text-ink">My requests</h3>
        {query.data.requests.map((request) => <article key={request.id} className="space-y-2 rounded-lg border border-line p-3">
          <RequestSummary request={request} />
          {(request.status === 'requested' || request.status === 'approved') && (
            <Button size="sm" variant="ghost" onClick={() => { cancel.reset(); setCancelTarget(request) }}>Cancel request</Button>
          )}
        </article>)}
      </div>}
    </>}
    {cancelTarget && <Dialog open title="Cancel router request?"
      description={cancelTarget.status === 'approved' ? 'The reserved routers will return to available stock.' : 'Warehouse will see that the request was cancelled.'}
      onOpenChange={(open) => { if (!open && !cancel.isPending) setCancelTarget(null) }}
      footer={<Button variant="danger" loading={cancel.isPending}
        onClick={() => cancel.mutate({ request: cancelTarget, action: 'cancel' })}>Cancel request</Button>}>
      {cancel.isError && <FieldError>{extractErrorMessage(cancel.error)}</FieldError>}
    </Dialog>}
  </section>
}

type PickAction = Exclude<RouterRequisitionAction, 'cancel'>

function WarehouseRequestDialog({ scope, request, action, stock, close }: {
  scope: IdentityScopeRef; request: RouterRequisition; action: PickAction; stock: RouterRequisitions['units']; close: () => void
}) {
  const [selected, setSelected] = useState(() => request.selected_units.map((unit) => unit.id))
  const [search, setSearch] = useState('')
  const [checked, setChecked] = useState(false)
  const command = useRequestAction(scope, close)
  const picking = action === 'approve' || action === 'replace'
  const inStock = stock.filter((unit) => unit.warehouse_id === request.warehouse_id && unit.model_name === request.model_name)
  const candidates = [...request.selected_units, ...inStock.filter((unit) =>
    !request.selected_units.some((reserved) => reserved.id === unit.id))]
  const selectedUnits = candidates.filter((unit) => selected.includes(unit.id))
  const result = candidates.filter((unit) => unit.serial_number.toLowerCase().includes(search.trim().toLowerCase()))
  const title = { approve: 'Approve router request', replace: 'Change reserved serials', handover: 'Mark handed over', decline: 'Decline router request' }[action]
  const ready = picking ? selectedUnits.length === request.quantity : action === 'handover' ? checked : true

  return <Dialog open title={title} description={`${request.technician_name} · ${request.quantity} × ${routerName(request.model_name)} · ${request.warehouse_name}`}
    onOpenChange={(open) => { if (!open && !command.isPending) close() }}
    footer={<Button disabled={!ready} loading={command.isPending}
      variant={action === 'decline' ? 'danger' : 'primary'}
      onClick={() => command.mutate({ request, action, assets: action === 'decline' ? undefined : selected })}>
      {action === 'replace' ? 'Save reserved serials' : title}
    </Button>}>
    {picking && <div className="space-y-3">
      <Input type="search" aria-label="Search serial number" placeholder="Search any part of a serial number"
        value={search} onChange={(event) => setSearch(event.target.value)} />
      <p role="status" className="text-sm text-soft">{selectedUnits.length} of {request.quantity} selected</p>
      {selectedUnits.length > 0 && <p className="break-words text-xs text-soft">
        Selected serials · {selectedUnits.map((unit) => unit.serial_number).join(', ')}
      </p>}
      {result.length === 0 ? <p className="text-sm text-soft">No matching serials.</p> : (
        <div className="max-h-56 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {result.map((unit) => {
            const active = selected.includes(unit.id)
            return <label key={unit.id} className="flex min-h-11 cursor-pointer items-center gap-3 p-3">
              <input type="checkbox" checked={active} disabled={command.isPending || (!active && selected.length >= request.quantity)}
                onChange={() => setSelected((ids) => active ? ids.filter((id) => id !== unit.id) : [...ids, unit.id])} />
              <span className="break-all font-mono text-sm">{unit.serial_number}</span>
            </label>
          })}
        </div>
      )}
    </div>}
    {action === 'handover' && <div className="space-y-3">
      <ul className="space-y-1 rounded-lg bg-canvas p-3">
        {request.selected_units.map((unit) => <li key={unit.id} className="break-all font-mono text-sm">{unit.serial_number}</li>)}
      </ul>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
        I checked these serials and handed the routers to the technician.
      </label>
    </div>}
    {action === 'decline' && <p>The technician will see that Warehouse declined this request.</p>}
    {command.isError && !isAbortError(command.error) && <div role="alert"><FieldError>{extractErrorMessage(command.error)}</FieldError></div>}
  </Dialog>
}

export function WarehouseRouterRequests({ scope }: { scope: IdentityScopeRef }) {
  const query = useRequests(scope, true)
  const [active, setActive] = useState<{ request: RouterRequisition; action: PickAction } | null>(null)
  return <section aria-label="Warehouse router requests" className={panel}>
    <h2 className="font-display text-lg font-semibold text-ink">Router requests</h2>
    {query.isPending && <p role="status" className="text-sm text-soft">Loading requests…</p>}
    {query.isError && <RequestError error={query.error} retry={() => void query.refetch()} />}
    {query.data?.requests.length === 0 && <p className="text-sm text-soft">No technician requests yet.</p>}
    {query.data?.requests.map((request) => <article key={request.id} className="space-y-2 rounded-lg border border-line p-3">
      <RequestSummary request={request} warehouse />
      {request.status === 'requested' && <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setActive({ request, action: 'approve' })}>Select serials &amp; approve</Button>
        <Button size="sm" variant="outline" onClick={() => setActive({ request, action: 'decline' })}>Decline</Button>
      </div>}
      {request.status === 'approved' && <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setActive({ request, action: 'handover' })}>Mark handed over</Button>
        <Button size="sm" variant="outline" onClick={() => setActive({ request, action: 'replace' })}>Change serials</Button>
      </div>}
    </article>)}
    {active && <WarehouseRequestDialog scope={scope} request={active.request} action={active.action}
      stock={query.data?.units ?? []} close={() => setActive(null)} />}
  </section>
}
