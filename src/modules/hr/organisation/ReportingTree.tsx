import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Info, Maximize, Minus, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { cn } from '@/lib/utils'
import type { OrganisationPerson } from './api'
import './ReportingTree.css'

type SelectPerson = (id: string, button: HTMLButtonElement) => void

function getReportingLines(employees: OrganisationPerson[]) {
  const people = [...employees].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  const byId = new Map(people.map((person) => [person.id, person]))
  const reports = new Map<string, OrganisationPerson[]>()
  const needsReview: OrganisationPerson[] = []
  const executives: OrganisationPerson[] = []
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
  const departments = [...new Set(people.flatMap((person) => person.department ? [person.department] : []))].sort()
  return { people, byId, reports, needsReview, executives, departments }
}

function visiblePaths({ people, byId }: ReturnType<typeof getReportingLines>, name: string, department: string) {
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

function personLabel(person: OrganisationPerson) {
  return [person.name, person.title ?? 'Title to confirm', person.department].filter(Boolean).join(', ')
}

interface BranchProps {
  person: OrganisationPerson
  reports: Map<string, OrganisationPerson[]>
  visible: ReadonlySet<string> | null
  expanded: ReadonlySet<string>
  onSelect: SelectPerson
}

function ChartBranch({ person, reports, visible, expanded, onSelect, onToggle }: BranchProps & { onToggle: SelectPerson }) {
  const reportsId = useId()
  const children = (reports.get(person.id) ?? []).filter((child) => !visible || visible.has(child.id))
  const canToggle = children.length > 0 && !visible
  const open = children.length > 0 && (Boolean(visible) || expanded.has(person.id))
  const label = personLabel(person)
  const initials = person.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase()

  return (
    <li className="organisation-chart-branch">
      <div className={cn(
        'relative rounded-xl border border-line bg-surface shadow-sm',
        person.is_top_level && 'border-emerald-600/40 bg-emerald-tint',
      )}>
        <button
          type="button"
          data-chart-person={person.id}
          aria-label={label}
          aria-expanded={canToggle ? open : undefined}
          aria-controls={canToggle && open ? reportsId : undefined}
          onClick={(event) => (canToggle ? onToggle : onSelect)(person.id, event.currentTarget)}
          className="flex h-28 w-48 flex-col justify-between rounded-xl px-3 py-2.5 text-left hover:bg-emerald/5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600"
        >
          <span className="flex w-full items-start gap-2.5">
            <span aria-hidden="true" className={cn(
              'grid size-8 shrink-0 place-items-center rounded-full bg-emerald-tint text-xs font-semibold text-ink',
              person.is_top_level && 'bg-emerald/20',
            )}>{initials}</span>
            <span className="min-w-0" title={label}>
              <span className="line-clamp-2 break-words text-sm font-semibold leading-tight text-ink">{person.name}</span>
              <span className="mt-0.5 line-clamp-2 break-words text-[13px] leading-tight text-soft">{person.title ?? 'Title to confirm'}</span>
            </span>
          </span>
          {canToggle && (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-tint py-0.5 pl-1 pr-1.5 text-xs font-medium text-ink">
              {open ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
              {children.length} {children.length === 1 ? 'report' : 'reports'}
            </span>
          )}
        </button>
        {canToggle && (
          <button
            type="button"
            aria-label={'View details for ' + label}
            title="View reporting details"
            onClick={(event) => onSelect(person.id, event.currentTarget)}
            className="absolute bottom-1 right-1 grid size-9 place-items-center rounded-md text-soft hover:bg-emerald/10 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <Info size={16} aria-hidden />
          </button>
        )}
      </div>
      {open && (
        <ul id={reportsId} className="organisation-chart-reports">
          {children.map((child) => (
            <ChartBranch key={child.id} person={child} reports={reports} visible={visible} expanded={expanded} onSelect={onSelect} onToggle={onToggle} />
          ))}
        </ul>
      )}
    </li>
  )
}

interface DiagramSize {
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
}

const initialSize: DiagramSize = { width: 0, height: 0, viewportWidth: 0, viewportHeight: 0 }

function ReportingDiagram({ roots, reports, visible, onSelect }: {
  roots: OrganisationPerson[]
  reports: BranchProps['reports']
  visible: BranchProps['visible']
  onSelect: SelectPerson
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const drawing = useRef<HTMLUListElement>(null)
  const restorePosition = useRef<(() => void) | null>(null)
  const [size, setSize] = useState(initialSize)
  const [zoomSetting, setZoomSetting] = useState<number | 'fit'>(1)
  const [openBranches, setOpenBranches] = useState<ReadonlySet<string> | null>(null)
  const expanded = openBranches ?? new Set(roots.map((person) => person.id))
  const fitZoom = size.width && size.height && size.viewportWidth && size.viewportHeight
    ? Math.min(1, size.viewportWidth / size.width, size.viewportHeight / size.height)
    : 1
  const zoom = zoomSetting === 'fit' ? fitZoom : zoomSetting
  const minimumZoom = Math.min(fitZoom, 0.25)

  useLayoutEffect(() => {
    const scrollBox = viewport.current
    const chart = drawing.current
    if (!scrollBox || !chart) return
    const measure = () => {
      const next = {
        width: chart.offsetWidth,
        height: chart.offsetHeight,
        viewportWidth: scrollBox.clientWidth,
        viewportHeight: scrollBox.clientHeight,
      }
      setSize((previous) => previous.width === next.width && previous.height === next.height &&
        previous.viewportWidth === next.viewportWidth && previous.viewportHeight === next.viewportHeight ? previous : next)
    }
    measure()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(scrollBox)
    observer?.observe(chart)
    return () => observer?.disconnect()
  }, [])

  useLayoutEffect(() => {
    // Wait for the resized chart's scroll bounds before restoring the anchor.
    if (size.width !== drawing.current?.offsetWidth || size.height !== drawing.current?.offsetHeight) return
    restorePosition.current?.()
    restorePosition.current = null
  }, [size, zoom, openBranches])

  function keepInPlace(target: HTMLElement, xFraction: number, yFraction: number) {
    const scrollBox = viewport.current
    if (!scrollBox) return
    const before = target.getBoundingClientRect()
    restorePosition.current = () => {
      if (!target.isConnected) return
      const after = target.getBoundingClientRect()
      scrollBox.scrollLeft += after.left - before.left + (after.width - before.width) * xFraction
      scrollBox.scrollTop += after.top - before.top + (after.height - before.height) * yFraction
    }
  }

  function toggle(id: string, button: HTMLButtonElement) {
    keepInPlace(button, 0.5, 0.5)
    setZoomSetting(zoom)
    const next = new Set(expanded)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOpenBranches(next)
  }

  function resetViewport(setting: number | 'fit') {
    restorePosition.current = null
    setZoomSetting(setting)
    if (viewport.current) {
      viewport.current.scrollLeft = 0
      viewport.current.scrollTop = 0
    }
  }

  function showBranches(branches: ReadonlySet<string> | null) {
    setOpenBranches(branches)
    resetViewport(1)
  }

  function expandAll() {
    const firstExecutive = drawing.current?.querySelector<HTMLElement>('[data-chart-person]')
    if (firstExecutive) keepInPlace(firstExecutive, 0.5, 0.5)
    setZoomSetting(zoom)
    setOpenBranches(new Set(reports.keys()))
  }

  function zoomBy(factor: number) {
    const chart = drawing.current
    const scrollBox = viewport.current
    if (chart && scrollBox) {
      const box = scrollBox.getBoundingClientRect()
      const rect = chart.getBoundingClientRect()
      if (rect.width && rect.height) {
        keepInPlace(chart, (box.left + box.width / 2 - rect.left) / rect.width, (box.top + box.height / 2 - rect.top) / rect.height)
      }
    }
    setZoomSetting(Math.min(2, Math.max(minimumZoom, zoom * factor)))
  }

  return (
    <section aria-label="Executive leadership" className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-2 sm:px-3">
        {!visible && (
          <div role="group" aria-label="Chart branches" className="flex flex-wrap items-center gap-1">
            <Button type="button" size="sm" variant={openBranches === null ? 'secondary' : 'ghost'} aria-pressed={openBranches === null} onClick={() => showBranches(null)}>Overview</Button>
            <Button type="button" size="sm" variant="ghost" onClick={expandAll}>Expand all</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => showBranches(new Set())}>Collapse all</Button>
          </div>
        )}
        <div role="group" aria-label="Chart zoom" className="ml-auto flex items-center gap-1">
          <Button type="button" size="icon" variant="ghost" aria-label="Zoom out" disabled={zoom <= minimumZoom} onClick={() => zoomBy(0.8)} leftIcon={<Minus size={16} aria-hidden />} />
          <output aria-label="Chart scale" className="min-w-11 text-center text-xs tabular-nums text-soft">{Math.round(zoom * 100)}%</output>
          <Button type="button" size="icon" variant="ghost" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => zoomBy(1.25)} leftIcon={<Plus size={16} aria-hidden />} />
          <Button type="button" size="sm" variant="outline" onClick={() => resetViewport('fit')} leftIcon={<Maximize size={14} aria-hidden />}>Fit to screen</Button>
        </div>
      </div>
      <div
        ref={viewport}
        tabIndex={0}
        role="region"
        aria-label="Organisation chart"
        className="organisation-chart-viewport focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600"
      >
        <div
          className="organisation-chart-stage"
          style={size.width ? { width: size.width * zoom, height: size.height * zoom } : undefined}
        >
          <ul ref={drawing} className="organisation-chart-roots" style={{ transform: `scale(${zoom})` }}>
            {roots.map((person) => (
              <ChartBranch key={person.id} person={person} reports={reports} visible={visible} expanded={expanded} onSelect={onSelect} onToggle={toggle} />
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function ReviewBranch({ person, reports, visible, onSelect }: Pick<BranchProps, 'person' | 'reports' | 'visible' | 'onSelect'>) {
  const [expanded, setExpanded] = useState(false)
  const reportsId = useId()
  const children = (reports.get(person.id) ?? []).filter((child) => !visible || visible.has(child.id))
  const open = children.length > 0 && (expanded || Boolean(visible))

  return (
    <li className="min-w-0">
      <div className="flex items-center rounded-lg border border-line bg-surface">
        <button
          type="button"
          aria-label={personLabel(person)}
          onClick={(event) => onSelect(person.id, event.currentTarget)}
          className="min-w-0 flex-1 rounded-lg px-3 py-2 text-left hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
        >
          <span className="block break-words font-medium text-ink">{person.name}</span>
          <span className="block break-words text-sm text-soft">{person.title ?? 'Title to confirm'}</span>
        </button>
        {children.length > 0 && !visible && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={(open ? 'Collapse' : 'Expand') + ' reports for ' + person.name}
            aria-expanded={open}
            aria-controls={open ? reportsId : undefined}
            onClick={() => setExpanded(!expanded)}
            leftIcon={open ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
            className="mr-2"
          >
            {children.length}
          </Button>
        )}
      </div>
      {open && (
        <ul id={reportsId} className="ml-2 mt-2 space-y-2 border-l border-line pl-2">
          {children.map((child) => (
            <ReviewBranch key={child.id} person={child} reports={reports} visible={visible} onSelect={onSelect} />
          ))}
        </ul>
      )}
    </li>
  )
}

export function ReportingTree({ employees, canReview, onSelect }: {
  employees: OrganisationPerson[]
  canReview: boolean
  onSelect: SelectPerson
}) {
  const [search, setSearch] = useState('')
  const [department, setDepartment] = useState('')
  const lines = useMemo(() => getReportingLines(employees), [employees])
  const visible = useMemo(() => visiblePaths(lines, search.trim().toLowerCase(), department), [lines, search, department])
  const roots = lines.executives.filter((person) => !visible || visible.has(person.id))
  const unassigned = canReview ? lines.needsReview.filter((person) => !visible || visible.has(person.id)) : []

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:max-w-2xl sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium text-ink">
          <span>Search by name</span>
          <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} leftIcon={<Search size={16} />} />
        </label>
        <label className="space-y-1 text-sm font-medium text-ink">
          <span>Department</span>
          <select className="min-h-10 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink" value={department} onChange={(event) => setDepartment(event.target.value)}>
            <option value="">All departments</option>
            {lines.departments.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
      {roots.length > 0 && <ReportingDiagram roots={roots} reports={lines.reports} visible={visible} onSelect={onSelect} />}
      {unassigned.length > 0 && (
        <section aria-labelledby="needs-reporting-line-heading" className="space-y-2">
          <h2 id="needs-reporting-line-heading" className="font-display text-lg font-semibold text-ink">Needs a reporting line</h2>
          <ul className="grid items-start gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {unassigned.map((person) => (
              <ReviewBranch key={person.id} person={person} reports={lines.reports} visible={visible} onSelect={onSelect} />
            ))}
          </ul>
        </section>
      )}
      {roots.length === 0 && unassigned.length === 0 && (
        <p role="status" className="text-sm text-soft">
          {visible ? 'No employees match your search.' :
            lines.people.length ? 'Reporting lines are being prepared.' : 'There are no active employees to show.'}
        </p>
      )}
    </div>
  )
}
