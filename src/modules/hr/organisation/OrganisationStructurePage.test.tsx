import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OrganisationStructurePage from './OrganisationStructurePage'
import type { OrganisationPerson, OrganisationTeams } from './api'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/supabase/client', () => ({ getSupabaseClient: () => ({ rpc }) }))
vi.mock('@/modules/auth/AuthProvider', () => ({
  useAuth: () => ({ status: 'authenticated', session: { userId: 'org-viewer' }, authEpoch: 1 }),
}))

const id = (index: number) => '10000000-0000-4000-8000-' + String(index).padStart(12, '0')
const sample: OrganisationPerson[] = [
  { id: id(1), name: 'John Juma', title: 'Managing Director', department: 'Executive', manager_id: null, is_top_level: true, version: 1 },
  { id: id(2), name: 'Amina Okello', title: 'Chief Finance Officer', department: 'Executive', manager_id: null, is_top_level: true, version: 1 },
  { id: id(3), name: 'Julie Moore', title: 'Project Manager', department: 'Projects', manager_id: id(1), is_top_level: false, version: 1 },
  { id: id(4), name: 'Grace Atim', title: 'Installation Technician', department: 'Fixed Internet', manager_id: id(3), is_top_level: false, version: 2 },
  { id: id(5), name: 'Grace Atim', title: 'Warehouse Assistant', department: 'Warehouse', manager_id: id(9), is_top_level: false, version: 1 },
  { id: id(6), name: 'Alex Nsubuga', title: 'Stock Clerk', department: 'Warehouse', manager_id: id(5), is_top_level: false, version: 1 },
]

const noTeams: OrganisationTeams = { tower: null, fixed_internet: null, can_view_project_cash: false }

