import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resetProtectedSessionRegistryForTest } from '@/lib/idempotency/pendingOperations'
import { WarehouseRequestDetailPage, WarehouseRequestsPage } from './WarehouseRequests'

const fixtures = {
  request: 'a9000000-0000-4000-8000-000000000001',
  project: 'a9000000-0000-4000-8000-000000000002',
  asset: 'a9000000-0000-4000-8000-000000000003',
  warehouse: 'a9000000-0000-4000-8000-000000000004',
  row: 'a9000000-0000-4000-8000-000000000005',
  profile: 'a9000000-0000-4000-8000-000000000006',
  unrelated: 'a9000000-0000-4000-8000-000000000007',
}
const { rpc, from } = vi.hoisted(() => ({
  rpc: vi.fn<(name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: null }>>(),
  from: vi.fn(),
}))

let permissions: string[]
let role: string
let status: string
let escalated: boolean
let issuedQuantity: number
let includeEquipment: boolean
let includeConsumables: boolean

vi.mock('@/modules/auth/AuthProvider', () => ({
  useAuth: () => ({
    status: 'authenticated',
    authEpoch: 1,
    session: { userId: fixtures.profile },
    access: { profile: { id: fixtures.profile }, permissionKeys: permissions, roleKeys: [role] },
  }),
}))
vi.mock('@/lib/supabase/client', () => ({ getSupabaseClient: () => ({ rpc, from }) }))

function mountEntry(entry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/inventory/requests" element={<WarehouseRequestsPage />} />
            <Route path="/inventory/requests/:requestId" element={<WarehouseRequestDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  }
}

function mount(id?: string) {
  return mountEntry('/inventory/requests' + (id ? '/' + id : ''))
}

