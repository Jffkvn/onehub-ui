import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import type { OrganisationTeams } from './api'

const linkStyle = 'inline-flex items-center gap-1 text-sm font-medium text-emerald-600 hover:underline'

export function OperationalTeams({ teams }: { teams: OrganisationTeams }) {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      {teams.tower && (
        <section aria-labelledby="tower-heading" className="rounded-lg border border-line bg-surface p-4 sm:p-5">
          <h2 id="tower-heading" className="font-display text-lg font-semibold text-ink">Tower Construction</h2>
          <p className="mt-1 text-sm text-soft">Coordinators use Project Cash to account for site expenses, including day labour.</p>
          {teams.tower.length === 0 ? <p className="mt-4 text-sm text-soft">No open Tower projects.</p> : (
            <ul className="mt-3 divide-y divide-line">
              {teams.tower.map((project) => (
                <li key={project.project_id} className="space-y-1 py-3">
                  <h3 className="font-medium text-ink">{project.project_name}</h3>
                  <p className="text-sm text-soft">{project.coordinator_names.join(', ') || 'Coordinator to confirm'}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    <Link className={linkStyle} to={'/projects/' + project.project_id + '/summary'} aria-label={'Open project ' + project.project_name}>
                      Open project <ArrowUpRight size={14} aria-hidden />
                    </Link>
                    {teams.can_view_project_cash && (
                      <Link className={linkStyle} to={'/ops/cash?project=' + project.project_id} aria-label={'Project Cash for ' + project.project_name}>
                        Project Cash <ArrowUpRight size={14} aria-hidden />
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {teams.fixed_internet && (
        <section aria-labelledby="fixed-internet-heading" className="rounded-lg border border-line bg-surface p-4 sm:p-5">
          <h2 id="fixed-internet-heading" className="font-display text-lg font-semibold text-ink">Fixed Internet</h2>
          <p className="mt-1 text-sm text-soft">Active jobs and assistants grouped by lead technician.</p>
          {teams.fixed_internet.length === 0 ? <p className="mt-4 text-sm text-soft">No active crews.</p> : (
            <ul className="mt-3 divide-y divide-line">
              {teams.fixed_internet.map((crew) => (
                <li key={crew.lead_id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-medium text-ink">{crew.lead_name}</h3>
                    <p className="rounded-full bg-emerald-tint px-2.5 py-1 text-sm text-emerald-600">{crew.job_count} active {crew.job_count === 1 ? 'job' : 'jobs'}</p>
                  </div>
                  {crew.assistants.length > 0 && (
                    <ul className="space-y-1 text-sm text-soft">
                      {crew.assistants.map((assistant) => (
                        <li key={assistant.id} className="flex justify-between gap-2">
                          <span>{assistant.name}</span><span>{assistant.job_count} {assistant.job_count === 1 ? 'job' : 'jobs'}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Link to="/services/dispatch" className={linkStyle}>Open Dispatch &amp; Queues <ArrowUpRight size={14} aria-hidden /></Link>
        </section>
      )}
    </div>
  )
}
