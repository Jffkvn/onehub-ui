import { ClipboardList, PackageMinus, RotateCcw, Router } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getTodayIsoInZone } from '@/modules/attendance/lib/zonedTime'
import { catalogPageSize, readConsumables } from '@/modules/warehouse/catalog/catalogApi'
import { listActiveCustody, related } from '@/modules/warehouse/custody/api'
import { employeeEquipmentApi } from '@/modules/warehouse/employee-equipment/api'
import { fieldStockApi, type FieldStockRequest } from '@/modules/warehouse/employee-equipment/fieldStockApi'
import { stockRequestsApi } from '@/modules/warehouse/requests/requestApi'
import { readRouterFloatOverview } from '@/modules/warehouse/router-float/routerFloatApi'
import { dayLabel, lateReturn, pendingEquipmentRequests, readPages, runningLow, workTimezone } from './workDashboardData'
import { QueuePanel, WorkDashboard, type WorkQueue } from './WorkDashboardLayout'
import { useWorkRead, type WorkAccess } from './useWorkRead'

const fieldStockLabels: Record<FieldStockRequest['status'], string> = {
  requested: 'Awaiting warehouse approval',
  finance_review: 'Awaiting finance approval',
  finance_cleared: 'Finance approved · Awaiting warehouse',
  approved: 'Approved · Ready for pickup',
  handed_over: 'Handed over',
  declined: 'Declined',
  cancelled: 'Cancelled',
}

function fieldStockPendingTier(status: FieldStockRequest['status']) {
  return status === 'approved' ? 1 : 0
}

