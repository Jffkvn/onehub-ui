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

const demoIds = {
  md: 'd9b4d591-e621-4ac1-9085-d3c5cdbc0f5f',
  cfo: '0c6ba4ee-31e5-424f-9f6e-21465f6b6d69',
  hr: '7f368d4d-f729-4533-bac5-f6838105486b',
  projects: 'b01422bc-f67c-4f3f-a4ec-6d42908ec102',
  warehouse: 'ea469a0b-31d8-4fdd-9973-a678bb660d3b',
  office: 'e274d210-8bcd-4ac2-8b6e-f0756da53819',
  tower: '553a8b85-d3c9-43a6-9476-7a928f6e74b3',
  field: 'f3127b57-470d-46e6-b5f1-c34b96f8ed2e',
}

function demoPerson(personId: string, name: string, title: string, department: string, managerId: string | null): OrganisationPerson {
  return { id: personId, name, title, department, manager_id: managerId, is_top_level: managerId === null, version: 1 }
}

const demoRoster = [
  demoPerson(demoIds.md, 'John Juma', 'Managing Director', 'Executive', null),
  demoPerson(demoIds.cfo, 'Amina Okello', 'Chief Finance Officer', 'Executive', null),
  demoPerson(demoIds.hr, 'Faith Namusoke', 'Human Resource Manager', 'HR', demoIds.md),
  demoPerson(demoIds.projects, 'Julie Moore', 'Project Manager', 'Projects', demoIds.md),
  demoPerson(demoIds.warehouse, 'Diana Nansubuga', 'Warehouse Manager', 'Operations', demoIds.cfo),
  demoPerson(demoIds.office, 'David Jines', 'Administrator', 'HR', demoIds.hr),
  demoPerson(demoIds.tower, 'Moses Kato', 'Tower Project Coordinator', 'Tower Construction (Demo)', demoIds.projects),
  demoPerson(demoIds.field, 'Sarah Nakato', 'Service Coordinator', 'Fibre Installations (Demo)', demoIds.projects),
  ...Array.from({ length: 4 }, (_, i) => demoPerson(id(100 + i), 'Warehouse Staff ' + i, 'Warehouse Assistant', 'Warehouse Operations (Demo)', demoIds.warehouse)),
  ...Array.from({ length: 4 }, (_, i) => demoPerson(id(200 + i), 'Tower Staff ' + i, 'Operations Assistant', 'Business Support (Demo)', demoIds.projects)),
  ...Array.from({ length: 22 }, (_, i) => demoPerson(id(300 + i), 'Installation Staff ' + i, 'Fibre Installation Technician', 'Fibre Installations (Demo)', demoIds.field)),
  ...Array.from({ length: 14 }, (_, i) => demoPerson(id(400 + i), 'Maintenance Staff ' + i, 'Fibre Maintenance Technician', 'Fibre Maintenance (Demo)', demoIds.field)),
]

const noTeams: OrganisationTeams = { tower: null, fixed_internet: null, can_view_project_cash: false }

function mount({ canEdit = true, teams = noTeams, stale = false, roster = sample } = {}) {
  let employees = roster.map((person) => ({ ...person }))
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

  it('draws the two executives as peers when their branches are closed', async () => {
    mount({ roster: [...sample, demoPerson(id(12), 'Merab Okello', 'Accountant', 'Finance', id(2))] })
    const chart = await screen.findByRole('region', { name: 'Organisation chart' })
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    const md = within(chart).getByRole('button', { name: /^John Juma, Managing Director/ })
    const cfo = within(chart).getByRole('button', { name: /^Amina Okello, Chief Finance Officer/ })
    expect(md.closest('li')?.parentElement).toBe(cfo.closest('li')?.parentElement)
    expect(md.closest('ul')).toHaveClass('organisation-chart-peers')
    fireEvent.click(md)
    expect(cfo).toHaveAttribute('aria-expanded', 'false')
    expect(within(chart).getByRole('button', { name: /^Julie Moore, Project Manager/ })).toBeInTheDocument()
  })

  it('shows the lean demo staffing under the agreed leads and keeps the full directory available', async () => {
    const client = mount({ roster: demoRoster })
    expect(await screen.findByRole('button', { name: 'Demo chart' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    const chart = screen.getByRole('region', { name: 'Organisation chart' })
    const card = (name: RegExp) => within(chart).getByRole('button', { name })
    const directReports = (manager: RegExp) => {
      const managerCard = card(manager)
      return document.getElementById(managerCard.getAttribute('aria-controls')!)!
    }
    expect(within(directReports(/^Amina Okello, Chief Finance Officer/))
      .getByRole('button', { name: /^Faith Namusoke, Human Resource Manager/ })).toBeInTheDocument()
    expect(within(directReports(/^John Juma, Managing Director/))
      .queryByRole('button', { name: /^Faith Namusoke, Human Resource Manager/ })).not.toBeInTheDocument()
    const leads = [...directReports(/^Julia Moore, Head of Projects/).children].map((branch) =>
      branch.querySelector('[data-chart-person]')?.getAttribute('aria-label')?.split(', ')[1])
    expect(leads).toEqual([
      'Tower Project Coordinator', 'Service Desk Coordinator', 'Service Technician Coordinator',
    ])
    expect(directReports(/^Moses Kato, Tower Project Coordinator/).children).toHaveLength(4)
    expect(directReports(/^Sarah Nakato, Service Technician Coordinator/).children).toHaveLength(5)
    expect(within(directReports(/^Sarah Nakato,/)).getAllByRole('button', { name: /, Fiber Field Technician,/ })).toHaveLength(5)
    expect(directReports(/^(?!View details for )[^,]+, Service Desk Coordinator,/).children).toHaveLength(2)
    expect(directReports(/^Diana Nansubuga, Warehouse Manager/).children).toHaveLength(1)
    expect(within(chart).queryByRole('button', { name: /, (Operations Assistant|Fibre Installation Technician|Fibre Maintenance Technician),/ })).not.toBeInTheDocument()

    fireEvent.click(card(/^View details for Julia Moore,/))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByText('Change reporting line')).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))

    fireEvent.click(screen.getByRole('button', { name: 'All staff' }))
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    const staffChart = screen.getByRole('region', { name: 'Organisation chart' })
    const md = within(staffChart).getByRole('button', { name: /^John Juma, Managing Director/ })
    const mdReports = document.getElementById(md.getAttribute('aria-controls')!)!
    expect(within(mdReports)
      .getByRole('button', { name: /^Faith Namusoke, Human Resource Manager/ })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /, Warehouse Assistant,/ })).toHaveLength(4)
    expect(screen.getAllByRole('button', { name: /, Operations Assistant,/ })).toHaveLength(4)

    act(() => {
      client.setQueryData(['organisation', 'org-viewer', 1, 'structure'], {
        employees: demoRoster.map((person) => person.id === id(200) ? { ...person, manager_id: demoIds.tower } : person),
        can_edit: true,
      })
    })
    expect(screen.getByRole('button', { name: 'Demo chart' })).toBeInTheDocument()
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
