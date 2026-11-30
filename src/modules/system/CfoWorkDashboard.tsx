import { Banknote, Boxes, ClipboardList, Receipt, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getSupabaseClient } from '@/lib/supabase/client'
import { payrollApi } from '@/modules/payroll/api/payroll'
import { readCashAdvances } from '@/modules/project-cash/projectCashApi'
import { reimbursementsApi } from '@/modules/reimbursements/api'
import { stockRequestsApi } from '@/modules/warehouse/requests/requestApi'
import { dayLabel } from './workDashboardData'
import { QueuePanel, WorkDashboard, type WorkQueue, type WorkRow, workPanel } from './WorkDashboardLayout'
import { useWorkRead, type WorkAccess } from './useWorkRead'

type PendingCashExpense = {
  id: string
  cash_advance_id: string
  expense_date: string
  category: string
  amount: number | string
  vendor: string
  status: string
}

export function CfoWorkDashboard({ scope, canOpen, hasPermission }: WorkAccess) {
  const canCash = canOpen('cash')
  const canViewAllCash = hasPermission('cash_advances.view_all')
  const canReimbursements = canOpen('reimbursements')
  const canPayroll = canOpen('payroll')
  const canStockApprovals = canOpen('requests') && hasPermission('inventory.approve')

  const cash = useWorkRead(scope, ['cfo-cash'], canCash, async (signal, check) => {
    const advances = await readCashAdvances(scope)
    check()
    let expenses: PendingCashExpense[] = []
    if (canViewAllCash) {
      const response = await getSupabaseClient()
        .from('cash_advance_expenses')
        .select('id,cash_advance_id,expense_date,category,amount,vendor,status')
        .eq('status', 'pending_review')
        .order('expense_date', { ascending: false })
        .limit(50)
        .abortSignal(signal)
      check()
      if (response.error) throw new Error('Pending project cash expenses could not be loaded.')
      expenses = response.data ?? []
    }
    return { advances, expenses }
  }, 60_000)

  const reimbursements = useWorkRead(
    scope,
    ['cfo-reimbursements'],
    canReimbursements,
    () => reimbursementsApi.listClaims(true),
    60_000,
  )
  const payroll = useWorkRead(scope, ['cfo-payroll'], canPayroll, () => payrollApi.list(), 60_000)
  const stock = useWorkRead(scope, ['cfo-stock'], canStockApprovals, () => stockRequestsApi(scope).list(), 60_000)

  const advancesById = new Map((cash.data?.advances ?? []).map((row) => [row.id, row]))
  const cashRows: WorkRow[] = [
    ...(cash.data?.advances ?? [])
      .filter((row) => row.status === 'pending_approval')
      .map((row) => ({
        id: 'adv-approve-' + row.id,
        title: row.projects?.name ?? row.purpose,
        detail: [
          row.profiles_user?.display_name ?? 'Requester',
          'UGX ' + Math.round(row.amount_requested).toLocaleString('en-UG'),
          'Awaiting approval',
        ].join(' · '),
        href: '/ops/cash/' + row.id,
        action: 'Review',
      })),
    ...(cash.data?.advances ?? [])
      .filter((row) => row.status === 'approved')
      .map((row) => ({
        id: 'adv-disburse-' + row.id,
        title: row.projects?.name ?? row.purpose,
        detail: [
          row.profiles_user?.display_name ?? 'Requester',
          'UGX ' + Math.round(row.amount_requested).toLocaleString('en-UG'),
          'Ready to disburse',
        ].join(' · '),
        href: '/ops/cash/' + row.id,
        action: 'Disburse',
      })),
    ...(cash.data?.expenses ?? []).map((exp) => {
      const parent = advancesById.get(exp.cash_advance_id)
      const projectName = parent?.projects?.name ?? 'Project cash expense'
      return {
        id: 'exp-' + exp.id,
        title: projectName + ' · ' + exp.vendor,
        detail: [
          'UGX ' + Math.round(Number(exp.amount)).toLocaleString('en-UG'),
          exp.category,
          dayLabel(exp.expense_date),
        ].join(' · '),
        href: '/ops/cash/' + exp.cash_advance_id,
        action: 'Verify',
      }
    }),
  ]

  const reimbursementRows: WorkRow[] = (reimbursements.data?.items ?? [])
    .filter((claim) => claim.status === 'pending' || claim.status === 'approved')
    .map((claim) => ({
      id: claim.id,
      title: claim.employee_name,
      detail: [
        claim.currency_code + ' ' + claim.amount.toLocaleString('en-UG'),
        claim.status === 'pending' ? 'Awaiting review' : 'Approved, awaiting payment',
      ].join(' · '),
      href: '/finance/reimbursements?claim=' + claim.id,
      action: claim.status === 'pending' ? 'Review' : 'Record payment',
    }))

  const readyToPayRuns = (payroll.data ?? []).filter((run) => run.status === 'approved' && !run.payment)
  const draftRuns = (payroll.data ?? []).filter((run) => run.status === 'draft')

  const payrollRows: WorkRow[] = readyToPayRuns
    .map((run) => ({
      id: run.id,
      title: run.periodLabel + ' · Run #' + run.runNumber,
      detail: 'UGX ' + Math.round(run.totalNet).toLocaleString('en-UG') + ' net · Approved, awaiting payment',
      href: '/finance/payroll/' + run.id,
      action: 'Record payment',
    }))

  const stockRows: WorkRow[] = (stock.data ?? [])
    .filter((row) => row.status === 'pending_approval')
    .sort((a, b) => Number(b.escalated_to_cfo) - Number(a.escalated_to_cfo))
    .map((row) => ({
      id: row.id,
      title: row.project_name,
      detail: [
        row.requester_name,
        'UGX ' + Math.round(row.total_estimated_value).toLocaleString('en-UG'),
        row.escalated_to_cfo ? 'Escalated to CFO' : 'Awaiting approval',
      ].filter(Boolean).join(' · '),
      href: '/inventory/requests/' + row.id,
      action: 'Review',
    }))

  const queues: WorkQueue[] = []
  if (canCash) queues.push({
    key: 'cash-action',
    title: 'Project cash to review',
    context: 'Approvals, disbursements & expenses',
    priority: 'warning',
    accent: { icon: Wallet, tone: 'blue' },
    load: cash,
    rows: cashRows,
    empty: 'No project cash approvals, disbursements, or expenses are waiting.',
    href: '/ops/cash',
  })
  if (canReimbursements) queues.push({
    key: 'reimbursements-action',
    title: 'Reimbursements to settle',
    context: 'Claims awaiting review or payment',
    priority: 'warning',
    accent: { icon: Receipt, tone: 'violet' },
    load: reimbursements,
    rows: reimbursementRows,
    empty: 'No personal reimbursements are awaiting review or payment.',
    href: '/finance/reimbursements',
  })
  if (canPayroll) queues.push({
    key: 'payroll-action',
    title: 'Payroll ready to pay',
    context: draftRuns.length > 0
      ? 'Approved unpaid · ' + draftRuns.length + (draftRuns.length === 1 ? ' draft in prep' : ' drafts in prep')
      : 'Approved runs awaiting payment record',
    priority: 'warning',
    accent: { icon: Banknote, tone: 'teal' },
    load: payroll,
    rows: payrollRows,
    empty: 'No approved payroll runs are waiting for payment.',
    href: '/finance/payroll',
  })
  if (canStockApprovals) queues.push({
    key: 'stock-approvals',
    title: 'Stock approvals',
    context: 'Project requests awaiting sign-off',
    priority: 'warning',
    accent: { icon: Boxes, tone: 'amber' },
    load: stock,
    rows: stockRows,
    empty: 'No project stock requests are waiting for approval.',
    href: '/inventory/requests',
  })

  const approvalQueues = queues.filter((queue) => queue.key === 'cash-action' || queue.key === 'reimbursements-action')
  const rightQueues = queues.filter((queue) => queue.key === 'payroll-action' || queue.key === 'stock-approvals')

  return (
    <WorkDashboard
      title="Finance today"
      queues={queues}
      action={
        <div className="flex flex-wrap items-center gap-3">
          {canOpen('exports') && (
            <Link className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300" to="/finance/exports">
              Statutory exports
            </Link>
          )}
          {canOpen('reports') && (
            <Link className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300" to="/system/reports">
              Reports
            </Link>
          )}
        </div>
      }
    >
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {approvalQueues.length > 0 && (
          <section className={workPanel} aria-label="Finance approvals">
            <h2 className="mb-4 flex items-center gap-2 font-display text-lg font-semibold text-ink">
              <ClipboardList aria-hidden="true" className="size-5 text-teal-700 dark:text-teal-300" /> Finance approvals
            </h2>
            <div className="space-y-4 divide-y divide-line">
              {approvalQueues.map((queue, index) => (
                <div key={queue.key} className={index ? 'pt-4' : undefined}>
                  <QueuePanel queue={queue} limit={4} embedded />
                </div>
              ))}
            </div>
          </section>
        )}
        <div className="space-y-4">
          {rightQueues.map((queue) => (
            <QueuePanel key={queue.key} queue={queue} limit={3} />
          ))}
          {canPayroll && draftRuns.length > 0 && (
            <section className={workPanel} aria-label="Payroll drafts in preparation">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-ink">
                  {draftRuns.length} {draftRuns.length === 1 ? 'payroll draft' : 'payroll drafts'} in preparation
                </p>
                <Link className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300" to="/finance/payroll">
                  View all
                </Link>
              </div>
              <ul className="mt-2 divide-y divide-line">
                {draftRuns.slice(0, 2).map((run) => (
                  <li key={run.id} className="flex items-center justify-between gap-4 py-2 text-sm">
                    <span className="min-w-0 truncate text-soft">
                      {run.periodLabel} · Run #{run.runNumber} · UGX {Math.round(run.totalNet).toLocaleString('en-UG')} net
                    </span>
                    <Link
                      className="shrink-0 font-medium text-teal-700 hover:underline dark:text-teal-300"
                      to={'/finance/payroll/' + run.id}
                      aria-label={'Open draft ' + run.periodLabel + ' Run #' + run.runNumber}
                    >
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </WorkDashboard>
  )
}