export function WarehouseWorkDashboard({ scope, canOpen, hasPermission }: WorkAccess) {
  const today = getTodayIsoInZone(workTimezone)
  const canRequests = canOpen('requests')
  const canFieldStock = hasPermission('inventory.issue') || hasPermission('inventory.approve')
  const canEquipment = canOpen('employee-equipment')
  const canReturns = canOpen('returns')
  const canStock = canOpen('consumables')
  const canFloat = canOpen('router-float')
  const requests = useWorkRead(scope, ['warehouse-requests'], canRequests || canFieldStock || canEquipment, async (signal, check) => {
    const stock = canRequests ? stockRequestsApi(scope).list() : []
    const fieldStockRes = canFieldStock
      ? fieldStockApi(scope).read(true, signal)
      : Promise.resolve(null)
    const employee = canEquipment ? readPages(async (offset) => {
      check()
      const page = await employeeEquipmentApi(scope).list(true, offset, signal)
      return { rows: page.requests, total: page.total }
    }, signal) : []
    const [stockRows, fieldRes, employeeRows] = await Promise.all([stock, fieldStockRes, employee])
    const fieldStock = (fieldRes?.requests ?? [])
      .filter((row) => ['requested', 'finance_review', 'finance_cleared', 'approved'].includes(row.status))
      .sort((a, b) =>
        fieldStockPendingTier(a.status) - fieldStockPendingTier(b.status) ||
        b.created_at.localeCompare(a.created_at))
    const fieldPendingCount = fieldRes?.pending_count ?? fieldStock.length
    return {
      stock: stockRows,
      fieldStock,
      fieldPendingCount,
      employee: pendingEquipmentRequests(employeeRows),
    }
  }, 20_000)
  const returns = useWorkRead(scope, ['warehouse-returns'], canReturns, (signal) => listActiveCustody(scope, signal))
  const stock = useWorkRead(scope, ['warehouse-low-stock'], canStock, (signal) => readPages(async (offset) => {
    const page = await readConsumables(offset / catalogPageSize, '', scope, signal)
    return { rows: page.rows, total: page.count }
  }, signal))
  const routers = useWorkRead(scope, ['warehouse-pickups'], canFloat, (signal) => readRouterFloatOverview(scope, signal), 20_000)
  const queues: WorkQueue[] = []

  if (canRequests || canFieldStock || canEquipment) {
    const stockPendingApprovals = (requests.data?.stock ?? [])
      .filter((row) => row.status === 'pending_approval')
      .map((row) => ({
        id: row.id, title: row.project_name,
        detail: [row.requester_name, row.escalated_to_cfo ? 'Awaiting CFO approval' : 'Awaiting approval'].filter(Boolean).join(' · '),
        href: '/inventory/requests/' + row.id,
        action: hasPermission('inventory.approve') || (hasPermission('inventory.issue') && !row.escalated_to_cfo)
          ? 'Review approval' : 'View',
      }))
    const stockApprovedPickups = (requests.data?.stock ?? [])
      .filter((row) => row.status === 'approved')
      .map((row) => ({
        id: row.id, title: row.project_name,
        detail: [row.requester_name, 'Approved'].filter(Boolean).join(' · '),
        href: '/inventory/requests/' + row.id,
        action: hasPermission('inventory.issue') ? 'Issue' : 'View',
      }))
    const fieldApprovals = (requests.data?.fieldStock ?? [])
      .filter((row) => row.status !== 'approved')
      .map((row) => ({
        id: row.id,
        title: [row.requester_name || 'Technician', row.lines.map((line) => `${line.quantity} × ${line.name}`).join(', ')].filter(Boolean).join(' — '),
        detail: [row.warehouse_name, fieldStockLabels[row.status]].join(' · '),
        href: '/inventory/requests?request=' + row.id,
        action: row.status === 'finance_review'
          ? (hasPermission('inventory.approve') ? 'Finance review' : 'View')
          : (hasPermission('inventory.issue') ? 'Approve' : 'View'),
      }))
    const fieldPickups = (requests.data?.fieldStock ?? [])
      .filter((row) => row.status === 'approved')
      .map((row) => ({
        id: row.id,
        title: [row.requester_name || 'Technician', row.lines.map((line) => `${line.quantity} × ${line.name}`).join(', ')].filter(Boolean).join(' — '),
        detail: [row.warehouse_name, fieldStockLabels[row.status]].join(' · '),
        href: '/inventory/requests?request=' + row.id,
        action: hasPermission('inventory.issue') ? 'Hand over' : 'View',
      }))

    queues.push({
      key: 'pending-requests', title: 'Pending requests', context: 'Review or prepare for issue', load: requests,
      accent: { icon: ClipboardList, tone: 'blue' },
      href: '/inventory/requests',
      count: (requests.data?.fieldPendingCount ?? 0) + stockPendingApprovals.length + stockApprovedPickups.length + (requests.data?.employee?.length ?? 0),
      rows: [
        ...fieldApprovals,
        ...stockPendingApprovals,
        ...(requests.data?.employee ?? []).map((row) => ({
          id: row.id, title: row.description,
          detail: [row.employee_name, row.status === 'needs_information' ? 'Waiting on employee' : 'Employee equipment'].filter(Boolean).join(' · '),
          href: '/inventory/employee-requests?request=' + row.id, action: row.status === 'needs_information' ? 'View' : 'Review',
        })),
        ...fieldPickups,
        ...stockApprovedPickups,
      ],
      empty: 'No stock or equipment requests are waiting.',
    })
  }
  if (canReturns) queues.push({
    key: 'returns-due', title: 'Returns due', context: 'Due today or overdue', priority: 'warning', load: returns,
    accent: { icon: RotateCcw, tone: 'amber' },
    href: '/custody/returns?due=due',
    rows: (returns.data ?? []).filter((row) => row.expected_return_date !== null && row.expected_return_date <= today)
      .sort((a, b) => (a.expected_return_date ?? '').localeCompare(b.expected_return_date ?? '')).map((row) => ({
        id: row.id, title: related(row.equipment)?.model_name ?? 'Equipment',
        detail: [
          related(row.custodian)?.display_name,
          lateReturn(row.expected_return_date, today) ? 'Overdue · ' + dayLabel(row.expected_return_date ?? today) : 'Due today',
        ].filter(Boolean).join(' · '),
        href: '/custody/returns?asset=' + row.equipment_asset_id, action: 'Open return',
      })),
    empty: 'No equipment returns are due.',
  })
  if (canStock) queues.push({
    key: 'running-low', title: 'Running low', context: 'At or below reorder level', priority: 'warning', load: stock,
    accent: { icon: PackageMinus, tone: 'violet' },
    rows: (stock.data ?? []).filter(runningLow)
      .sort((a, b) => a.balance - a.reorder_level - (b.balance - b.reorder_level))
      .map((row) => ({
        id: row.id, title: row.name,
        detail: row.balance + ' ' + row.unit_of_measure + ' on hand · Reorder at ' + row.reorder_level,
        href: '/inventory/consumables?sku=' + encodeURIComponent(row.sku), action: 'View stock',
      })),
    empty: 'All consumables are above their reorder levels.',
  })
  if (canFloat) queues.push({
    key: 'router-pickup', title: 'Router pickups', context: 'Waiting for technician confirmation', load: routers,
    accent: { icon: Router, tone: 'teal' },
    rows: (routers.data?.active_float ?? []).filter((row) => row.float_state === 'pending_handover').map((row) => ({
      id: row.custody_id, title: 'CPE Router (' + row.model_name + ')',
      detail: row.custodian_name + ' · ' + row.serial_number,
      href: '/inventory/router-float?serial=' + encodeURIComponent(row.serial_number), action: 'Open float',
    })),
    empty: 'No router pickups are awaiting confirmation.',
  })

  const secondaryKey =
    ['returns-due', 'router-pickup', 'running-low'].find((key) =>
      queues.some((queue) => queue.key === key && !queue.load.isPending && !queue.load.isError && queue.rows.length > 0),
    ) ?? 'returns-due'
  const visibleQueues = [
    queues.find((queue) => queue.key === 'pending-requests'),
    queues.find((queue) => queue.key === secondaryKey),
  ].filter((queue): queue is WorkQueue => Boolean(queue))

  return <WorkDashboard title="Warehouse today" queues={queues}
    action={<div className="flex flex-wrap items-center gap-3">
      {canFloat && <Link to="/inventory/router-float" className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300">Router Float</Link>}
      {canOpen('receiving') && <Link className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700" to="/inventory/receiving">Receive stock</Link>}
    </div>}>
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      {visibleQueues.map((queue) =>
        <QueuePanel key={queue.key} queue={queue} limit={5} />)}
    </div>
  </WorkDashboard>
}
