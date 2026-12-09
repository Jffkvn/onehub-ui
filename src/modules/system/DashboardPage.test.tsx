import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formatServiceActivitySummary } from '@/modules/field-services/api/services'
import DashboardPage from './DashboardPage'

const mockUseAuth = vi.fn()
const mockUseServiceOverviewCounts = vi.fn()
const mockUseServiceMonitorSnapshot = vi.fn()
const mockUseServiceRequests = vi.fn()
const mockUseServiceUrgentFlags = vi.fn()
const mockUseMyAssignedRequests = vi.fn()
const mockUseServiceActivityWindow = vi.fn()
const mockUseServiceMotorbikes = vi.fn()
const mockUseServiceMotorbikeRequests = vi.fn()
const mockReadMyRouterFloat = vi.fn()
const mockReadRouterFloatOverview = vi.fn()
const mockPayrollList = vi.fn()
const mockReimbursementsList = vi.fn()
const mockReadCashAdvances = vi.fn()
const mockStockRequestsList = vi.fn()
const mockFieldStockRead = vi.fn()
const mockSupabaseFrom = vi.fn()
const mockUseAttendanceSetupOverview = vi.fn()
const mockReadAttendanceRegisterPage = vi.fn()

vi.mock('@/modules/auth/AuthProvider', () => ({
  useAuth: () => mockUseAuth() as unknown,
}))

vi.mock('@/modules/attendance/api/attendance', () => ({
  useAttendanceTodayContext: () => ({ data: undefined, isError: false }),
  useAttendanceSetupOverview: (...args: unknown[]) => mockUseAttendanceSetupOverview(...args) as unknown,
  readAttendanceRegisterPage: (...args: unknown[]) => mockReadAttendanceRegisterPage(...args) as unknown,
}))

vi.mock('@/modules/leave/api/leave', () => ({
  leaveRpc: vi.fn().mockResolvedValue({ requests: [], request_total: 0 }),
  workspaceSchema: { parse: (v: unknown) => v },
}))

vi.mock('@/modules/staff-advances/api', () => ({
  useAdvances: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    from: (...args: unknown[]) => mockSupabaseFrom(...args) as unknown,
  }),
}))

vi.mock('@/modules/payroll/api/payroll', () => ({
  payrollApi: {
    list: (...args: unknown[]) => mockPayrollList(...args) as unknown,
  },
}))

vi.mock('@/modules/reimbursements/api', () => ({
  reimbursementsApi: {
    listClaims: (...args: unknown[]) => mockReimbursementsList(...args) as unknown,
  },
}))

vi.mock('@/modules/project-cash/projectCashApi', () => ({
  readCashAdvances: (...args: unknown[]) => mockReadCashAdvances(...args) as unknown,
}))

vi.mock('@/modules/warehouse/requests/requestApi', () => ({
  stockRequestsApi: () => ({
    list: (...args: unknown[]) => mockStockRequestsList(...args) as unknown,
  }),
}))

vi.mock('@/modules/warehouse/employee-equipment/fieldStockApi', () => ({
  fieldStockApi: () => ({
    read: (...args: unknown[]) => mockFieldStockRead(...args) as unknown,
  }),
}))

vi.mock('@/modules/warehouse/employee-equipment/api', () => ({
  employeeEquipmentApi: () => ({
    list: vi.fn().mockResolvedValue({ linked: true, requests: [], issued: [], total: 0 }),
  }),
}))

vi.mock('@/modules/notifications/api/notifications', () => ({
  isSafeNotificationPath: () => true,
  useMarkNotificationRead: () => ({ mutateAsync: vi.fn(), isPending: false, isError: false }),
  useNotificationBellState: () => ({ data: { rows: [] }, isPending: false, isError: false, refetch: vi.fn() }),
}))

vi.mock('@/modules/projects/projectApi', () => ({
  listProjects: vi.fn().mockResolvedValue({ count: 0, rows: [] }),
}))

vi.mock('@/modules/warehouse/catalog/catalogApi', () => ({
  readInventoryOverview: vi.fn().mockResolvedValue({
    activeWarehouses: 1,
    consumableTypes: 1,
    totalEquipment: 1,
    availableEquipment: 1,
    requestsPendingApproval: 0,
  }),
}))

vi.mock('@/modules/warehouse/router-float/routerFloatApi', () => ({
  readMyRouterFloat: (...args: unknown[]) => mockReadMyRouterFloat(...args) as unknown,
  readRouterFloatOverview: (...args: unknown[]) => mockReadRouterFloatOverview(...args) as unknown,
}))

vi.mock('@/modules/field-services/api/services', async () => {
  const actual = await vi.importActual<typeof import('@/modules/field-services/api/services')>(
    '@/modules/field-services/api/services',
  )
  return {
    ...actual,
    useServiceOverviewCounts: (...args: unknown[]) => mockUseServiceOverviewCounts(...args) as unknown,
    useServiceMonitorSnapshot: (...args: unknown[]) => mockUseServiceMonitorSnapshot(...args) as unknown,
    useServiceRequests: (...args: unknown[]) => mockUseServiceRequests(...args) as unknown,
    useServiceUrgentFlags: (...args: unknown[]) => mockUseServiceUrgentFlags(...args) as unknown,
    useServiceMotorbikes: (...args: unknown[]) => mockUseServiceMotorbikes(...args) as unknown,
    useServiceMotorbikeRequests: (...args: unknown[]) => mockUseServiceMotorbikeRequests(...args) as unknown,
    useMyAssignedRequests: (...args: unknown[]) => mockUseMyAssignedRequests(...args) as unknown,
    useServiceActivityWindow: (...args: unknown[]) => mockUseServiceActivityWindow(...args) as unknown,
  }
})