describe('warehouse requests', () => {
  beforeEach(() => {
    resetProtectedSessionRegistryForTest()
    status = 'pending_approval'
    issuedQuantity = 0
    includeEquipment = true
    includeConsumables = false
    escalated = false
    role = 'coordinator'
    permissions = ['inventory.read', 'inventory.request']
    rpc.mockReset()
    from.mockReset()
    rpc.mockImplementation((name) => Promise.resolve({
      error: null,
      data: name === 'rpc_list_stock_requests' ? [{
        id: fixtures.request, project_name: 'Tower 4', requester_name: 'QA Coordinator',
        requester_role: 'Coordinator', status, escalated_to_cfo: escalated, total_estimated_value: 100000,
        created_at: '2026-11-15T13:00:00+03:00',
      }] : name === 'rpc_request_stock' ? fixtures.request : null,
    }))
    from.mockImplementation((table: string) => {
      const records: Record<string, unknown[]> = {
        projects: [{ id: fixtures.project, name: 'Tower 4' }, { id: fixtures.unrelated, name: 'Unassigned Tower' }],
        project_assignments: [{ project_id: fixtures.project }],
        equipment_assets: [{ id: fixtures.asset, model_name: 'Splicer', serial_number: 'SP-1', is_sensitive: true }],
        consumable_items: [],
        warehouses: [{ id: fixtures.warehouse, name: 'Main depot' }],
        stock_request_items: [
          ...(includeEquipment ? [{
            id: fixtures.row, quantity: 1, quantity_issued: issuedQuantity, estimated_unit_price: 100000,
            expected_return_date: '2027-01-01', consumable_items: null,
            equipment_assets: { model_name: 'Splicer', serial_number: 'SP-1' },
          }] : []),
          ...(includeConsumables ? [{
            id: 'a9000000-0000-4000-8000-000000000008', quantity: 5, quantity_issued: 0, estimated_unit_price: 2000,
            expected_return_date: null, consumable_items: { name: 'Cable ties', sku: 'CT-1', unit_of_measure: 'pack' },
            equipment_assets: null,
          }] : []),
        ],
      }
      const response = Promise.resolve({ data: records[table], error: null })
      ;(from as unknown as { eqCalls?: unknown[][] }).eqCalls ??= []
      const eq = vi.fn((col: string, val: unknown) => {
        if (table === 'equipment_assets') {
          ;(from as unknown as { eqCalls: unknown[][] }).eqCalls.push([col, val])
        }
        return builder
      })
      const builder = { select: () => builder, eq, in: () => builder, is: () => builder,
        order: () => builder, then: response.then.bind(response) }
      return builder
    })
  })

  it('lets the MD inspect a stock request without creation, approval or issue actions', async () => {
    role = 'managing_director'
    permissions = ['inventory.read', 'inventory.read_all']
    mount()
    const request = await screen.findByRole('link', { name: /Tower 4/ })
    expect(screen.queryByRole('button', { name: 'New stock request' })).not.toBeInTheDocument()
    fireEvent.click(request)
    expect(await screen.findByText('Splicer')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Request actions' })).not.toBeInTheDocument()
  })

  it('submits a serialized equipment request only for an assigned project', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'New stock request' }))
    const form = within(screen.getByRole('dialog'))
    await form.findByRole('option', { name: 'Tower 4' })
    expect(form.queryByRole('option', { name: 'Unassigned Tower' })).not.toBeInTheDocument()
    fireEvent.change(form.getByLabelText('Project'), { target: { value: fixtures.project } })
    fireEvent.change(form.getByLabelText('Item type'), { target: { value: 'equipment' } })
    fireEvent.change(form.getByLabelText('Item'), { target: { value: fixtures.asset } })
    fireEvent.change(form.getByLabelText('Expected return date'), { target: { value: '2027-01-01' } })
    fireEvent.click(form.getByRole('button', { name: 'Add item' }))
    fireEvent.click(form.getByRole('button', { name: 'Submit request' }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('rpc_request_stock', {
      p_project_id: fixtures.project,
      p_items: [{ consumable_item_id: null, equipment_asset_id: fixtures.asset, quantity: 1, expected_return_date: '2027-01-01' }],
    }))
    expect((from as unknown as { eqCalls?: unknown[][] }).eqCalls).toContainEqual(['asset_kind', 'general'])
  })

  it('keeps escalated approval with the finance permission', async () => {
    permissions = ['inventory.read', 'inventory.issue']
    role = 'warehouse_manager'
    escalated = true
    mount(fixtures.request)
    expect(await screen.findByText('CFO approval required')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve request' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Issue remaining items' })).not.toBeInTheDocument()
  })

  it('lets finance approve an escalated request without issuing stock', async () => {
    permissions = ['inventory.read', 'inventory.approve']
    role = 'cfo'
    escalated = true
    mount(fixtures.request)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve request' }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('rpc_approve_stock_request', { p_request_id: fixtures.request }))
    expect(screen.queryByRole('button', { name: 'Issue remaining items' })).not.toBeInTheDocument()
  })

  it('uses the canonical per-item issue path for an approved request', async () => {
    permissions = ['inventory.read', 'inventory.issue']
    role = 'warehouse_manager'
    status = 'approved'
    mount(fixtures.request)
    await screen.findByRole('option', { name: 'Main depot' })
    fireEvent.change(screen.getByLabelText('Issue from warehouse'), { target: { value: fixtures.warehouse } })
    fireEvent.change(screen.getByLabelText('Issue condition'), { target: { value: 'Inspected and working' } })
    fireEvent.click(screen.getByRole('button', { name: 'Issue Splicer' }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('rpc_issue_request_item', {
      p_request_item_id: fixtures.row, p_warehouse_id: fixtures.warehouse, p_issue_condition: 'Inspected and working',
    }))
  })

  it('offers per-line issue for equipment only on a mixed request', async () => {
    permissions = ['inventory.read', 'inventory.issue']
    role = 'warehouse_manager'
    status = 'approved'
    includeConsumables = true
    mount(fixtures.request)

    expect(await screen.findByRole('button', { name: 'Issue Splicer' })).toBeInTheDocument()
    expect(screen.getByText('Cable ties')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Issue Cable ties' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Issue condition')).toBeInTheDocument()
  })

  it('issues a consumables-only request with the remaining-items action', async () => {
    permissions = ['inventory.read', 'inventory.issue']
    role = 'warehouse_manager'
    status = 'approved'
    includeEquipment = false
    includeConsumables = true
    mount(fixtures.request)

    await screen.findByRole('option', { name: 'Main depot' })
    expect(screen.queryByLabelText('Issue condition')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Issue from warehouse'), { target: { value: fixtures.warehouse } })
    fireEvent.click(screen.getByRole('button', { name: 'Issue remaining items' }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('rpc_issue_stock', {
      p_request_id: fixtures.request,
      p_warehouse_id: fixtures.warehouse,
    }))
    expect(rpc.mock.calls.some(([name]) => name === 'rpc_issue_request_item')).toBe(false)
  })

  it('keeps an inaccessible request out of view and skips its item query', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    mount(fixtures.request)
    expect(await screen.findByText('Stock request unavailable')).toBeInTheDocument()
    expect(from).not.toHaveBeenCalled()
  })

  it('shows Ruth a unified filterable Stock Requests table ordered Pending -> Approved -> Completed, deep-links ?request=, and displays serials one per line', async () => {
    permissions = ['inventory.read', 'inventory.issue']
    role = 'warehouse_manager'
    const pendingId = 'b9000000-0000-4000-8000-000000000001'
    const approvedId = 'b9000000-0000-4000-8000-000000000002'
    const handedOverId = 'b9000000-0000-4000-8000-000000000003'
    const line1Id = 'b9000000-0000-4000-8000-000000000011'
    const line2Id = 'b9000000-0000-4000-8000-000000000012'
    const line3Id = 'b9000000-0000-4000-8000-000000000013'
    const sn1Id = 'b9000000-0000-4000-8000-000000000021'
    const sn2Id = 'b9000000-0000-4000-8000-000000000022'

    rpc.mockImplementation((name: string) => {
      if (name === 'rpc_list_stock_requests') {
        return Promise.resolve({
          error: null,
          data: [{
            id: fixtures.request,
            project_name: 'Tower 4 Build',
            requester_name: 'Project Coord',
            requester_role: 'Coordinator',
            status: 'fulfilled',
            escalated_to_cfo: false,
            total_estimated_value: 150000,
            created_at: '2026-12-01T10:00:00+03:00',
          }],
        })
      }
      if (name === 'rpc_read_field_stock') {
        return {
          abortSignal: () => Promise.resolve({
            error: null,
            data: {
              catalog: [],
              router_allowance: 5,
              requests: [
                {
                  id: handedOverId,
                  warehouse_id: fixtures.warehouse,
                  warehouse_name: 'Kampala Central',
                  requester_name: 'Old Request Tech',
                  status: 'handed_over',
                  finance_value: null,
                  created_at: '2026-12-04T09:00:00Z',
                  approved_at: '2026-12-04T09:10:00Z',
                  handed_over_at: '2026-12-04T09:20:00Z',
                  lines: [{ id: line3Id, kind: 'tool', item_key: 'Splicer', name: 'Splicer', quantity: 1, serials: ['SN-HIST-99'] }],
                },
                {
                  id: approvedId,
                  warehouse_id: fixtures.warehouse,
                  warehouse_name: 'Kampala Central',
                  requester_name: 'Daniel Pickup',
                  status: 'approved',
                  finance_value: null,
                  created_at: '2026-12-04T08:00:00Z',
                  approved_at: '2026-12-04T08:15:00Z',
                  handed_over_at: null,
                  lines: [{ id: line2Id, kind: 'router', item_key: 'Huawei', name: 'Huawei HG8245H5', quantity: 2, serials: ['SN-TECH-01', 'SN-TECH-02'] }],
                },
                {
                  id: pendingId,
                  warehouse_id: fixtures.warehouse,
                  warehouse_name: 'Kampala Central',
                  requester_name: 'Daniel Pending',
                  status: 'requested',
                  finance_value: null,
                  created_at: '2026-12-04T07:00:00Z',
                  approved_at: null,
                  handed_over_at: null,
                  lines: [{ id: line1Id, kind: 'router', item_key: 'Huawei', name: 'Huawei HG8245H5', quantity: 1, serials: [] }],
                },
              ],
            },
          }),
        } as unknown as Promise<{ data: unknown; error: null }>
      }
      if (name === 'rpc_find_field_stock_serials') {
        return {
          abortSignal: () => Promise.resolve({
            error: null,
            data: [{ id: sn1Id, serial_number: 'SN-PICK-01' }, { id: sn2Id, serial_number: 'SN-PICK-02' }],
          }),
        } as unknown as Promise<{ data: unknown; error: null }>
      }
      return Promise.resolve({ error: null, data: 'approved' })
    })

    mountEntry(`/inventory/requests?request=${approvedId}`)

    const table = await screen.findByRole('table', { name: 'Stock Requests' })
    const bodyRows = Array.from(table.querySelectorAll('tbody tr'))
    // Order: Pending approval (Daniel Pending) -> Approved pickup (Daniel Pickup) -> Completed history (Old Request Tech / Tower 4 Build)
    expect(bodyRows.map((row) => row.id)).toEqual([
      `stock-request-row-${pendingId}`,
      `stock-request-row-${approvedId}`,
      `stock-request-row-${handedOverId}`,
      `stock-request-row-${fixtures.request}`,
    ])

    // Focused ?request= card shows exact request & one-per-line serials in high-contrast <li> items
    const focusedCard = screen.getByRole('region', { name: 'Focused stock request' })
    expect(focusedCard).toHaveAttribute('data-focused-request-id', approvedId)
    expect(within(focusedCard).getByText('SN-TECH-01').tagName).toBe('LI')
    expect(within(focusedCard).getByText('SN-TECH-02').tagName).toBe('LI')
    expect(within(focusedCard).getByRole('button', { name: 'Mark handed over' })).toBeInTheDocument()

    // Filter by Completed history
    fireEvent.change(screen.getByLabelText('Queue stage'), { target: { value: 'completed' } })
    expect(screen.queryByText('Daniel Pending')).not.toBeInTheDocument()
    expect(screen.getByText('Old Request Tech')).toBeInTheDocument()
    expect(screen.getByText('Tower 4 Build')).toBeInTheDocument()

    // Reset filter and open Approve and reserve for Daniel Pending (separate from Handover)
    fireEvent.change(screen.getByLabelText('Queue stage'), { target: { value: 'all' } })
    const pendingRow = document.getElementById(`stock-request-row-${pendingId}`)!
    fireEvent.click(within(pendingRow).getByRole('button', { name: 'Approve and reserve' }))
    const dialog = screen.getByRole('dialog', { name: 'Approve and reserve' })
    expect(within(dialog).queryByRole('button', { name: 'Mark handed over' })).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('Search serial numbers'), { target: { value: 'SN-PICK' } })
    fireEvent.click(await within(dialog).findByLabelText('SN-PICK-01'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve and reserve' }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('rpc_manage_field_stock_request', {
      p_id: pendingId,
      p_action: 'approve',
      p_selection: { [line1Id]: [sn1Id] },
    }))
  })

  it('resolves an older deep-linked ?request= via p_request_id focused_request even when absent from the 100-row queue response', async () => {
    permissions = ['inventory.read', 'inventory.issue']
    role = 'warehouse_manager'
    const recentId = 'c9000000-0000-4000-8000-000000000001'
    const recentLineId = 'c9000000-0000-4000-8000-000000000011'
    const oldLinkedId = 'c9000000-0000-4000-8000-000000000102'
    const oldLineId = 'c9000000-0000-4000-8000-000000000112'

    rpc.mockImplementation((name: string, args?: Record<string, unknown>) => {
      if (name === 'rpc_list_stock_requests') {
        return Promise.resolve({ error: null, data: [] })
      }
      if (name === 'rpc_read_field_stock') {
        const focused = args?.p_request_id === oldLinkedId
          ? {
              id: oldLinkedId,
              warehouse_id: fixtures.warehouse,
              warehouse_name: 'Kampala Central',
              requester_name: 'Old Linked Tech',
              status: 'requested',
              finance_value: null,
              created_at: '2026-09-01T08:00:00Z',
              approved_at: null,
              handed_over_at: null,
              lines: [{ id: oldLineId, kind: 'router', item_key: 'Huawei', name: 'Huawei HG8245H5', quantity: 1, serials: [] }],
            }
          : null
        return {
          abortSignal: () => Promise.resolve({
            error: null,
            data: {
              catalog: [],
              router_allowance: 5,
              pending_count: 102,
              focused_request: focused,
              requests: [
                {
                  id: recentId,
                  warehouse_id: fixtures.warehouse,
                  warehouse_name: 'Kampala Central',
                  requester_name: 'Recent Queue Tech',
                  status: 'requested',
                  finance_value: null,
                  created_at: '2026-12-04T11:00:00Z',
                  approved_at: null,
                  handed_over_at: null,
                  lines: [{ id: recentLineId, kind: 'router', item_key: 'Huawei', name: 'Huawei HG8245H5', quantity: 1, serials: [] }],
                },
              ],
            },
          }),
        } as unknown as Promise<{ data: unknown; error: null }>
      }
      return Promise.resolve({ error: null, data: null })
    })

    mountEntry(`/inventory/requests?request=${oldLinkedId}`)

    const focusedCard = await screen.findByRole('region', { name: 'Focused stock request' })
    expect(focusedCard).toHaveAttribute('data-focused-request-id', oldLinkedId)
    expect(within(focusedCard).getByText(/Old Linked Tech/i)).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Stock Requests' })
    expect(within(table).getByText('Old Linked Tech')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('rpc_read_field_stock', {
      p_manage: true,
      p_request_id: oldLinkedId,
      p_limit: 50,
      p_offset: 0,
    })
  })

  it('passes server-side filters/search and pages through >100 matching technician requests', async () => {
    permissions = ['inventory.read', 'inventory.issue']
    role = 'warehouse_manager'
    const page1Id = 'd9000000-0000-4000-8000-000000000001'
    const page2Id = 'd9000000-0000-4000-8000-000000000051'
    const line1Id = 'd9000000-0000-4000-8000-000000000101'
    const line2Id = 'd9000000-0000-4000-8000-000000000151'

    rpc.mockImplementation((name: string, args?: Record<string, unknown>) => {
      if (name === 'rpc_list_stock_requests') {
        return Promise.resolve({ error: null, data: [] })
      }
      if (name === 'rpc_read_field_stock') {
        const search = typeof args?.p_search === 'string' ? args.p_search : ''
        const offset = typeof args?.p_offset === 'number' ? args.p_offset : 0
        if (search === 'SN-DEEP-999') {
          return {
            abortSignal: () => Promise.resolve({
              error: null,
              data: {
                catalog: [],
                router_allowance: 5,
                total_count: 1,
                limit: 50,
                offset: 0,
                has_more: false,
                pending_count: 102,
                requests: [
                  {
                    id: page2Id,
                    warehouse_id: fixtures.warehouse,
                    warehouse_name: 'Kampala Central',
                    requester_name: 'Deep Queue Tech',
                    status: 'requested',
                    finance_value: null,
                    created_at: '2026-08-15T10:00:00Z',
                    approved_at: null,
                    handed_over_at: null,
                    lines: [{ id: line2Id, kind: 'router', item_key: 'Huawei', name: 'Deep Match Router', quantity: 1, serials: ['SN-DEEP-999'] }],
                  },
                ],
              },
            }),
          } as unknown as Promise<{ data: unknown; error: null }>
        }

        const isSecondPage = offset >= 50
        return {
          abortSignal: () => Promise.resolve({
            error: null,
            data: {
              catalog: [],
              router_allowance: 5,
              total_count: 102,
              limit: 50,
              offset,
              has_more: offset + 50 < 102,
              pending_count: 102,
              requests: isSecondPage
                ? Array.from({ length: 50 }, (_, idx) => ({
                    id: `d9000000-0000-4000-8000-00000000${String(idx + 51).padStart(4, '0')}`,
                    warehouse_id: fixtures.warehouse,
                    warehouse_name: 'Kampala Central',
                    requester_name: idx === 0 ? 'Page Two Tech' : `Paged Tech ${idx + 51}`,
                    status: 'requested',
                    finance_value: null,
                    created_at: '2026-09-01T08:00:00Z',
                    approved_at: null,
                    handed_over_at: null,
                    lines: [{ id: line2Id, kind: 'router', item_key: 'Huawei', name: 'Huawei HG8245H5', quantity: 1, serials: [] }],
                  }))
                : Array.from({ length: 50 }, (_, idx) => ({
                    id: idx === 0 ? page1Id : `d9000000-0000-4000-8000-00000000${String(idx + 1).padStart(4, '0')}`,
                    warehouse_id: fixtures.warehouse,
                    warehouse_name: 'Kampala Central',
                    requester_name: idx === 0 ? 'Page One Tech' : `Paged Tech ${idx + 1}`,
                    status: 'requested',
                    finance_value: null,
                    created_at: '2026-12-04T08:00:00Z',
                    approved_at: null,
                    handed_over_at: null,
                    lines: [{ id: line1Id, kind: 'router', item_key: 'Huawei', name: 'Huawei HG8245H5', quantity: 1, serials: [] }],
                  })),
            },
          }),
        } as unknown as Promise<{ data: unknown; error: null }>
      }
      return Promise.resolve({ error: null, data: null })
    })

    mountEntry('/inventory/requests')

    expect(await screen.findByText('Page One Tech')).toBeInTheDocument()
    expect(screen.getByText('Showing 1–50 of 102 technician requests')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Page Two Tech')).toBeInTheDocument()
    expect(screen.getByText('Showing 51–100 of 102 technician requests')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('rpc_read_field_stock', {
      p_manage: true,
      p_limit: 50,
      p_offset: 50,
    })

    fireEvent.change(screen.getByLabelText('Queue stage'), { target: { value: 'pending_approval' } })
    fireEvent.change(screen.getByLabelText('Find a request'), { target: { value: 'SN-DEEP-999' } })
    expect(await screen.findByText('Deep Queue Tech')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('rpc_read_field_stock', {
      p_manage: true,
      p_stage: 'pending_approval',
      p_search: 'SN-DEEP-999',
      p_limit: 50,
      p_offset: 0,
    })
  })

  it('recovers cleanly when a live refresh empties page two instead of stranding Ruth', async () => {
    permissions = ['inventory.read', 'inventory.issue']
    role = 'warehouse_manager'
    const lineId = 'e9000000-0000-4000-8000-000000000101'
    let totalMatching = 51

    rpc.mockImplementation((name: string, args?: Record<string, unknown>) => {
      if (name === 'rpc_list_stock_requests') {
        return Promise.resolve({ error: null, data: [] })
      }
      if (name === 'rpc_read_field_stock') {
        const offset = typeof args?.p_offset === 'number' ? args.p_offset : 0
        if (offset >= 50) {
          const rows = totalMatching > 50
            ? [{
                id: 'e9000000-0000-4000-8000-000000000051',
                warehouse_id: fixtures.warehouse,
                warehouse_name: 'Kampala Central',
                requester_name: 'Last Page Two Tech',
                status: 'requested',
                finance_value: null,
                created_at: '2026-12-03T08:00:00Z',
                approved_at: null,
                handed_over_at: null,
                lines: [{ id: lineId, kind: 'router', item_key: 'Huawei', name: 'Huawei HG8245H5', quantity: 1, serials: [] }],
              }]
            : []
          return {
            abortSignal: () => Promise.resolve({
              error: null,
              data: {
                catalog: [],
                router_allowance: 5,
                total_count: totalMatching,
                limit: 50,
                offset,
                has_more: false,
                pending_count: totalMatching,
                requests: rows,
              },
            }),
          } as unknown as Promise<{ data: unknown; error: null }>
        }
        const count = Math.min(50, totalMatching)
        return {
          abortSignal: () => Promise.resolve({
            error: null,
            data: {
              catalog: [],
              router_allowance: 5,
              total_count: totalMatching,
              limit: 50,
              offset: 0,
              has_more: totalMatching > 50,
              pending_count: totalMatching,
              requests: Array.from({ length: count }, (_, idx) => ({
                id: `e9000000-0000-4000-8000-00000000${String(idx + 1).padStart(4, '0')}`,
                warehouse_id: fixtures.warehouse,
                warehouse_name: 'Kampala Central',
                requester_name: idx === 0 ? 'Page One Anchor Tech' : `Pending Tech ${idx + 1}`,
                status: 'requested',
                finance_value: null,
                created_at: '2026-12-04T08:00:00Z',
                approved_at: null,
                handed_over_at: null,
                lines: [{ id: lineId, kind: 'router', item_key: 'Huawei', name: 'Huawei HG8245H5', quantity: 1, serials: [] }],
              })),
            },
          }),
        } as unknown as Promise<{ data: unknown; error: null }>
      }
      return Promise.resolve({ error: null, data: null })
    })

    const { queryClient } = mountEntry('/inventory/requests')
    expect(await screen.findByText('Page One Anchor Tech')).toBeInTheDocument()

    // Move to page 2 where one last item exists
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Last Page Two Tech')).toBeInTheDocument()

    // Live refresh removes the last item on page 2 while 50 remain on page 1 -> automatically returns to page 1
    totalMatching = 50
    await queryClient.invalidateQueries({ queryKey: ['field-stock'] })
    expect(await screen.findByText('Page One Anchor Tech')).toBeInTheDocument()
    expect(screen.queryByText('No requests match these filters.')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument()
    })

    // Move back to a transiently empty page 2 with totalMatching = 0 -> Previous stays visible & enabled
    totalMatching = 51
    await queryClient.invalidateQueries({ queryKey: ['field-stock'] })
    expect(await screen.findByText('Showing 1–50 of 51 technician requests')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Last Page Two Tech')).toBeInTheDocument()

    totalMatching = 0
    await queryClient.invalidateQueries({ queryKey: ['field-stock'] })
    expect(await screen.findByText('No stock requests yet.')).toBeInTheDocument()
    const prevBtn = screen.getByRole('button', { name: 'Previous' })
    expect(prevBtn).toBeEnabled()
    fireEvent.click(prevBtn)
    await waitFor(() => expect(rpc).toHaveBeenLastCalledWith('rpc_read_field_stock', {
      p_manage: true,
      p_limit: 50,
      p_offset: 0,
    }))
  })
})
