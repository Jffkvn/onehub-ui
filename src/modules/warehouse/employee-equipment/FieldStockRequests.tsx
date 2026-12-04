import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { StatusPill } from '@/components/ui/StatusPill'
import { cn } from '@/lib/utils'
import { type IdentityScopeRef } from '@/lib/idempotency/pendingOperations'
import { validateFieldQuantity } from './fieldDraft'
import { emitCrossSessionSync } from '@/app/ForegroundSync'
import { fieldStockApi, type DraftStockLine, type FieldStockAction, type FieldStockRequest, type StockSerial, type WarehouseItem } from './fieldStockApi'

const panel = 'space-y-3 rounded-lg border border-line bg-surface p-4'
const control = 'min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-3 text-base text-ink'
const dateTime = new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kampala' })
export const fieldStockStatusMeta: Record<
  FieldStockRequest['status'],
  { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' }
> = {
  requested: { label: 'Awaiting warehouse approval', tone: 'warning' },
  finance_review: { label: 'Awaiting finance approval', tone: 'warning' },
  finance_cleared: { label: 'Finance approved · Awaiting warehouse', tone: 'info' },
  approved: { label: 'Approved · Ready for pickup', tone: 'success' },
  handed_over: { label: 'Handed over', tone: 'neutral' },
  declined: { label: 'Declined', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}
const ugx = new Intl.NumberFormat('en-UG', { style: 'currency', currency: 'UGX' })
const kindLabels: Record<WarehouseItem['kind'], string> = { router: 'Routers', tool: 'Tools', material: 'Consumables' }

export function SerialNumberList({ serials }: { serials: string[] }) {
  if (!serials.length) return null
  return (
    <ul className="mt-1 space-y-0.5 font-mono text-xs sm:text-sm font-medium text-ink">
      {serials.map((sn) => (
        <li key={sn} className="break-words sm:whitespace-nowrap">
          {sn}
        </li>
      ))}
    </ul>
  )
}

function optionKey(item: Pick<WarehouseItem, 'kind' | 'item_key'>) {
  return JSON.stringify([item.kind, item.item_key])
}

function RequestComposer({ scope, catalog, allowance, onClose, onSaved }: {
  scope: IdentityScopeRef
  catalog: WarehouseItem[]
  allowance: number
  onClose: () => void
  onSaved: () => void
}) {
  const [warehouse, setWarehouse] = useState(catalog[0]?.warehouse_id ?? '')
  const [item, setItem] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [lines, setLines] = useState<DraftStockLine[]>([])
  const [issue, setIssue] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const queryClient = useQueryClient()
  const warehouses = Array.from(new Map(catalog.map(({ warehouse_id, warehouse_name }) => [warehouse_id, warehouse_name])))
  const options = catalog.filter((row) => row.warehouse_id === warehouse && !lines.some((line) => optionKey(line) === optionKey(row)))
  const selected = options.find((row) => optionKey(row) === item)
  const remaining = Math.max(0, allowance - lines.reduce((sum, line) => sum + (line.kind === 'router' ? line.quantity : 0), 0))
  const validation = selected ? validateFieldQuantity(quantity, selected.available, selected.kind === 'router' ? remaining : null) : ''
  const submitRequest = useMutation({
    mutationFn: (submitted: DraftStockLine[]) => fieldStockApi(scope).submit(requestId, warehouse, submitted),
    onSuccess: onSaved,
    onError: () => void queryClient.invalidateQueries({ queryKey: ['field-stock'] }),
  })

  function addLine() {
    if (!selected || validation) {
      setIssue(validation || 'Choose an item from the warehouse.')
      return
    }
    setLines([...lines, { kind: selected.kind, item_key: selected.item_key, quantity: Number(quantity) }])
    setItem('')
    setQuantity('1')
    setIssue('')
    submitRequest.reset()
    setRequestId(crypto.randomUUID())
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (item && (!selected || validation)) {
      setIssue(validation || 'This item is no longer available. Choose another item.')
      return
    }
    const submitted = selected
      ? [...lines, { kind: selected.kind, item_key: selected.item_key, quantity: Number(quantity) }]
      : lines
    if (submitted.length) submitRequest.mutate(submitted)
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !submitRequest.isPending) onClose() }} title="Request from warehouse">
    <form className="space-y-4" onSubmit={submit}>
      <label className="block space-y-1 text-sm font-medium">
        <span>Pickup warehouse</span>
        <select className={control} value={warehouse} disabled={!!lines.length || submitRequest.isPending}
          onChange={(event) => { setWarehouse(event.target.value); setItem(''); setRequestId(crypto.randomUUID()) }}>
          {warehouses.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label className="block space-y-1 text-sm font-medium">
        <span>Equipment</span>
        <select className={control} value={item} disabled={submitRequest.isPending}
          onChange={(event) => { setItem(event.target.value); setQuantity('1'); setIssue(''); setRequestId(crypto.randomUUID()) }}>
          <option value="">Select an item</option>
          {(Object.keys(kindLabels) as WarehouseItem['kind'][]).map((kind) => {
            const choices = options.filter((option) => option.kind === kind)
            return choices.length > 0 && <optgroup key={kind} label={kindLabels[kind]}>
              {choices.map((row) => <option key={optionKey(row)} value={optionKey(row)} disabled={kind === 'router' && remaining === 0}>
                {row.name} ({row.available} available)
              </option>)}
            </optgroup>
          })}
        </select>
      </label>
      {selected && <div className="space-y-2">
        <p className="text-sm font-medium text-ink">{selected.available} {selected.unit} available at {selected.warehouse_name}.</p>
        {selected.kind === 'router' && (
          <p className="text-sm text-soft">
            Remaining router allowance: <strong className="text-ink">{remaining}</strong> of 5
            {selected.available < remaining ? ` (${selected.available} in stock at ${selected.warehouse_name})` : ''}.
          </p>
        )}
        <label className="block space-y-1 text-sm font-medium">
          <span>Quantity</span>
          <input className={control} value={quantity} type="text" inputMode="numeric" disabled={submitRequest.isPending}
            onChange={(event) => { setQuantity(event.target.value); setIssue(''); setRequestId(crypto.randomUUID()) }} />
        </label>
        {validation && <p className="text-sm text-rose-600" role="alert">{validation}</p>}
        <Button type="button" variant="outline" disabled={!!validation || submitRequest.isPending || lines.length >= 30} onClick={addLine}>Add item</Button>
      </div>}
      {lines.length > 0 && <ul aria-label="Items in this request" className="divide-y divide-line">
        {lines.map((line) => {
          const current = catalog.find((row) => row.warehouse_id === warehouse && optionKey(row) === optionKey(line))
          return <li key={optionKey(line)} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span className="break-words">{line.quantity} × {current?.name ?? line.item_key}</span>
            <Button type="button" size="sm" variant="outline" disabled={submitRequest.isPending}
              onClick={() => {
                setLines(lines.filter((row) => optionKey(row) !== optionKey(line)))
                submitRequest.reset()
                setRequestId(crypto.randomUUID())
              }}>Remove</Button>
          </li>
        })}
      </ul>}
      {(issue || submitRequest.error) && <p role="alert" className="text-sm text-rose-600">{issue || submitRequest.error?.message}</p>}
      <Button type="submit" disabled={submitRequest.isPending || (!lines.length && !selected) || !!validation || (lines.length === 30 && !!selected)}>
        {submitRequest.isPending ? 'Sending…' : 'Send request'}
      </Button>
    </form>
  </Dialog>
}

function SerialPicker({ scope, line, chosen, onChange }: {
  scope: IdentityScopeRef
  line: FieldStockRequest['lines'][number]
  chosen: StockSerial[]
  onChange: (units: StockSerial[]) => void
}) {
  const [search, setSearch] = useState('')
  const query = useQuery({
    enabled: search.trim().length >= 3,
    queryKey: ['field-stock', scope.identityKey, scope.authEpoch, 'serials', line.id, search.trim()],
    queryFn: ({ signal }) => fieldStockApi(scope).serials(line.id, search.trim(), signal),
  })
  const options = [...chosen, ...(query.data ?? []).filter((row) => !chosen.some((unit) => unit.id === row.id))]
  return <fieldset className={panel}>
    <legend className="px-1 text-sm font-semibold">{line.name} · {chosen.length} of {line.quantity} selected</legend>
    <label className="block space-y-1 text-sm font-medium">
      <span>Search serial numbers</span>
      <input className={control} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Enter any three or more characters" />
    </label>
    {query.isFetching && <p className="text-sm text-muted">Searching stock…</p>}
    {query.error && <p role="alert" className="text-sm text-rose-600">{query.error.message}</p>}
    {query.data?.length === 0 && <p className="text-sm text-muted">No available serials match.</p>}
    {options.map((unit) => {
      const checked = chosen.some(({ id }) => id === unit.id)
      return <label key={unit.id} className="flex min-h-10 items-center gap-2 font-mono text-sm font-medium text-ink break-all">
        <input type="checkbox" checked={checked} disabled={!checked && chosen.length >= line.quantity}
          onChange={() => onChange(checked ? chosen.filter(({ id }) => id !== unit.id) : [...chosen, unit])} />
        <span>{unit.serial_number}</span>
      </label>
    })}
  </fieldset>
}

export const fieldStockActionLabels: Record<FieldStockAction, string> = {
  approve: 'Approve and reserve', handover: 'Mark handed over', decline: 'Decline request',
  cancel: 'Cancel request', clear_finance: 'Approve for warehouse',
}

export function FieldStockActionDialog({ scope, request, action, onClose, onSaved }: {
  scope: IdentityScopeRef
  request: FieldStockRequest
  action: FieldStockAction
  onClose: () => void
  onSaved: (status: FieldStockRequest['status']) => void
}) {
  const [picked, setPicked] = useState<Record<string, StockSerial[]>>({})
  const serialLines = request.lines.filter((line) => line.kind !== 'material')
  const selectionReady = action !== 'approve' || serialLines.every((line) => (picked[line.id]?.length ?? 0) === line.quantity)
  const change = useMutation({
    mutationFn: () => fieldStockApi(scope).manage(request.id, action,
      Object.fromEntries(Object.entries(picked).map(([id, units]) => [id, units.map((unit) => unit.id)]))),
    onSuccess: onSaved,
  })
  return <Dialog open title={fieldStockActionLabels[action]} onOpenChange={(open) => { if (!open && !change.isPending) onClose() }}>
    <div className="space-y-4">
      <p className="text-sm font-medium text-ink">{[request.requester_name, request.warehouse_name].filter(Boolean).join(' · ')}</p>
      {action === 'clear_finance' && request.finance_value != null && <p className="text-sm text-ink">
        Estimated value {ugx.format(request.finance_value)}
      </p>}
      {action === 'handover' && <p className="text-sm text-ink">Confirm when the technician has physically received these reserved serials.</p>}
      <ul className="space-y-2 text-sm text-ink">
        {request.lines.map((line) => <li key={line.id}>
          <span className="font-medium">{line.quantity} × {line.name}</span>
          <SerialNumberList serials={line.serials} />
        </li>)}
      </ul>
      {action === 'approve' && serialLines.map((line) => <SerialPicker key={line.id} scope={scope} line={line}
        chosen={picked[line.id] ?? []} onChange={(units) => setPicked({ ...picked, [line.id]: units })} />)}
      {change.error && <p role="alert" className="text-sm text-rose-600">{change.error.message}</p>}
      <Button disabled={!selectionReady || change.isPending} onClick={() => change.mutate()}>
        {change.isPending ? 'Saving…' : fieldStockActionLabels[action]}
      </Button>
    </div>
  </Dialog>
}

export function FieldStockRequests({ scope, manage = false, canIssue = false, canApprove = false }: {
  scope: IdentityScopeRef
  manage?: boolean
  canIssue?: boolean
  canApprove?: boolean
}) {
  const [searchParams] = useSearchParams()
  const highlightedRequestId = searchParams.get('request')
  const [composing, setComposing] = useState(false)
  const [selectedAction, setSelectedAction] = useState<{ request: FieldStockRequest; action: FieldStockAction }>()
  const [notice, setNotice] = useState('')
  const client = useQueryClient()
  const query = useQuery({
    enabled: scope.isAuthReady,
    queryKey: ['field-stock', scope.identityKey, scope.authEpoch, manage, highlightedRequestId ?? null],
    queryFn: ({ signal }) => fieldStockApi(scope).read(manage, signal, highlightedRequestId),
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
  })
  const catalog = query.data?.catalog ?? []
  const listedRequests = query.data?.requests ?? []
  const focusedRequest = query.data?.focused_request ?? null
  const requests = focusedRequest && !listedRequests.some((row) => row.id === focusedRequest.id)
    ? [focusedRequest, ...listedRequests]
    : listedRequests

  useEffect(() => {
    if (!highlightedRequestId || !requests.length) return
    document.getElementById(`field-stock-${highlightedRequestId}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }, [highlightedRequestId, requests.length])

  function refresh() {
    void client.invalidateQueries({ queryKey: ['field-stock'] })
    void client.invalidateQueries({ queryKey: ['warehouse'] })
    void client.invalidateQueries({ queryKey: ['work-dashboard'] })
    void client.invalidateQueries({ queryKey: ['employee-equipment'] })
    void client.invalidateQueries({ queryKey: ['notifications'] })
    emitCrossSessionSync('warehouse')
  }

  return <section aria-label={manage ? 'Technician equipment requests' : 'Warehouse requests'} className="space-y-3">
    <div className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">{manage ? 'Technician equipment requests' : 'Warehouse requests'}</h2>
          {!manage && (
            <p className="text-xs text-soft">
              Request routers, tools, and consumables from the warehouse and track approval or pickup status.
            </p>
          )}
        </div>
        {!manage && (
          <Button
            variant="primary"
            size="lg"
            className="min-h-11 shrink-0"
            disabled={!catalog.length}
            onClick={() => { setComposing(true); void query.refetch() }}
          >
            Request from warehouse
          </Button>
        )}
      </div>
      {query.isPending && <p role="status" className="text-sm text-muted">{manage ? 'Loading requests…' : 'Checking warehouse stock…'}</p>}
      {query.error && <p role="alert" className="text-sm text-rose-600">{query.error.message}{' '}
        <button type="button" className="underline" onClick={() => void query.refetch()}>Retry</button></p>}
      {!manage && query.data && !catalog.length && <p className="text-sm text-muted">The warehouse has no equipment available to request.</p>}
      {!manage && <Link className="inline-block text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400" to="/services/my-float">View issued routers and returns</Link>}
      {notice && <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{notice}</p>}
    </div>
    {query.data && !requests.length && <p className={panel}>No warehouse requests yet.</p>}
    {requests.map((request) => {
      const actions: FieldStockAction[] = []
      const awaiting = ['requested', 'finance_review', 'finance_cleared', 'approved'].includes(request.status)
      if (!manage && awaiting) actions.push('cancel')
      if (manage && canIssue && ['requested', 'finance_cleared'].includes(request.status)) actions.push('approve')
      if (manage && canApprove && request.status === 'finance_review') actions.push('clear_finance')
      if (manage && canIssue && request.status === 'approved') actions.push('handover')
      if (manage && canIssue && awaiting) actions.push('decline')
      const meta = fieldStockStatusMeta[request.status]
      const isHighlighted = highlightedRequestId === request.id
      return <article
        key={request.id}
        id={`field-stock-${request.id}`}
        data-highlighted-request={isHighlighted ? 'true' : undefined}
        className={cn(panel, isHighlighted && 'border-emerald ring-2 ring-emerald/30')}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-ink">{(manage && request.requester_name) || request.warehouse_name}</h3>
          <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
        </div>
        <p className="text-sm text-soft">{manage && request.warehouse_name + ' · '}Requested {dateTime.format(new Date(request.created_at))}</p>
        <ul className="space-y-2 text-sm text-ink">
          {request.lines.map((line) => <li key={line.id}>
            <span className="font-medium">{line.quantity} × {line.name}</span>
            <SerialNumberList serials={line.serials} />
          </li>)}
        </ul>
        {request.approved_at && <p className="text-xs text-soft">Approved {dateTime.format(new Date(request.approved_at))}</p>}
        {request.handed_over_at && <p className="text-xs text-soft">Handed over {dateTime.format(new Date(request.handed_over_at))}</p>}
        {actions.length > 0 && <div className="flex flex-wrap gap-2">
          {actions.map((action) => <Button key={action} variant={action === 'approve' || action === 'handover' ? 'primary' : 'outline'}
            size="sm" onClick={() => setSelectedAction({ request, action })}>{fieldStockActionLabels[action]}</Button>)}
        </div>}
      </article>
    })}
    {composing && query.data && <RequestComposer scope={scope} catalog={catalog} allowance={query.data.router_allowance}
      onClose={() => setComposing(false)} onSaved={() => { setComposing(false); setNotice('Request sent to the warehouse.'); refresh() }} />}
    {selectedAction && <FieldStockActionDialog scope={scope} {...selectedAction} onClose={() => setSelectedAction(undefined)}
      onSaved={(status) => { setSelectedAction(undefined); setNotice(fieldStockStatusMeta[status].label); refresh() }} />}
  </section>
}
