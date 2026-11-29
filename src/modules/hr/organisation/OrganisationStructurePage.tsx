import { useMemo, useRef, useState } from 'react'
import { PageHeader } from '@/components/patterns/PageHeader'
import { Button } from '@/components/ui/Button'
import { useOrganisationStructure, useOrganisationTeams } from './api'
import { getDemoOrganisation } from './demoOrganisation'
import { OperationalTeams } from './OperationalTeams'
import { ReportingDetails } from './ReportingDetails'
import { ReportingTree } from './ReportingTree'

export default function OrganisationStructurePage() {
  const [tab, setTab] = useState<'demo' | 'reporting' | 'teams'>('demo')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const structure = useOrganisationStructure()
  const teams = useOrganisationTeams(structure.isSuccess)
  const people = structure.data?.employees ?? []
  const demo = useMemo(() => structure.data ? getDemoOrganisation(structure.data.employees) : null, [structure.data])
  const teamData = teams.data
  const hasTeams = !!teamData && (teamData.tower !== null || teamData.fixed_internet !== null)
  const activeTab = tab === 'teams' && hasTeams ? 'teams' : tab === 'reporting' || !demo ? 'reporting' : 'demo'
  const chartPeople = activeTab === 'demo' && demo ? demo : people
  const canEdit = activeTab === 'reporting' && structure.data?.can_edit === true
  const selected = chartPeople.find((employee) => employee.id === selectedId)

  return (
    <div ref={page} tabIndex={-1} className="space-y-5">
      <PageHeader title="Organisation Structure" subtitle="Find colleagues and see who they report to." />
      {structure.isPending && <p role="status" className="text-sm text-soft">Loading reporting lines…</p>}
      {structure.isError && (
        <div role="alert" className="space-y-2 rounded-lg border border-line p-4">
          <p className="text-sm">Could not load the organisation structure.</p>
          <Button type="button" variant="outline" onClick={() => void structure.refetch()}>Retry</Button>
        </div>
      )}
      {structure.isSuccess && <>
        {(demo || hasTeams) && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Organisation views">
            {demo && <Button type="button" variant={activeTab === 'demo' ? 'primary' : 'outline'} aria-pressed={activeTab === 'demo'}
              onClick={() => setTab('demo')}>Demo chart</Button>}
            <Button type="button" variant={activeTab === 'reporting' ? 'primary' : 'outline'} aria-pressed={activeTab === 'reporting'}
              onClick={() => setTab('reporting')}>{demo ? 'All staff' : 'Reporting lines'}</Button>
            {hasTeams && <Button type="button" variant={activeTab === 'teams' ? 'primary' : 'outline'} aria-pressed={activeTab === 'teams'}
              onClick={() => setTab('teams')}>Operational teams</Button>}
          </div>
        )}
        {teams.isError && <p role="alert" className="text-sm text-soft">Could not load operational teams. <button className="underline" onClick={() => void teams.refetch()}>Retry</button></p>}
        {activeTab === 'teams' && teamData ? <OperationalTeams teams={teamData} /> :
          <ReportingTree key={activeTab} employees={chartPeople} compact={activeTab === 'demo'} canReview={canEdit} onSelect={(id, button) => {
            opener.current = button
            setSelectedId(id)
          }} />}
        {selected && (
          <ReportingDetails key={selected.id} person={selected} employees={chartPeople} canEdit={canEdit}
            onClose={() => setSelectedId(null)}
            onRestoreFocus={(event) => {
              event.preventDefault()
              const target = opener.current?.isConnected ? opener.current : page.current
              target?.focus()
            }}
            onReload={() => structure.refetch({ throwOnError: true })} />
        )}
      </>}
    </div>
  )
}