function mount({ canEdit = true, teams = noTeams, stale = false } = {}) {
  let employees = sample.map((person) => ({ ...person }))
  let changes: unknown[] = []
  rpc.mockImplementation((name: string, args: { p_employee_id: string; p_manager_id: string | null; p_reason: string }) => {
    const response = (data: unknown) => ({ abortSignal: () => Promise.resolve({ data, error: null }) })
    if (name === 'rpc_get_organisation_structure') return response({ employees, can_edit: canEdit })
    if (name === 'rpc_get_organisation_teams') return response(teams)
    if (name === 'rpc_list_organisation_changes') return response(changes)
    if (name === 'rpc_set_organisation_reporting_line') {
      if (stale) return Promise.resolve({ error: { code: '40001' } })
      employees = employees.map((person) => person.id === args.p_employee_id
        ? { ...person, manager_id: args.p_manager_id, version: person.version + 1 } : person)
      changes = [{
        id: id(7), actor_name: 'Faith Namusoke', previous_manager_name: 'Julie Moore',
        manager_name: 'Amina Okello', previous_top_level: false, is_top_level: false,
        reason: args.p_reason, changed_at: '2026-11-29T09:00:00+00:00',
      }]
      return Promise.resolve({ error: null })
    }
    throw new Error('Unexpected RPC ' + name)
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><OrganisationStructurePage /></MemoryRouter></QueryClientProvider>)
  return client
}

describe('Organisation Structure', () => {
  beforeEach(() => { rpc.mockReset() })
  afterEach(cleanup)

  it('opens direct reports from the manager card and has whole-chart controls', async () => {
    mount()
    const john = await screen.findByRole('button', { name: /^John Juma, Managing Director/ })
    const julie = screen.getByRole('button', { name: /^Julie Moore, Project Manager/ })
    expect(john).toHaveAttribute('aria-expanded', 'true')
    expect(julie).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /^Grace Atim, Installation Technician/ })).not.toBeInTheDocument()

    fireEvent.click(julie)
    expect(julie).toHaveAttribute('aria-expanded', 'true')
    const grace = screen.getByRole('button', { name: /^Grace Atim, Installation Technician/ })
    expect(grace.closest('ul')?.parentElement).toContainElement(julie)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(john).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /^Julie Moore, Project Manager/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Amina Okello, Chief Finance Officer/ })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getByRole('button', { name: /^Grace Atim, Installation Technician/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fit to screen' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Overview' }))
    expect(john).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /^Julie Moore, Project Manager/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('expands reporting paths for a department search and keeps unresolved staff visible before filtering', async () => {
    mount()
    expect(await screen.findByRole('heading', { name: 'Needs a reporting line' })).toBeInTheDocument()
    const executives = screen.getByRole('region', { name: 'Executive leadership' })
    expect(within(executives).getByRole('button', { name: /^John Juma, Managing Director/ })).toBeInTheDocument()
    expect(within(executives).getByRole('button', { name: /^Amina Okello, Chief Finance Officer/ })).toBeInTheDocument()

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Grace Atim' } })
    fireEvent.change(screen.getByLabelText('Department'), { target: { value: 'Fixed Internet' } })
    expect(screen.getByRole('button', { name: /^Julie Moore, Project Manager/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Grace Atim, Installation Technician/ })).toBeInTheDocument()
    expect(screen.queryByText('Warehouse Assistant')).not.toBeInTheDocument()
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('rpc_get_organisation_teams', undefined))
    expect(screen.queryByRole('button', { name: 'Operational teams' })).not.toBeInTheDocument()
  })

  it('lets HR find and review reports on a branch that needs a reporting line', async () => {
    mount()
    const review = await screen.findByRole('region', { name: 'Needs a reporting line' })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Alex Nsubuga' } })
    expect(within(review).getByRole('button', { name: /^Grace Atim, Warehouse Assistant/ })).toBeInTheDocument()
    fireEvent.click(within(review).getByRole('button', { name: /^Alex Nsubuga, Stock Clerk/ }))
    expect(await within(screen.getByRole('dialog')).findByText('Alex Nsubuga')).toBeInTheDocument()
  })

  it('submits the selected employee and version and shows the saved audit entry', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /^Julie Moore, Project Manager/ }))
    fireEvent.click(within(screen.getByRole('region', { name: 'Executive leadership' })).getByRole('button', { name: /^Grace Atim, Installation Technician/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('New manager'), { target: { value: id(2) } })
    fireEvent.change(within(dialog).getByLabelText('Reason for change'), { target: { value: 'Team reassignment' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save reporting line' }))
    expect(await within(dialog).findByText('Reporting line saved.')).toBeInTheDocument()
    expect(within(dialog).getByText('Julie Moore → Amina Okello')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('rpc_set_organisation_reporting_line', {
      p_employee_id: id(4), p_manager_id: id(2), p_is_top_level: false,
      p_expected_version: 2, p_reason: 'Team reassignment',
    })
  })

  it('preserves an open draft when a newer reporting version is fetched', async () => {
    const client = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'View details for Julie Moore, Project Manager, Projects' }))
    const dialog = await screen.findByRole('dialog')
    const reason = within(dialog).getByLabelText('Reason for change')
    fireEvent.change(reason, { target: { value: 'My open draft' } })
    act(() => {
      client.setQueryData(['organisation', 'org-viewer', 1, 'structure'], {
        employees: sample.map((person) => person.id === id(3) ? { ...person, version: 2 } : person),
        can_edit: true,
      })
    })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('changed since you opened it')
    expect(within(dialog).getByLabelText('Reason for change')).toHaveValue('My open draft')
  })

  it('offers a reload after a stale change and disables resubmission', async () => {
    mount({ stale: true })
    fireEvent.click(await screen.findByRole('button', { name: 'View details for Julie Moore, Project Manager, Projects' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('New manager'), { target: { value: id(2) } })
    fireEvent.change(within(dialog).getByLabelText('Reason for change'), { target: { value: 'Team reassignment' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save reporting line' }))
    expect(await within(dialog).findByRole('button', { name: 'Reload reporting line' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save reporting line' })).toBeDisabled()
  })

  it('shows only the authorized team section and prevents executive edits and audit reads', async () => {
    mount({
      canEdit: false,
      teams: { tower: [{ project_id: id(8), project_name: 'Nakawa site', coordinator_names: ['Moses Kato'] }], fixed_internet: null, can_view_project_cash: true },
    })
    const opener = await screen.findByRole('button', { name: /^Amina Okello, Chief Finance Officer/ })
    expect(screen.queryByRole('heading', { name: 'Needs a reporting line' })).not.toBeInTheDocument()
    fireEvent.click(opener)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByText('Change reporting line')).not.toBeInTheDocument()
    expect(rpc.mock.calls.some(([name]) => name === 'rpc_list_organisation_changes')).toBe(false)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(opener).toHaveFocus())
    fireEvent.click(await screen.findByRole('button', { name: 'Operational teams' }))
    expect(screen.getByRole('heading', { name: 'Tower Construction' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Project Cash for Nakawa site' })).toHaveAttribute('href', '/ops/cash?project=' + id(8))
    expect(screen.queryByRole('heading', { name: 'Fixed Internet' })).not.toBeInTheDocument()
  })
})
