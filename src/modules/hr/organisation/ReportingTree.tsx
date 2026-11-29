import { useState } from 'react'
import { ChevronDown, ChevronRight, Search } from 'lucide-react'
import { Input } from '@/components/ui/Input'
import { cn } from '@/lib/utils'
import type { OrganisationPerson } from './api'

function ordered(people: OrganisationPerson[]) {
  return [...people].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

function visiblePaths(people: OrganisationPerson[], byId: Map<string, OrganisationPerson>, name: string, department: string) {
  if (!name && !department) return null
  const visible = new Set<string>()
  for (const person of people) {
    if (!person.name.toLowerCase().includes(name) || (department && person.department !== department)) continue
    let current: OrganisationPerson | undefined = person
    while (current && !visible.has(current.id)) {
      visible.add(current.id)
      current = current.manager_id ? byId.get(current.manager_id) : undefined
    }
  }
  return visible
}

interface BranchProps {
  person: OrganisationPerson
  reports: Map<string, OrganisationPerson[]>
  visible: Set<string> | null
  onSelect: (id: string, button: HTMLButtonElement) => void
  depth: number
}

function Branch({ person, reports, visible, onSelect, depth }: BranchProps) {
  const [expanded, setExpanded] = useState(depth === 0)
  const children = (reports.get(person.id) ?? []).filter((child) => !visible || visible.has(child.id))
  const open = expanded || Boolean(visible)
  const initials = person.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase()

  return (
    <li className="min-w-0">
      <div className={cn(
        'flex items-center rounded-lg border border-line bg-surface',
        person.is_top_level && 'border-emerald/30 bg-emerald-tint/30',
      )}>
        <button
          type="button"
          aria-label={[person.name, person.title, person.department].filter(Boolean).join(', ')}
          onClick={(event) => onSelect(person.id, event.currentTarget)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald"
        >
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-tint text-sm font-semibold text-emerald-600">
            {initials}
          </span>
          <span className="min-w-0">
            <span className="block break-words font-semibold text-ink">{person.name}</span>
            <span className="block break-words text-sm text-soft">{person.title ?? 'Title to confirm'}</span>
          </span>
        </button>
        {children.length > 0 && !visible && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={(expanded ? 'Collapse reports for ' : 'Expand reports for ') + person.name}
            onClick={() => setExpanded((previous) => !previous)}
            className="flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md px-2 text-sm text-soft hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald"
          >
            {children.length}
            {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
          </button>
        )}
      </div>
      {open && children.length > 0 && (
        <ul className="ml-2 mt-2 space-y-2 border-l border-line pl-2 sm:ml-4 sm:pl-4">
          {children.map((child) => (
            <Branch key={child.id} person={child} reports={reports} visible={visible} onSelect={onSelect} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  )
}

export function ReportingTree({
  employees, canReview, onSelect,
}: {
  employees: OrganisationPerson[]
  canReview: boolean
  onSelect: (id: string, button: HTMLButtonElement) => void
}) {
  const [search, setSearch] = useState('')
  const [department, setDepartment] = useState('')
  const people = ordered(employees)
  const byId = new Map(people.map((person) => [person.id, person]))
  const reports = new Map<string, OrganisationPerson[]>()
  const needsReview: OrganisationPerson[] = []
  const executives: OrganisationPerson[] = []
  const departments = [...new Set(people.flatMap((person) => person.department ? [person.department] : []))].sort()
  const visible = visiblePaths(people, byId, search.trim().toLowerCase(), department)

  for (const person of people) {
    if (person.is_top_level) {
      executives.push(person)
    } else if (person.manager_id && byId.has(person.manager_id)) {
      const children = reports.get(person.manager_id) ?? []
      children.push(person)
      reports.set(person.manager_id, children)
    } else {
      needsReview.push(person)
    }
  }

  const renderBranches = (roots: OrganisationPerson[]) => roots
    .filter((root) => !visible || visible.has(root.id))
    .map((root) => <Branch key={root.id} person={root} reports={reports} visible={visible} onSelect={onSelect} depth={0} />)
  const leadership = renderBranches(executives)
  const unassigned = canReview ? renderBranches(needsReview) : []

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium text-ink">
          <span>Search by name</span>
          <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} leftIcon={<Search size={16} />} />
        </label>
        <label className="space-y-1 text-sm font-medium text-ink">
          <span>Department</span>
          <select className="min-h-10 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink" value={department} onChange={(event) => setDepartment(event.target.value)}>
            <option value="">All departments</option>
            {departments.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
      {visible && leadership.length === 0 && unassigned.length === 0 && <p role="status" className="text-sm text-soft">No employees match your search.</p>}
      {leadership.length > 0 && (
        <section aria-labelledby="executive-leadership-heading" className="space-y-3">
          <h2 id="executive-leadership-heading" className="font-display text-lg font-semibold text-ink">Executive leadership</h2>
          <ul className="grid items-start gap-4 md:grid-cols-2">{leadership}</ul>
        </section>
      )}
      {unassigned.length > 0 && (
        <section aria-labelledby="needs-reporting-line-heading" className="space-y-3">
          <h2 id="needs-reporting-line-heading" className="font-display text-lg font-semibold text-ink">Needs a reporting line</h2>
          <ul className="grid items-start gap-3 md:grid-cols-2">{unassigned}</ul>
        </section>
      )}
      {!visible && leadership.length === 0 && unassigned.length === 0 && (
        <p className="text-sm text-soft">{people.length ? 'Reporting lines are being prepared.' : 'There are no active employees to show.'}</p>
      )}
    </div>
  )
}