function makeAuth(roleKey: string, permissions: string[], displayName = 'Demo User') {
  return {
    status: 'authenticated',
    devPreviewRole: null,
    authEpoch: 1,
    session: { userId: `${roleKey}-1` },
    access: {
      profile: { id: `${roleKey}-1`, displayName, status: 'active' },
      isActive: true,
      roleKeys: [roleKey],
      permissionKeys: permissions,
    },
  }
}

function renderDashboard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Fixed Internet Dashboards & Activity Summary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPayrollList.mockResolvedValue([])
    mockReimbursementsList.mockResolvedValue({ linked: true, summary: null, items: [] })
    mockReadCashAdvances.mockResolvedValue([])
    mockUseServiceMotorbikes.mockReturnValue({ data: [], isPending: false, isError: false, refetch: vi.fn() })
    mockUseServiceMotorbikeRequests.mockReturnValue({ data: [], isPending: false, isError: false, refetch: vi.fn() })
    mockStockRequestsList.mockResolvedValue([])
    mockFieldStockRead.mockResolvedValue({ catalog: [], requests: [], router_allowance: 5 })
    mockUseAttendanceSetupOverview.mockReturnValue({
      data: { policy: { enabled: true } },
      isPending: false,
      isError: false,
    })
    mockReadAttendanceRegisterPage.mockResolvedValue({ rows: [], total_count: 0 })
    mockSupabaseFrom.mockImplementation(() => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        neq: () => chain,
        not: () => chain,
        in: () => chain,
        lt: () => chain,
        gte: () => chain,
        lte: () => chain,
        is: () => chain,
        order: () => chain,
        limit: () => chain,
        range: () => chain,
        abortSignal: () => chain,
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        then: (resolve: (value: { data: unknown[]; count: number; error: null }) => unknown) =>
          Promise.resolve({ data: [], count: 0, error: null }).then(resolve),
      }
      return chain
    })
    mockUseServiceOverviewCounts.mockReturnValue({
      isPending: false,
      isError: false,
      refetch: vi.fn(),
      data: {
        total_count: 0,
        installation: { total: 0, active: 0, submitted: 0, follow_up_required: 0, work_completed: 0, open_urgent_tickets: 0, open_urgent_flags: 0 },
        maintenance: { total: 0, active: 0, submitted: 0, follow_up_required: 0, work_completed: 0, open_urgent_tickets: 0, open_urgent_flags: 0 },
        queues: {
          intake_attention_count: 0,
          draft_count: 0,
          submitted_count: 0,
          assigned_count: 0,
          in_progress_count: 0,
          follow_up_required_count: 0,
          work_completed_count: 0,
          coordinator_reviewed_count: 0,
          reported_to_provider_count: 0,
          provider_confirmed_count: 0,
          cancelled_count: 0,
          open_urgent_tickets: 0,
          open_urgent_flags: 0,
        },
      },
    })
    mockUseServiceMonitorSnapshot.mockReturnValue({ data: undefined, isError: false, refetch: vi.fn() })
    mockUseServiceRequests.mockReturnValue({
      data: { total_count: 0, limit: 10, offset: 0, rows: [] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    mockUseServiceUrgentFlags.mockReturnValue({
      data: {
        total_count: 0,
        open_urgent_flags_count: 0,
        acknowledged_urgent_flags_count: 0,
        failed_delivery_flags_count: 0,
        limit: 6,
        offset: 0,
        rows: [],
      },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    mockUseMyAssignedRequests.mockReturnValue({
      data: {
        total_count: 0,
        active_count: 0,
        awaiting_review_count: 0,
        historical_count: 0,
        limit: 6,
        offset: 0,
        rows: [],
      },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    mockUseServiceActivityWindow.mockReturnValue({
      isPending: false,
      isError: false,
      refetch: vi.fn(),
      data: {
        today: '2026-11-26',
        yesterday: {
          fromDate: '2026-11-25',
          toDate: '2026-11-25',
          label: '25 Nov',
          submittedCount: 0,
          visitsCompletedCount: 2,
          providerConfirmedCount: 0,
        },
        last7Days: {
          fromDate: '2026-11-20',
          toDate: '2026-11-26',
          label: '20 Nov – 26 Nov',
          submittedCount: 4,
          visitsCompletedCount: 5,
          providerConfirmedCount: 3,
        },
      },
    })
  })

  it.each([
    ['2026-11-28T08:59:00Z', 'morning', 'Saturday, 28 November 2026', '2026-11-28'],
    ['2026-11-28T09:00:00Z', 'afternoon', 'Saturday, 28 November 2026', '2026-11-28'],
    ['2026-11-28T15:00:00Z', 'evening', 'Saturday, 28 November 2026', '2026-11-28'],
    ['2026-11-28T21:00:00Z', 'morning', 'Sunday, 29 November 2026', '2026-11-29'],
  ])('greets the signed-in employee using Kampala time at %s', (instant, period, label, day) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(instant))
      mockUseAuth.mockReturnValue(makeAuth('employee', [], ' Olivia Pope '))
      const { unmount } = renderDashboard()

      expect(screen.getByText('Good ' + period + ', Olivia')).toBeInTheDocument()
      expect(screen.getByText(label + ' · Kampala')).toHaveAttribute('datetime', day)
      unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders dedicated Finance today queues on the CFO dashboard and keeps empty cards un-tinted', async () => {
    mockReadCashAdvances.mockResolvedValue([
      {
        id: '00000000-0000-4000-8000-000000000301',
        project_id: '00000000-0000-4000-8000-000000000401',
        user_id: '00000000-0000-4000-8000-000000000501',
        entered_by: '00000000-0000-4000-8000-000000000501',
        purpose: 'Site materials',
        status: 'pending_approval',
        requested_at: '2026-11-28T08:00:00Z',
        amount_requested: 450000,
        projects: { name: 'Nakawa Tower' },
        profiles_user: { display_name: 'Moses Kato' },
      },
    ])
    mockPayrollList.mockResolvedValue([
      {
        id: '00000000-0000-4000-8000-000000000601',
        periodId: 'p1',
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        periodLabel: 'November 2026',
        runNumber: 1,
        runType: 'regular',
        sourceRunId: null,
        status: 'approved',
        reason: null,
        totalGross: 2000000,
        totalPaye: 200000,
        totalNssfEmployee: 100000,
        totalNssfEmployer: 200000,
        totalWht: 0,
        totalDeductions: 300000,
        totalNet: 1700000,
        approvedAt: '2026-11-28T10:00:00Z',
        items: [],
        payment: null,
      },
      {
        id: '00000000-0000-4000-8000-000000000602',
        periodId: 'p2',
        periodStart: '2027-01-01',
        periodEnd: '2027-01-31',
        periodLabel: 'January 2027',
        runNumber: 1,
        runType: 'regular',
        sourceRunId: null,
        status: 'draft',
        reason: null,
        totalGross: 1000000,
        totalPaye: 100000,
        totalNssfEmployee: 50000,
        totalNssfEmployer: 100000,
        totalWht: 0,
        totalDeductions: 150000,
        totalNet: 850000,
        approvedAt: null,
        items: [],
        payment: null,
      },
    ])

    mockUseAuth.mockReturnValue(makeAuth('cfo', ['payroll.read', 'cash_advances.view_all', 'cash_advances.manage'], 'Amina Okello'))
    renderDashboard()

    expect(await screen.findByRole('heading', { name: 'Finance today' })).toBeInTheDocument()
    const cashCard = await screen.findByRole('link', { name: /Project cash to review/i })
    expect(cashCard).toHaveClass('bg-amber-tint')
    const payrollCard = await screen.findByRole('link', { name: /Payroll ready to pay/i })
    expect(payrollCard).toHaveTextContent('1')
    expect(payrollCard).toHaveTextContent('1 draft in prep')
    expect(screen.queryByText('Reimbursements to settle')).not.toBeInTheDocument()
    expect(screen.queryByText('Stock approvals')).not.toBeInTheDocument()
    expect(await screen.findByText('Nakawa Tower')).toBeInTheDocument()
    expect(await screen.findByText('November 2026 · Run #1')).toBeInTheDocument()
    expect(screen.getByText('1 payroll draft in preparation')).toBeInTheDocument()
    expect(screen.getByText(/January 2027 · Run #1/i)).toBeInTheDocument()
  })

  it('keeps zero-count CFO cards neutral without warning background', async () => {
    mockUseAuth.mockReturnValue(makeAuth('cfo', ['payroll.read', 'cash_advances.view_all', 'reimbursements.read_all'], 'Amina Okello'))
    renderDashboard()

    const cashCard = await screen.findByRole('link', { name: /Project cash to review/i })
    await waitFor(() => {
      expect(cashCard).toHaveTextContent('0')
    })
    expect(cashCard).not.toHaveClass('bg-amber-tint')
  })

  it('renders Service Desk cards strictly matching intake queues without calling monitor snapshot', () => {
    mockUseAuth.mockReturnValue(
      makeAuth('service_desk', ['service_requests.intake', 'service_requests.read', 'service_requests.report_provider']),
    )
    mockUseServiceOverviewCounts.mockReturnValue({
      isError: false,
      refetch: vi.fn(),
      data: {
        total_count: 24,
        installation: { total: 12, active: 5, submitted: 1, follow_up_required: 0, work_completed: 1, open_urgent_tickets: 0, open_urgent_flags: 0 },
        maintenance: { total: 12, active: 4, submitted: 1, follow_up_required: 1, work_completed: 1, open_urgent_tickets: 1, open_urgent_flags: 1 },
        queues: {
          intake_attention_count: 4,
          draft_count: 2,
          submitted_count: 2,
          assigned_count: 4,
          in_progress_count: 3,
          follow_up_required_count: 1,
          work_completed_count: 1,
          coordinator_reviewed_count: 3,
          ready_to_report_count: 4,
          incoming_today_count: 5,
          closed_today_count: 2,
          reported_to_provider_count: 1,
          provider_confirmed_count: 6,
          cancelled_count: 0,
          open_urgent_tickets: 1,
          open_urgent_flags: 1,
        },
      },
    })

    renderDashboard()

    expect(screen.getByText(/^Good (morning|afternoon|evening), Demo$/)).toBeInTheDocument()
    expect(mockUseServiceMonitorSnapshot).toHaveBeenCalledWith(false)
    expect(screen.getByRole('link', { name: /Incoming today.*5/i })).toHaveAttribute(
      'href',
      '/services/intake?queue=incoming_today',
    )
    expect(screen.getByRole('link', { name: /Ready to report.*4/i })).toHaveAttribute(
      'href',
      '/services/intake?queue=ready_to_report',
    )
    expect(screen.getByRole('link', { name: /Awaiting provider confirmation.*1/i })).toHaveAttribute(
      'href',
      '/services/intake?queue=reported_to_provider',
    )
    expect(screen.getByRole('link', { name: /Closed today.*2/i })).toHaveAttribute(
      'href',
      '/services/intake?queue=closed_today',
    )

    expect(screen.getByRole('link', { name: 'New Ticket' })).toHaveAttribute('href', '/services/intake/new')
    expect(screen.getByRole('link', { name: '2 awaiting assignment' })).toHaveAttribute('href', '/services/intake?queue=queued')
    expect(screen.getByRole('link', { name: '7 with the field team' })).toHaveAttribute('href', '/services/intake?queue=ongoing')
    expect(screen.getByRole('link', { name: '2 drafts to submit' })).toHaveAttribute('href', '/services/intake?queue=draft')
    expect(screen.getByText('Yesterday · 25 Nov')).toBeInTheDocument()
  })

  it('includes overdue in-progress non-urgent tickets in Coordinator Needs attention now', async () => {
    mockUseAuth.mockReturnValue(
      makeAuth(
        'service_coordinator',
        [
          'service_requests.read',
          'service_requests.dispatch',
          'service_requests.review',
          'service_requests.monitor',
          'router_float.read',
        ],
        'Sarah Nakato',
      ),
    )
    mockUseServiceOverviewCounts.mockReturnValue({
      isError: false,
      refetch: vi.fn(),
      data: {
        total_count: 24,
        installation: { total: 12, active: 5, submitted: 2, follow_up_required: 0, work_completed: 1, open_urgent_tickets: 1, open_urgent_flags: 1 },
        maintenance: { total: 12, active: 4, submitted: 0, follow_up_required: 1, work_completed: 2, open_urgent_tickets: 0, open_urgent_flags: 0 },
        queues: {
          intake_attention_count: 2,
          draft_count: 1,
          submitted_count: 2,
          assigned_count: 5,
          in_progress_count: 2,
          follow_up_required_count: 1,
          work_completed_count: 3,
          coordinator_reviewed_count: 4,
          reported_to_provider_count: 2,
          provider_confirmed_count: 4,
          cancelled_count: 0,
          open_urgent_tickets: 1,
          open_urgent_flags: 1,
        },
      },
    })
    mockUseServiceMonitorSnapshot.mockReturnValue({
      isError: false,
      refetch: vi.fn(),
      data: {
        generated_at: '2026-11-26T08:00:00Z',
        unassigned_count: 2,
        assigned_count: 5,
        in_progress_count: 2,
        follow_up_count: 1,
        review_pending_count: 3,
        reported_pending_confirm_count: 6,
        overdue_count: 1,
        open_urgent_flags_count: 1,
        acknowledged_urgent_flags_count: 0,
      },
    })
    mockUseServiceRequests.mockImplementation((filters: { overdueOnly?: boolean } = {}) => {
      if (filters.overdueOnly) {
        return {
          isPending: false,
          isError: false,
          refetch: vi.fn(),
          data: {
            total_count: 1,
            limit: 6,
            offset: 0,
            rows: [
              {
                id: '00000000-0000-4000-8000-000000000999',
                internal_code: 'SRV-2026-OVERDUE',
                provider_name: 'Liquid Fiber',
                provider_reference: 'LF-OVD-99',
                request_type: 'maintenance',
                priority: 'high',
                site_name: 'Ntinda Backhaul',
                area_label: 'Ntinda',
                status: 'in_progress',
                received_source: 'provider_email',
                provider_received_at: '2026-11-24T06:00:00Z',
                provider_deadline_at: '2026-11-25T10:00:00Z',
                submitted_at: '2026-11-24T06:05:00Z',
                accepted_at: '2026-11-24T06:10:00Z',
                assigned_at: '2026-11-24T06:15:00Z',
                work_completed_at: null,
                coordinator_reviewed_at: null,
                reported_to_provider_at: null,
                provider_confirmed_at: null,
                intake_owner_profile_id: 'desk-1',
                accepted_by_profile_id: 'coord-1',
                lead_profile_id: 'tech-1',
                lead_name: 'Isaac Ssemanda',
                assistant_count: 0,
                open_urgent_count: 0,
                highest_urgent_status: 'none',
                version: 2,
              },
            ],
          },
        }
      }
      return {
        isPending: false,
        isError: false,
        refetch: vi.fn(),
        data: { total_count: 0, limit: 10, offset: 0, rows: [] },
      }
    })
    mockReadRouterFloatOverview.mockResolvedValue({
      cap: 5,
      technicians: [],
      available_routers: [],
      active_float: [
        {
          custody_id: '00000000-0000-4000-8000-000000000001',
          equipment_asset_id: '00000000-0000-4000-8000-000000000002',
          model_name: 'Huawei HG8245H5',
          serial_number: 'SN-1',
          mac_address: null,
          float_state: 'faulty_to_return',
          custodian_profile_id: '00000000-0000-4000-8000-000000000003',
          custodian_name: 'Isaac Ssemanda',
          warehouse_id: '00000000-0000-4000-8000-000000000004',
          warehouse_name: 'Kampala Central',
          issued_at: '2026-11-25T10:00:00Z',
          confirmed_at: null,
          faulty_reported_at: '2026-11-25T12:00:00Z',
          faulty_notes: 'No power',
        },
      ],
    })

    renderDashboard()

    expect(screen.getByRole('link', { name: /Awaiting Assignment.*2/i })).toHaveAttribute(
      'href',
      '/services/dispatch?status=submitted',
    )
    expect(screen.getByRole('link', { name: /Urgent Escalations.*1/i })).toHaveAttribute(
      'href',
      '/services/dispatch?urgent=1',
    )
    expect(screen.getByRole('link', { name: /Overdue SLA.*1/i })).toHaveAttribute(
      'href',
      '/services/monitor?bucket=overdue',
    )
    expect(screen.getByRole('link', { name: /Follow-Up Needed.*1/i })).toHaveAttribute(
      'href',
      '/services/dispatch?status=follow_up_required',
    )
    expect(screen.queryByRole('link', { name: /Awaiting Review/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Ready to Report/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Awaiting Provider Confirmation/i })).not.toBeInTheDocument()

    // Overdue non-urgent in_progress ticket appears inside Needs attention now with explicit priority label
    expect(screen.getByText('SRV-2026-OVERDUE')).toBeInTheDocument()
    expect(screen.getByText('High priority')).toBeInTheDocument()
    expect(screen.getByText('Check SLA')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText(/Router handover issues/i)).toBeInTheDocument()
    })
  })

  it('filters closed provider-confirmed tickets out of Field Technician active jobs and separates Awaiting Review', async () => {
    mockUseAuth.mockReturnValue(
      makeAuth('service_technician', ['service_visits.read_assigned', 'service_visits.work_assigned'], 'Isaac Ssemanda'),
    )
    mockUseMyAssignedRequests.mockReturnValue({
      isPending: false,
      isError: false,
      refetch: vi.fn(),
      data: {
        active_count: 1,
        awaiting_review_count: 2,
        historical_count: 21,
        limit: 6,
        offset: 0,
        rows: [
          {
            id: '00000000-0000-4000-8000-000000000101',
            internal_code: 'SRV-2026-0025',
            request_type: 'installation',
            priority: 'high',
            site_name: 'Kololo Demo Villa',
            area_label: 'Kololo',
            status: 'in_progress',
            provider_name: 'Roke Telkom',
            provider_deadline_at: null,
            is_active_assignment: true,
            assignment_bucket: 'active',
            my_role: 'lead',
            open_visit_id: null,
            open_urgent_count: 0,
            version: 1,
          },
          {
            // Retained active crew on a closed ticket must NOT appear in technician active jobs
            id: '00000000-0000-4000-8000-000000000102',
            internal_code: 'SRV-2026-CONFIRMED',
            request_type: 'installation',
            priority: 'normal',
            site_name: 'Closed Retention Test',
            area_label: 'Ntinda',
            status: 'provider_confirmed',
            provider_name: 'Roke Telkom',
            provider_deadline_at: null,
            is_active_assignment: true,
            my_role: 'lead',
            open_visit_id: null,
            open_urgent_count: 0,
            version: 5,
          },
        ],
      },
    })
    mockReadMyRouterFloat.mockResolvedValue({
      cap: 5,
      pending_count: 1,
      confirmed_count: 3,
      faulty_count: 0,
      active_total: 4,
      remaining_slots: 1,
      items: [],
    })

    renderDashboard()

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /My Equipment.*Ready to Install.*3/i })).toHaveAttribute('href', '/my/assets')
    })
    expect(screen.getByRole('link', { name: /My Active Jobs.*1/i })).toHaveAttribute(
      'href',
      '/services/my-jobs?section=active',
    )
    expect(screen.getByRole('link', { name: /With Service Desk.*2/i })).toHaveAttribute(
      'href',
      '/services/my-jobs?section=awaiting_review',
    )
    expect(screen.getByRole('link', { name: /Past Jobs \(21\)/i })).toHaveAttribute(
      'href',
      '/services/my-jobs?section=historical',
    )
    expect(screen.getByText('4 / 5')).toBeInTheDocument()
    expect(screen.getByText(/Pending pickup: 1 · Faulty: 0/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'My field jobs today' })).toBeInTheDocument()
    expect(screen.getByText('SRV-2026-0025')).toBeInTheDocument()
    expect(screen.queryByText('SRV-2026-CONFIRMED')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Next job' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Work tools' }).closest('.hidden.lg\\:block')).not.toBeNull()
  })

  it('renders Projects today queues on the Project Manager dashboard', async () => {
    mockSupabaseFrom.mockImplementation((table: string) => {
      const makeChain = (result: { data: unknown; count: number; error: null }) => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          neq: () => chain,
          in: () => chain,
          lt: () => chain,
          gte: () => chain,
          lte: () => chain,
          is: () => chain,
          order: () => chain,
          limit: () => chain,
          range: () => chain,
          abortSignal: () => Promise.resolve(result),
        }
        return chain
      }
      if (table === 'daily_updates') {
        return makeChain({
          data: [
            {
              id: '00000000-0000-4000-8000-000000000701',
              project_id: '00000000-0000-4000-8000-000000000801',
              update_date: '2026-11-28',
              summary: 'Foundation curing completed',
              projects: { name: 'Nakawa Tower' },
            },
          ],
          count: 1,
          error: null,
        })
      }
      if (table === 'project_assignments') {
        return makeChain({
          data: [
            {
              project_id: '00000000-0000-4000-8000-000000000801',
              role_on_project: 'pm',
              projects: {
                name: 'Nakawa Tower',
                status: 'active',
                expected_end_date: '2026-12-10',
                health_status: 'on_track',
              },
            },
          ],
          count: 1,
          error: null,
        })
      }
      return makeChain({ data: [], count: 0, error: null })
    })

    mockUseAuth.mockReturnValue(
      makeAuth('project_manager', ['projects.read', 'daily_updates.endorse', 'inventory.request', 'cash_advances.request'], 'Grace Lule'),
    )
    renderDashboard()

    expect(await screen.findByRole('heading', { name: 'Projects today' })).toBeInTheDocument()
    expect(await screen.findByText('Foundation curing completed', { exact: false })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /Endorse Nakawa Tower/i })).toBeInTheDocument()
  })

  it('renders 4 compact top cards, yesterday-first pulse, Site Build, Fleet, and top weekly spend on the MD dashboard', async () => {
    mockUseServiceOverviewCounts.mockReturnValue({
      isPending: false,
      isError: false,
      refetch: vi.fn(),
      data: {
        total_count: 10,
        installation: { total: 5, active: 2, submitted: 1, follow_up_required: 0, work_completed: 1, open_urgent_tickets: 0, open_urgent_flags: 0 },
        maintenance: { total: 5, active: 3, submitted: 1, follow_up_required: 0, work_completed: 0, open_urgent_tickets: 0, open_urgent_flags: 0 },
        queues: {
          intake_attention_count: 0,
          draft_count: 0,
          submitted_count: 2,
          assigned_count: 3,
          in_progress_count: 2,
          follow_up_required_count: 0,
          work_completed_count: 1,
          coordinator_reviewed_count: 0,
          reported_to_provider_count: 0,
          provider_confirmed_count: 4,
          cancelled_count: 0,
          open_urgent_tickets: 0,
          open_urgent_flags: 0,
        },
      },
    })
    mockReadRouterFloatOverview.mockResolvedValue({
      cap: 5,
      technicians: [],
      available_routers: [{ id: 'r1' }],
      active_float: [],
    })
    mockUseServiceMotorbikes.mockReturnValue({
      data: [
        { id: 'b1', number_plate: 'UFL 204B', holder_profile_id: 'tech-1', condition: 'good' },
        { id: 'b2', number_plate: 'UFK 715A', holder_profile_id: null, condition: 'good' },
        { id: 'b3', number_plate: 'UFM 604K', holder_profile_id: null, condition: 'out_of_service' },
      ],
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    mockReadCashAdvances.mockResolvedValue([
      {
        id: '00000000-0000-4000-8000-000000000701',
        project_id: '00000000-0000-4000-8000-000000000801',
        user_id: '00000000-0000-4000-8000-000000000901',
        entered_by: '00000000-0000-4000-8000-000000000901',
        purpose: 'Tower foundation',
        status: 'disbursed',
        requested_at: new Date().toISOString(),
        disbursed_at: new Date().toISOString(),
        amount_requested: 1200000,
        amount_disbursed: 1200000,
        projects: { name: 'Nansana Tower' },
      },
    ])
    mockSupabaseFrom.mockImplementation((table: string) => {
      const makeChain = (res: unknown) => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          neq: () => chain,
          not: () => chain,
          in: () => chain,
          lt: () => chain,
          gte: () => chain,
          lte: () => chain,
          is: () => chain,
          order: () => chain,
          limit: () => chain,
          range: () => chain,
          abortSignal: () => chain,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          then: (resolve: (value: unknown) => unknown) => Promise.resolve(res).then(resolve),
        }
        return chain
      }
      if (table === 'projects') {
        return makeChain({ data: [{ id: 'p-1', name: 'Nansana Tower' }], count: 1, error: null })
      }
      return makeChain({ data: [], count: 0, error: null })
    })
    mockUseAuth.mockReturnValue(
      makeAuth(
        'managing_director',
        ['service_requests.read', 'service_requests.monitor', 'projects.read_all', 'daily_updates.read_all', 'inventory.read', 'router_float.read', 'cash_advances.view_all'],
        'Joel Akello',
      ),
    )
    renderDashboard()

    expect(await screen.findByRole('heading', { name: 'Operations overview' })).toBeInTheDocument()
    const queuesSection = screen.getByRole('region', { name: 'Work queues' })
    const pulseHeading = screen.getByRole('heading', { name: 'Operational pulse' })
    expect(queuesSection.compareDocumentPosition(pulseHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(queuesSection).toHaveTextContent('Overdue tickets')
    expect(queuesSection).toHaveTextContent('Missing updates')
    expect(queuesSection).toHaveTextContent('Past target')
    expect(queuesSection).toHaveTextContent('Motorbikes ready')
    expect(queuesSection).not.toHaveTextContent('Faulty routers to return')
    expect(screen.getByText('Pending now')).toBeInTheDocument()
    expect(screen.getByText('Yesterday · 25 Nov')).toBeInTheDocument()
    expect(screen.getByText(/Last 7 days \(20 Nov – 26 Nov\):/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Site Build' })).toHaveTextContent('Nansana Tower')
    })
    expect(await screen.findByText(/Top spend \(7d\):/i)).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: '1 / 3' })).toHaveAttribute('href', '/inventory/motorbikes')
    expect(await screen.findByRole('link', { name: '1 / 1' })).toHaveAttribute('href', '/inventory/equipment')
    expect(await screen.findByRole('link', { name: '1 HQ · 0 field' })).toHaveAttribute('href', '/inventory/router-float')
  })

  it('shows latest recorded attendance day on HR dashboard when live clock-ins are paused', async () => {
    mockUseAttendanceSetupOverview.mockReturnValue({
      data: { policy: { enabled: false } },
      isPending: false,
      isError: false,
    })
    mockReadAttendanceRegisterPage.mockResolvedValue({
      total_count: 1,
      rows: [
        {
          employee_id: 'emp-1',
          employee_name: 'Grace Lule',
          department_name: 'Projects',
          local_date: '2026-11-26',
          timezone: 'Africa/Kampala',
          clock_in_at: '2026-11-26T05:10:00Z',
          punctuality: 'on_time',
          effective_state: 'clocked_in',
        },
      ],
    })
    mockSupabaseFrom.mockImplementation((table: string) => {
      const makeChain = (singleData: unknown) => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          neq: () => chain,
          not: () => chain,
          in: () => chain,
          lt: () => chain,
          gte: () => chain,
          lte: () => chain,
          is: () => chain,
          order: () => chain,
          limit: () => chain,
          range: () => chain,
          abortSignal: () => chain,
          maybeSingle: () => Promise.resolve({ data: singleData, error: null }),
          then: (resolve: (value: { data: unknown[]; count: number; error: null }) => unknown) =>
            Promise.resolve({ data: [], count: 0, error: null }).then(resolve),
        }
        return chain
      }
      if (table === 'attendance_days') return makeChain({ local_date: '2026-11-26' })
      return makeChain(null)
    })

    mockUseAuth.mockReturnValue(
      makeAuth('hr_admin', ['attendance.read_all', 'attendance.manage', 'leave.manage', 'employees.read'], 'Faith Namusoke'),
    )
    renderDashboard()

    expect(await screen.findByText(/Showing the latest recorded attendance day \(26 Nov\)/i)).toBeInTheDocument()
    const clockedInCard = await screen.findByRole('link', { name: /Clocked in/i })
    await waitFor(() => {
      expect(clockedInCard).toHaveTextContent('1')
      expect(clockedInCard).toHaveTextContent('Latest recorded · 26 Nov')
    })
  })

  it('includes My Training and My Performance in Work tools for general employees', () => {
    mockUseAuth.mockReturnValue(
      makeAuth(
        'employee',
        [
          'attendance.clock_self',
          'attendance.read_self',
          'leave.read_self',
          'payroll.self_read',
          'training.read_self',
          'performance.read_self',
        ],
        'Olivia Pope',
      ),
    )

    renderDashboard()

    expect(screen.getByRole('heading', { name: 'Work tools' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /My Training/i })).toHaveAttribute('href', '/my/training')
    expect(screen.getByRole('link', { name: /My Performance/i })).toHaveAttribute('href', '/my/performance')
  })

  it('formats server activity summary labels and preserves repeat visit counts', () => {
    const formatted = formatServiceActivitySummary({
      today: '2026-11-26',
      yesterday: {
        from_date: '2026-11-25',
        to_date: '2026-11-25',
        submitted_count: 0,
        visits_completed_count: 2,
        provider_confirmed_count: 0,
      },
      last_7_days: {
        from_date: '2026-11-20',
        to_date: '2026-11-26',
        submitted_count: 4,
        visits_completed_count: 7,
        provider_confirmed_count: 3,
      },
    })

    expect(formatted.yesterday.label).toBe('25 Nov')
    expect(formatted.yesterday.visitsCompletedCount).toBe(2)
    expect(formatted.last7Days.label).toBe('20 Nov – 26 Nov')
    expect(formatted.last7Days.visitsCompletedCount).toBe(7)
  })

  it('includes technician field stock requests in Warehouse Manager Pending requests count and list ordered approvals first', async () => {
    const techPendingId = 'f1000000-0000-4000-8000-000000000001'
    const techApprovedId = 'f1000000-0000-4000-8000-000000000002'
    const techDoneId = 'f1000000-0000-4000-8000-000000000003'
    const projPendingId = 'p1000000-0000-4000-8000-000000000001'

    mockUseAuth.mockReturnValue(
      makeAuth(
        'warehouse_manager',
        ['inventory.read', 'inventory.issue', 'inventory.equipment.read', 'inventory.consumables.read', 'router_float.read'],
        'Ruth Namono',
      ),
    )
    mockStockRequestsList.mockResolvedValue([
      {
        id: projPendingId,
        project_name: 'Ntinda Fiber Build',
        requester_name: 'Project Lead',
        requester_role: 'Coordinator',
        status: 'pending_approval',
        escalated_to_cfo: false,
        total_estimated_value: 200000,
        created_at: '2026-12-04T07:00:00Z',
      },
    ])
    mockFieldStockRead.mockResolvedValue({
      catalog: [],
      router_allowance: 5,
      requests: [
        {
          id: techApprovedId,
          warehouse_id: 'w1',
          warehouse_name: 'Kampala Central',
          requester_name: 'Daniel Okello',
          status: 'approved',
          finance_value: null,
          created_at: '2026-12-04T06:00:00Z',
          approved_at: '2026-12-04T07:30:00Z',
          handed_over_at: null,
          lines: [{ id: 'l2', kind: 'router', item_key: 'Huawei HG8245H5', name: 'Huawei HG8245H5', quantity: 1, serials: ['SN-002'] }],
        },
        {
          id: techPendingId,
          warehouse_id: 'w1',
          warehouse_name: 'Kampala Central',
          requester_name: 'Daniel Okello',
          status: 'requested',
          finance_value: null,
          created_at: '2026-12-04T08:00:00Z',
          approved_at: null,
          handed_over_at: null,
          lines: [{ id: 'l1', kind: 'router', item_key: 'Huawei HG8245H5', name: 'Huawei HG8245H5', quantity: 2, serials: [] }],
        },
        {
          id: techDoneId,
          warehouse_id: 'w1',
          warehouse_name: 'Kampala Central',
          requester_name: 'Old Tech',
          status: 'handed_over',
          finance_value: null,
          created_at: '2026-12-03T08:00:00Z',
          approved_at: '2026-12-03T09:00:00Z',
          handed_over_at: '2026-12-03T10:00:00Z',
          lines: [{ id: 'l3', kind: 'tool', item_key: 'Crimper', name: 'Crimper', quantity: 1, serials: ['TL-1'] }],
        },
      ],
    })
    mockReadRouterFloatOverview.mockResolvedValue({
      cap: 5,
      technicians: [],
      available_routers: [],
      active_float: [],
    })

    renderDashboard()

    expect(await screen.findByText(/Daniel Okello — 2 × Huawei HG8245H5/i)).toBeInTheDocument()
    const pendingCard = screen.getByRole('link', { name: /Pending requests.*3/i })
    expect(pendingCard).toHaveTextContent('3')

    const queuePanel = screen.getByRole('heading', { name: 'Pending requests' }).closest('section')!
    const links = Array.from(queuePanel.querySelectorAll('a[href*="/inventory/requests"]'))
    expect(links.some((a) => a.getAttribute('href') === `/inventory/requests?request=${techPendingId}`)).toBe(true)
    expect(links.some((a) => a.getAttribute('href') === `/inventory/requests?request=${techApprovedId}`)).toBe(true)
    expect(queuePanel.textContent).not.toContain('Old Tech')
    // Approval appears before Approved pickup inside Pending requests
    const text = queuePanel.textContent ?? ''
    expect(text.indexOf('2 × Huawei HG8245H5')).toBeLessThan(text.indexOf('1 × Huawei HG8245H5'))
  })

  it('displays uncapped server pending_count on Ruth Pending requests card even when requests list is capped', async () => {
    mockUseAuth.mockReturnValue(
      makeAuth(
        'warehouse_manager',
        ['inventory.read', 'inventory.issue'],
        'Ruth Namono',
      ),
    )
    mockStockRequestsList.mockResolvedValue([])
    mockFieldStockRead.mockResolvedValue({
      catalog: [],
      router_allowance: 5,
      pending_count: 105,
      requests: [
        {
          id: 'f2000000-0000-4000-8000-000000000001',
          warehouse_id: 'w1',
          warehouse_name: 'Kampala Central',
          requester_name: 'Daniel Okello',
          status: 'requested',
          finance_value: null,
          created_at: '2026-12-04T08:00:00Z',
          approved_at: null,
          handed_over_at: null,
          lines: [{ id: 'l1', kind: 'router', item_key: 'Huawei HG8245H5', name: 'Huawei HG8245H5', quantity: 1, serials: [] }],
        },
      ],
    })

    renderDashboard()

    const pendingCard = await screen.findByRole('link', { name: /Pending requests.*105/i })
    expect(pendingCard).toHaveTextContent('105')
  })
})
