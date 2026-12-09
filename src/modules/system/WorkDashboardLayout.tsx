import { ArrowLeft, ArrowUpRight, ChevronRight } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/patterns/PageHeader'
import { cn } from '@/lib/utils'

export const workPanel = 'min-w-0 rounded-xl border border-line bg-surface p-4 sm:p-5'

export const workCardTones = {
  warning: 'border-amber/50 bg-amber-tint',
  danger: 'border-rose/50 bg-rose-tint',
  success: 'border-emerald/40 bg-emerald-tint/70',
}

export const workAccents = {
  teal: {
    surface: 'border-emerald/30 bg-emerald-tint',
    icon: 'bg-emerald/20 text-emerald-800 dark:text-emerald-300',
  },
  amber: {
    surface: 'border-amber/30 bg-amber-tint',
    icon: 'bg-amber/20 text-amber-900 dark:text-amber-300',
  },
  blue: {
    surface: 'border-blue/30 bg-blue-tint',
    icon: 'bg-blue/15 text-blue-800 dark:text-blue-300',
  },
  violet: {
    surface: 'border-violet/30 bg-violet-tint',
    icon: 'bg-violet/15 text-violet-800 dark:text-violet-300',
  },
  rose: {
    surface: 'border-rose/30 bg-rose-tint',
    icon: 'bg-rose/15 text-rose-800 dark:text-rose-300',
  },
}

export type WorkAccent = {
  icon: ComponentType<{ className?: string }>
  tone: keyof typeof workAccents
}

export function WorkIcon({ icon: Icon, tone, className }: WorkAccent & { className?: string }) {
  return (
    <span aria-hidden="true" className={cn('grid size-10 shrink-0 place-items-center rounded-lg', workAccents[tone].icon, className)}>
      <Icon className="size-5" />
    </span>
  )
}

export type WorkRow = {
  id: string
  title: string
  detail?: ReactNode
  href?: string
  action?: string
}

export type WorkLoad = {
  isPending: boolean
  isError: boolean
  refetch: () => unknown
}

export type WorkQueue = {
  key: string
  eyebrow?: string
  title: string
  context: string
  empty: string
  rows: WorkRow[]
  count?: number
  displayValue?: string
  load: WorkLoad
  priority?: 'warning' | 'danger'
  accent?: WorkAccent
  href?: string
}

export function QueueState({ load, children }: { load: WorkLoad; children: ReactNode }) {
  if (load.isError) return (
    <div role="alert" className="flex items-center gap-3 text-sm text-soft">
      <span>Couldn’t load this section.</span>
      <Button size="sm" variant="outline" onClick={() => void load.refetch()}>Retry</Button>
    </div>
  )
  if (load.isPending) return <p role="status" className="text-sm text-muted">Loading…</p>
  return children
}

export function QueuePanel({ queue, limit, embedded = false }: {
  queue: WorkQueue
  limit?: number
  embedded?: boolean
}) {
  const visibleRows = queue.rows.slice(0, limit)
  const totalCount = queue.count ?? queue.rows.length
  const hasRows = totalCount > 0
  return (
    <section className={embedded ? 'min-w-0' : workPanel} aria-label={queue.title}>
      <div className={cn('mb-3 flex flex-wrap justify-between gap-2', queue.accent
        ? cn('items-center rounded-lg px-3 py-2.5', hasRows ? workAccents[queue.accent.tone].surface : 'border border-line bg-canvas/70')
        : 'items-baseline')}>
        <div className="flex min-w-0 items-center gap-3">
          {queue.accent && <WorkIcon {...queue.accent} />}
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-ink">{queue.title}</h2>
            <p className="text-sm text-soft">{queue.context}</p>
          </div>
        </div>
        {!queue.load.isPending && !queue.load.isError && limit !== undefined && totalCount > 0 && (
          <Link className="shrink-0 text-sm font-medium text-teal-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald dark:text-teal-300" to={'?focus=' + queue.key}>
            {totalCount > limit ? `View all ${totalCount}` : `Open queue (${totalCount})`}
          </Link>
        )}
      </div>
      <QueueState load={queue.load}>
        {visibleRows.length ? (
          <ul className="divide-y divide-line">
            {visibleRows.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-base font-medium text-ink">{row.title}</p>
                  {row.detail && <div className="mt-0.5 text-sm text-soft">{row.detail}</div>}
                </div>
                {row.href && <Link aria-label={(row.action ?? 'Open') + ' ' + row.title}
                  to={row.href} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1 py-1 text-sm font-medium text-teal-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald dark:text-teal-300">
                  {row.action ?? 'Open'} <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                </Link>}
              </li>
            ))}
          </ul>
        ) : <p className="py-2 text-sm text-soft">{queue.empty}</p>}
      </QueueState>
      {queue.href && <Link className="mt-3 inline-block text-sm font-medium text-teal-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald dark:text-teal-300" to={queue.href}>Open workspace</Link>}
    </section>
  )
}

export function WorkDashboard({
  title, description, queues, children, action, overviewQueues = [], queuesAfterContent = false,
}: {
  title: string
  description?: string
  queues: WorkQueue[]
  children?: ReactNode
  action?: ReactNode
  overviewQueues?: WorkQueue[]
  queuesAfterContent?: boolean
}) {
  const [params] = useSearchParams()
  const focused = [...queues, ...overviewQueues].find((queue) => queue.key === params.get('focus'))
  if (focused) return (
    <div className="space-y-4">
      <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-teal-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald dark:text-teal-300">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back to dashboard
      </Link>
      <QueuePanel queue={focused} />
    </div>
  )
  const cards = queues.length > 0 && (
    <section aria-label="Work queues" className={cn('grid gap-3 sm:grid-cols-2',
      queues.length === 3 ? 'lg:grid-cols-3' : queues.length === 4 ? 'lg:grid-cols-4' : 'xl:grid-cols-4')}>
      {queues.map((queue) => {
        const totalCount = queue.count ?? queue.rows.length
        const isSettled = !queue.load.isPending && !queue.load.isError
        const isEmpty = isSettled && totalCount === 0
        const hasAttention = Boolean(queue.priority && totalCount > 0 && isSettled)
        return (
          <Link key={queue.key} to={'?focus=' + queue.key}
            className={cn('min-w-0 rounded-xl border border-line bg-surface p-4',
              'group flex items-start justify-between gap-2 hover:border-emerald focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald',
              hasAttention && queue.priority && workCardTones[queue.priority])}>
            <div className="flex min-w-0 items-start gap-2.5">
              {queue.accent && <WorkIcon {...queue.accent} className="size-9" />}
              <div className="min-w-0">
                {queue.eyebrow && (
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{queue.eyebrow}</p>
                )}
                <p className="break-words text-sm font-medium text-ink">{queue.title}</p>
                <p className={cn('mt-1 font-display text-2xl font-semibold tabular-nums sm:text-3xl', isEmpty ? 'text-muted' : 'text-ink')}>
                  {queue.load.isPending || queue.load.isError ? '—' : (queue.displayValue ?? totalCount.toLocaleString('en-UG'))}
                </p>
                <p className="mt-0.5 text-xs text-soft sm:text-sm">{queue.context}</p>
              </div>
            </div>
            <ArrowUpRight className="h-4 w-4 shrink-0 text-muted group-hover:text-emerald" aria-hidden="true" />
          </Link>
        )
      })}
    </section>
  )
  return (
    <div className="space-y-5">
      <PageHeader title={title} subtitle={description} actions={action} className="[&_h1]:sm:text-2xl" />
      {!queuesAfterContent && cards}
      {children}
      {queuesAfterContent && cards}
    </div>
  )
}
