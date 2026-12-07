import { createContext, useContext, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitCrossSessionSync, ForegroundSync } from '@/app/ForegroundSync'
import { MOCK_ROLE_PERMISSIONS } from '@/components/patterns/DevRoleSwitcher'
import { ToastProvider } from '@/components/ui/Toast'
import { resetProtectedSessionRegistryForTest } from '@/lib/idempotency/pendingOperations'
import { getTodayIsoInZone } from '@/modules/attendance/lib/zonedTime'
import type { UserRole } from '@/config/modules'
import { NotificationBell } from '@/modules/notifications/NotificationBell'
import DashboardPage from '@/modules/system/DashboardPage'
import { MyServiceJobsPage } from '../pages/MyServiceJobsPage'
import { ServiceIntakePage } from '../pages/ServiceIntakePage'
import { ServiceRequestDetailPage } from '../pages/ServiceRequestDetailPage'
import type {
  CoordinatorUrgentFlagRow,
  ServiceRequestDetail,
  ServiceRequestListRow,
  ServiceRequestStatus,
  ServiceUrgentRoutingTarget,
} from '../schemas/services'

const DANIEL_ID = '11111111-1111-4111-8111-111111111111'
const STELLA_ID = '22222222-2222-4222-8222-222222222222'
const DISPATCH_ID = '33333333-3333-4333-8333-333333333333'
const REQ_ID = '44444444-4444-4444-8444-444444444441'
const OLD_PENDING_ID = '44444444-4444-4444-8444-444444444442'
const ASGN_ID = '55555555-5555-4555-8555-555555555551'
const VISIT_ID = '66666666-6666-4666-8666-666666666661'
const FLAG_ID = '77777777-7777-4777-8777-777777777771'

interface TestAuthValue {
  status: 'authenticated'
  authEpoch: number
  devPreviewRole: null
  session: { userId: string; email: string }
  access: {
    profile: { id: string; displayName: string; status: 'active' }
    isActive: boolean
    roleKeys: UserRole[]
    permissionKeys: string[]
  }
}

const SessionAuthContext = createContext<TestAuthValue | null>(null)
const { mockRpc, realtimePostgresListeners } = vi.hoisted(() => ({
  mockRpc: vi.fn<(fn: string, args?: Record<string, unknown>) => Promise<unknown>>(),
  realtimePostgresListeners: [] as Array<{ event: string; schema: string; table: string; cb: () => void }>,
}))

vi.mock('@/modules/auth/AuthProvider', () => ({
  useAuth: () => {
    const value = useContext(SessionAuthContext)
    if (!value) throw new Error('Missing SessionAuthContext in test')
    return value
  },
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string, args?: Record<string, unknown>) => mockRpc(fn, args),
    channel: () => {
      const chan = {
        on: (
          type: string,
          filter: { event?: string; schema?: string; table?: string },
          cb: () => void,
        ) => {
          if (type === 'postgres_changes' && filter.table) {
            realtimePostgresListeners.push({
              event: filter.event ?? '*',
              schema: filter.schema ?? 'public',
              table: filter.table,
              cb,
            })
          }
          return chan
        },
        send: vi.fn().mockResolvedValue('ok'),
        subscribe: () => chan,
        unsubscribe: vi.fn().mockResolvedValue('ok'),
      }
      return chan
    },
    removeChannel: vi.fn().mockResolvedValue('ok'),
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        abortSignal: () => chain,
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        then: (resolve: (v: { data: unknown[]; error: null }) => unknown) =>
          Promise.resolve({ data: [], error: null }).then(resolve),
      }
      return chain
    },
    storage: {
      from: () => ({
        upload: vi.fn(),
        createSignedUrl: vi.fn(),
      }),
    },
  }),
}))

function makeAuthValue(
  userId: string,
  displayName: string,
  roleKey: UserRole,
  permissionKeys: string[],
): TestAuthValue {
  return {
    status: 'authenticated',
    authEpoch: 1,
    devPreviewRole: null,
    session: { userId, email: `${roleKey}@egypro.test` },
    access: {
      profile: { id: userId, displayName, status: 'active' },
      isActive: true,
      roleKeys: [roleKey],
      permissionKeys,
    },
  }
}

interface StoredTicket {
  id: string
  internal_code: string
  provider_name: string
  provider_reference: string | null
  request_type: 'installation' | 'maintenance'
  priority: 'normal' | 'high' | 'urgent'
  site_name: string
  area_label: string
  status: ServiceRequestStatus
  version: number
  created_at: string
  submitted_at: string | null
  assigned_at: string | null
  work_completed_at: string | null
  coordinator_reviewed_at: string | null
  reported_to_provider_at: string | null
  provider_confirmed_at: string | null
  provider_report_note: string | null
  provider_confirmation_note: string | null
  active_assignment_id: string | null
  lead_profile_id: string | null
  lead_name: string | null
  visit_status: 'in_progress' | 'work_completed'
  visit_version: number
  checklist: Record<string, boolean>
  customer_confirmed_working: boolean
  work_notes: string
}

interface StoredNotification {
  id: string
  recipientRole: 'service_desk' | 'dispatch'
  title: string
  message: string
  category: 'service_urgent' | 'general'
  is_read: boolean
  created_at: string
  action_path: string | null
}

function createSharedBackend() {
  const todayKampala = getTodayIsoInZone('Africa/Kampala')
  const nowIso = new Date().toISOString()
  const tickets: StoredTicket[] = [
    {
      id: REQ_ID,
      internal_code: 'SRV-2026-0700',
      provider_name: 'Roke Telkom',
      provider_reference: 'RK-700',
      request_type: 'installation',
      priority: 'high',
      site_name: 'Bugolobi Court',
      area_label: 'Bugolobi',
      status: 'in_progress',
      version: 3,
      created_at: nowIso,
      submitted_at: nowIso,
      assigned_at: nowIso,
      work_completed_at: null,
      coordinator_reviewed_at: null,
      reported_to_provider_at: null,
      provider_confirmed_at: null,
      provider_report_note: null,
      provider_confirmation_note: null,
      active_assignment_id: ASGN_ID,
      lead_profile_id: DANIEL_ID,
      lead_name: 'Daniel Okello',
      visit_status: 'in_progress',
      visit_version: 1,
      checklist: {},
      customer_confirmed_working: false,
      work_notes: '',
    },
    {
      id: OLD_PENDING_ID,
      internal_code: 'SRV-2026-0601',
      provider_name: 'Airtel Uganda',
      provider_reference: 'AIR-601',
      request_type: 'maintenance',
      priority: 'normal',
      site_name: 'Nakawa Annex',
      area_label: 'Nakawa',
      status: 'reported_to_provider',
      version: 5,
      created_at: '2026-12-01T08:00:00Z',
      submitted_at: '2026-12-01T08:05:00Z',
      assigned_at: '2026-12-01T08:15:00Z',
      work_completed_at: '2026-12-01T10:00:00Z',
      coordinator_reviewed_at: '2026-12-01T10:00:00Z',
      reported_to_provider_at: '2026-12-01T10:30:00Z',
      provider_confirmed_at: null,
      provider_report_note: 'Reported to Airtel',
      provider_confirmation_note: null,
      active_assignment_id: null,
      lead_profile_id: null,
      lead_name: 'Another Tech',
      visit_status: 'work_completed',
      visit_version: 2,
      checklist: { cable_terminated: true, customer_service_confirmed: true },
      customer_confirmed_working: true,
      work_notes: 'Completed earlier',
    },
  ]

  const urgentFlags: CoordinatorUrgentFlagRow[] = []
  const notifications: StoredNotification[] = []
  let failNextDetail = false

  function kampalaDateOf(iso: string | null): string | null {
    if (!iso) return null
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Kampala',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(iso))
  }

  function toListRow(ticket: StoredTicket): ServiceRequestListRow {
    const flagStatus = urgentFlags.some((f) => f.service_request_id === ticket.id && f.status === 'open')
      ? ('open' as const)
      : ('none' as const)
    return {
      id: ticket.id,
      internal_code: ticket.internal_code,
      provider_name: ticket.provider_name,
      provider_reference: ticket.provider_reference,
      request_type: ticket.request_type,
      priority: ticket.priority,
      site_name: ticket.site_name,
      area_label: ticket.area_label,
      status: ticket.status,
      received_source: 'provider_email',
      provider_received_at: ticket.created_at,
      provider_deadline_at: null,
      submitted_at: ticket.submitted_at,
      accepted_at: ticket.assigned_at,
      assigned_at: ticket.assigned_at,
      work_completed_at: ticket.work_completed_at,
      coordinator_reviewed_at: ticket.coordinator_reviewed_at,
      reported_to_provider_at: ticket.reported_to_provider_at,
      provider_confirmed_at: ticket.provider_confirmed_at,
      intake_owner_profile_id: STELLA_ID,
      accepted_by_profile_id: DISPATCH_ID,
      lead_profile_id: ticket.lead_profile_id,
      lead_name: ticket.lead_name,
      assistant_count: 0,
      open_urgent_count: flagStatus === 'open' ? 1 : 0,
      highest_urgent_status: flagStatus,
      customer_confirmed_working:
        ticket.status === 'coordinator_reviewed' || ticket.status === 'work_completed'
          ? ticket.customer_confirmed_working
          : null,
      version: ticket.version,
    }
  }

  function toDetail(ticket: StoredTicket): ServiceRequestDetail {
    return {
      viewer_scope: 'full',
      id: ticket.id,
      internal_code: ticket.internal_code,
      provider_name: ticket.provider_name,
      provider_reference: ticket.provider_reference,
      request_type: ticket.request_type,
      priority: ticket.priority,
      site_name: ticket.site_name,
      area_label: ticket.area_label,
      physical_address: 'Plot 20 Luthuli Ave',
      access_instructions: 'Gate security desk',
      customer_contact_name: 'Peter Kato',
      customer_contact_phone: '+256700222333',
      summary: 'Install customer fibre ONT and test throughput',
      intake_internal_notes: null,
      received_source: 'provider_email',
      provider_received_at: ticket.created_at,
      provider_deadline_at: null,
      status: ticket.status,
      created_at: ticket.created_at,
      submitted_at: ticket.submitted_at,
      accepted_at: ticket.assigned_at,
      assigned_at: ticket.assigned_at,
      work_completed_at: ticket.work_completed_at,
      coordinator_reviewed_at: ticket.coordinator_reviewed_at,
      reported_to_provider_at: ticket.reported_to_provider_at,
      provider_confirmed_at: ticket.provider_confirmed_at,
      provider_report_note: ticket.provider_report_note,
      provider_confirmation_note: ticket.provider_confirmation_note,
      version: ticket.version,
      active_assignment_id: ticket.active_assignment_id,
      active_episode_number: ticket.active_assignment_id ? 1 : null,
      my_assignment_role: ticket.lead_profile_id === DANIEL_ID && ticket.active_assignment_id ? 'lead' : null,
      active_crew: ticket.lead_name && ticket.active_assignment_id
        ? [{ profile_id: DANIEL_ID, display_name: ticket.lead_name, assignment_role: 'lead' }]
        : [],
      visits: [
        {
          id: VISIT_ID,
          assignment_id: ASGN_ID,
          visit_number: 1,
          lead_profile_id: DANIEL_ID,
          lead_name: 'Daniel Okello',
          visit_status: ticket.visit_status,
          checklist: ticket.checklist,
          customer_confirmed_working: ticket.customer_confirmed_working,
          work_notes: ticket.work_notes,
          photo_paths: [],
          outcome: ticket.visit_status === 'work_completed' ? 'completed' : null,
          follow_up_reason: null,
          arrival_at: ticket.assigned_at ?? ticket.created_at,
          ended_at: ticket.work_completed_at,
          version: ticket.visit_version,
          contributors: [],
        },
      ],
      urgent_flags: urgentFlags
        .filter((f) => f.service_request_id === ticket.id)
        .map((f) => ({
          id: f.id,
          visit_id: f.visit_id,
          reason_code: f.reason_code,
          routing_target: f.routing_target,
          summary: f.summary,
          status: f.status,
          reported_by: f.reported_by,
          reported_by_name: f.reported_by_name,
          reported_at: f.reported_at,
          version: f.version,
          delivery_summary: null,
          deliveries: [],
        })),
      events: [],
    }
  }

  return {
    tickets,
    urgentFlags,
    notifications,
    setFailNextDetail(next: boolean) {
      failNextDetail = next
    },
    handleRpc(fn: string, args: Record<string, unknown> = {}) {
      if (fn === 'rpc_service_list_checklists') {
        return {
          data: {
            installation: [{ key: 'ont_mounted', label: 'ONT / customer equipment mounted' }],
            maintenance: [{ key: 'fault_isolated', label: 'Fault isolated and resolved' }],
          },
          error: null,
        }
      }
      if (fn === 'rpc_service_get_overview_counts') {
        const countStatus = (status: ServiceRequestStatus) => tickets.filter((t) => t.status === status).length
        const incomingToday = tickets.filter((t) => kampalaDateOf(t.created_at) === todayKampala && t.status !== 'draft').length
        const closedToday = tickets.filter((t) => t.status === 'provider_confirmed' && kampalaDateOf(t.provider_confirmed_at) === todayKampala).length
        const readyToReport = tickets.filter(
          (t) =>
            (t.status === 'coordinator_reviewed' || t.status === 'work_completed') &&
            t.customer_confirmed_working,
        ).length
        const awaitingCustomerConfirmation = tickets.filter(
          (t) =>
            (t.status === 'coordinator_reviewed' || t.status === 'work_completed') &&
            !t.customer_confirmed_working,
        ).length
        return {
          data: {
            total_count: tickets.length,
            installation: { total: 1, active: countStatus('in_progress'), submitted: 0, follow_up_required: 0, work_completed: 0, open_urgent_tickets: 0, open_urgent_flags: 0 },
            maintenance: { total: 1, active: 0, submitted: 0, follow_up_required: 0, work_completed: 0, open_urgent_tickets: 0, open_urgent_flags: 0 },
            queues: {
              intake_attention_count: readyToReport + awaitingCustomerConfirmation + countStatus('reported_to_provider'),
              draft_count: countStatus('draft'),
              submitted_count: countStatus('submitted'),
              assigned_count: countStatus('assigned'),
              in_progress_count: countStatus('in_progress'),
              follow_up_required_count: countStatus('follow_up_required'),
              work_completed_count: countStatus('work_completed'),
              coordinator_reviewed_count: countStatus('coordinator_reviewed'),
              ready_to_report_count: readyToReport,
              awaiting_customer_confirmation_count: awaitingCustomerConfirmation,
              incoming_today_count: incomingToday,
              closed_today_count: closedToday,
              service_desk_urgent_count: urgentFlags.filter((f) => f.status !== 'resolved' && ['service_desk', 'both'].includes(f.routing_target ?? 'dispatch')).length,
              reported_to_provider_count: countStatus('reported_to_provider'),
              provider_confirmed_count: countStatus('provider_confirmed'),
              cancelled_count: 0,
              open_urgent_tickets: 0,
              open_urgent_flags: urgentFlags.filter((f) => f.status !== 'resolved').length,
            },
          },
          error: null,
        }
      }
      if (fn === 'rpc_service_list_requests') {
        const statuses = args.p_statuses as ServiceRequestStatus[] | null | undefined
        const dateScope = args.p_date_scope as
          | 'incoming_today'
          | 'closed_today'
          | 'ready_to_report'
          | 'awaiting_customer_confirmation'
          | undefined
        const limit = typeof args.p_limit === 'number' ? args.p_limit : 50
        const offset = typeof args.p_offset === 'number' ? args.p_offset : 0
        let rows = tickets.slice()
        if (dateScope === 'incoming_today') {
          rows = rows.filter((t) => t.status !== 'draft' && kampalaDateOf(t.created_at) === todayKampala)
        } else if (dateScope === 'closed_today') {
          rows = rows.filter((t) => t.status === 'provider_confirmed' && kampalaDateOf(t.provider_confirmed_at) === todayKampala)
        } else if (dateScope === 'ready_to_report') {
          rows = rows.filter(
            (t) =>
              (t.status === 'coordinator_reviewed' || t.status === 'work_completed') &&
              t.customer_confirmed_working,
          )
        } else if (dateScope === 'awaiting_customer_confirmation') {
          rows = rows.filter(
            (t) =>
              (t.status === 'coordinator_reviewed' || t.status === 'work_completed') &&
              !t.customer_confirmed_working,
          )
        } else if (statuses?.length) {
          rows = rows.filter((t) => statuses.includes(t.status))
        }
        const rank = (t: StoredTicket) => {
          if ((t.status === 'coordinator_reviewed' || t.status === 'work_completed') && !t.customer_confirmed_working) {
            return 0
          }
          switch (t.status) {
            case 'draft':
              return 1
            case 'submitted':
              return 2
            case 'follow_up_required':
              return 3
            case 'in_progress':
              return 4
            case 'assigned':
              return 5
            case 'work_completed':
              return 6
            case 'coordinator_reviewed':
              return 7
            case 'reported_to_provider':
              return 8
            case 'provider_confirmed':
              return 9
            default:
              return 10
          }
        }
        if (dateScope === 'closed_today') {
          rows.sort((a, b) => (b.provider_confirmed_at ?? '').localeCompare(a.provider_confirmed_at ?? ''))
        } else {
          rows.sort((a, b) => {
            const diff = rank(a) - rank(b)
            if (diff !== 0) return diff
            return b.created_at.localeCompare(a.created_at)
          })
        }
        const paged = rows.slice(offset, offset + limit)
        return {
          data: { total_count: rows.length, limit, offset, rows: paged.map(toListRow) },
          error: null,
        }
      }
      if (fn === 'rpc_get_my_assigned_requests') {
        const scope = args.p_assignment_scope as 'active' | 'awaiting_review' | 'historical'
        const myTickets = tickets.filter((t) => t.lead_profile_id === DANIEL_ID)
        const classify = (t: StoredTicket): 'active' | 'awaiting_review' | 'historical' => {
          if (['work_completed', 'coordinator_reviewed', 'reported_to_provider'].includes(t.status)) {
            return 'awaiting_review'
          }
          if (['provider_confirmed', 'cancelled'].includes(t.status)) return 'historical'
          return 'active'
        }
        const activeCount = myTickets.filter((t) => classify(t) === 'active').length
        const reviewCount = myTickets.filter((t) => classify(t) === 'awaiting_review').length
        const histCount = myTickets.filter((t) => classify(t) === 'historical').length
        const matched = myTickets.filter((t) => classify(t) === scope)
        return {
          data: {
            total_count: matched.length,
            active_count: activeCount,
            awaiting_review_count: reviewCount,
            historical_count: histCount,
            limit: 50,
            offset: 0,
            rows: matched.map((t) => ({
              id: t.id,
              internal_code: t.internal_code,
              request_type: t.request_type,
              priority: t.priority,
              site_name: t.site_name,
              area_label: t.area_label,
              status: t.status,
              provider_name: t.provider_name,
              provider_deadline_at: null,
              is_active_assignment: t.active_assignment_id !== null,
              assignment_bucket: classify(t),
              my_role: t.active_assignment_id ? 'lead' : null,
              open_visit_id: t.visit_status === 'in_progress' ? VISIT_ID : null,
              open_urgent_count: 0,
              version: t.version,
            })),
          },
          error: null,
        }
      }
      if (fn === 'rpc_get_service_request_detail_with_motorbike') {
        if (failNextDetail) {
          return { data: null, error: { message: 'Temporary connection drop', code: 'P0001' } }
        }
        const t = tickets.find((row) => row.id === args.p_id)
        return t ? { data: toDetail(t), error: null } : { data: null, error: { message: 'Not found' } }
      }
      if (fn === 'rpc_service_complete_visit') {
        const t = tickets.find((row) => row.id === REQ_ID) ?? tickets[0]
        const checklist = (args.p_checklist as Record<string, boolean>) ?? {}
        if (
          args.p_outcome === 'completed' &&
          Object.hasOwn(checklist, 'customer_service_confirmed') &&
          checklist.customer_service_confirmed !== true
        ) {
          return { data: null, error: { message: 'Confirm that the customer verified service is working.' } }
        }
        const now = new Date().toISOString()
        t.checklist = checklist
        t.customer_confirmed_working = checklist.customer_service_confirmed === true
        t.work_notes = typeof args.p_work_notes === 'string' ? args.p_work_notes : ''
        t.visit_status = 'work_completed'
        t.visit_version += 1
        t.status = 'coordinator_reviewed'
        t.work_completed_at = now
        t.coordinator_reviewed_at = now
        t.version += 1
        notifications.unshift(
          {
            id: '88888888-8888-4888-8888-888888888801',
            recipientRole: 'service_desk',
            title: `${t.internal_code} ready to report to provider`,
            message: t.customer_confirmed_working
              ? `${t.site_name} finished field work with customer confirmation.`
              : `${t.site_name} completed on an earlier app version (confirm customer service status before reporting).`,
            category: 'general',
            is_read: false,
            created_at: now,
            action_path: `/services/requests/${t.id}`,
          },
          {
            id: '88888888-8888-4888-8888-888888888802',
            recipientRole: 'dispatch',
            title: `${t.internal_code} completed in field`,
            message: t.customer_confirmed_working
              ? `Customer confirmed service is working; handed off to Service Desk.`
              : `Completed from an earlier app version; sent to Service Desk.`,
            category: 'general',
            is_read: false,
            created_at: now,
            action_path: `/services/requests/${t.id}`,
          },
        )
        return {
          data: {
            request_id: args.p_request_id,
            operation_type: 'service_complete_visit',
            replayed: false,
            result: { status: t.status, version: t.version },
          },
          error: null,
        }
      }
      if (fn === 'rpc_service_confirm_customer_working') {
        const t = tickets.find((row) => row.id === args.p_id)!
        t.customer_confirmed_working = true
        t.checklist = { ...t.checklist, customer_service_confirmed: true }
        t.status = 'coordinator_reviewed'
        t.version += 1
        return {
          data: {
            request_id: args.p_request_id,
            operation_type: 'service_confirm_customer_working',
            replayed: false,
            result: {
              id: t.id,
              visit_id: VISIT_ID,
              status: t.status,
              customer_confirmed_working: true,
              version: t.version,
            },
          },
          error: null,
        }
      }
      if (fn === 'rpc_service_report_to_provider') {
        const t = tickets.find((row) => row.id === args.p_id)!
        if (!t.customer_confirmed_working) {
          return {
            data: null,
            error: {
              code: '22023',
              message: 'CUSTOMER_CONFIRMATION_REQUIRED: Record customer service confirmation before reporting this job to the provider.',
            },
          }
        }
        const now = new Date().toISOString()
        t.status = 'reported_to_provider'
        t.reported_to_provider_at = now
        t.provider_report_note = (args.p_note as string) ?? null
        t.version += 1
        return {
          data: {
            request_id: args.p_request_id,
            operation_type: 'service_report_to_provider',
            replayed: false,
            result: { status: t.status, version: t.version },
          },
          error: null,
        }
      }
      if (fn === 'rpc_service_confirm_provider_handoff') {
        const t = tickets.find((row) => row.id === args.p_id)!
        const now = new Date().toISOString()
        t.status = args.p_decision === 'confirmed' ? 'provider_confirmed' : 'follow_up_required'
        if (args.p_decision === 'confirmed') {
          t.provider_confirmed_at = now
          t.active_assignment_id = null
        }
        t.version += 1
        return {
          data: {
            request_id: args.p_request_id,
            operation_type: 'service_confirm_provider_handoff',
            replayed: false,
            result: { status: t.status, version: t.version },
          },
          error: null,
        }
      }
      if (fn === 'rpc_service_raise_urgent_flag') {
        const t = tickets.find((row) => row.id === args.p_service_request_id)!
        const routingTarget = (args.p_routing_target as ServiceUrgentRoutingTarget) ?? 'service_desk'
        const now = new Date().toISOString()
        const newFlag: CoordinatorUrgentFlagRow = {
          id: FLAG_ID,
          service_request_id: t.id,
          visit_id: (args.p_visit_id as string | null) ?? null,
          reason_code: args.p_reason_code as CoordinatorUrgentFlagRow['reason_code'],
          routing_target: routingTarget,
          summary: typeof args.p_summary === 'string' ? args.p_summary : '',
          status: 'open',
          reported_by: DANIEL_ID,
          reported_by_name: 'Daniel Okello',
          reported_at: now,
          version: 1,
          internal_code: t.internal_code,
          site_name: t.site_name,
          area_label: t.area_label,
          request_type: t.request_type,
          request_status: t.status,
          delivery_summary: null,
          deliveries: [],
        }
        urgentFlags.push(newFlag)
        return {
          data: {
            request_id: args.p_request_id,
            operation_type: 'service_raise_urgent_flag',
            replayed: false,
            result: { flag_id: FLAG_ID },
          },
          error: null,
        }
      }
      if (fn === 'rpc_service_list_urgent_flags') {
        const routingTarget = args.p_routing_target as ServiceUrgentRoutingTarget | undefined
        const rows = urgentFlags.filter((f) => {
          if (f.status === 'resolved') return false
          if (!routingTarget) return true
          return f.routing_target === routingTarget || f.routing_target === 'both'
        })
        return {
          data: {
            total_count: rows.length,
            open_count: rows.filter((f) => f.status === 'open').length,
            acknowledged_count: rows.filter((f) => f.status === 'acknowledged').length,
            failed_delivery_flags_count: 0,
            limit: 25,
            offset: 0,
            rows,
          },
          error: null,
        }
      }
      if (fn === 'rpc_service_get_activity_summary') {
        return {
          data: {
            today: todayKampala,
            yesterday: { from_date: '2026-12-03', to_date: '2026-12-03', submitted_count: 1, visits_completed_count: 1, provider_confirmed_count: 1 },
            last_7_days: { from_date: '2026-11-27', to_date: todayKampala, submitted_count: 4, visits_completed_count: 3, provider_confirmed_count: 2 },
          },
          error: null,
        }
      }
      if (fn === 'rpc_get_notification_bell_state') {
        return {
          data: {
            total_count: notifications.length,
            unread_count: notifications.filter((n) => !n.is_read).length,
            unread_urgent_count: 0,
            filter: 'all',
            filtered_count: notifications.length,
            limit: 20,
            offset: 0,
            rows: notifications.map(({ id, recipientRole, title, message, category, is_read, created_at, action_path }) => ({
              id,
              recipient_profile_id: recipientRole === 'service_desk' ? STELLA_ID : DISPATCH_ID,
              title,
              message,
              category,
              is_read,
              created_at,
              action_path,
            })),
          },
          error: null,
        }
      }
      if (fn === 'rpc_list_service_request_routers') return { data: [], error: null }
      if (fn === 'rpc_list_my_router_float') {
        return {
          data: { cap: 5, pending_count: 0, confirmed_count: 0, faulty_count: 0, active_total: 0, remaining_slots: 5, items: [] },
          error: null,
        }
      }
      if (fn === 'rpc_get_attendance_today') {
        return {
          data: { enabled: true, enrolled: true, is_workday: true, timezone: 'Africa/Kampala', day: null },
          error: null,
        }
      }
      return { data: null, error: null }
    },
  }
}

function SessionWrapper({
  auth,
  queryClient,
  initialPath,
  onNavigateRef,
}: {
  auth: TestAuthValue
  queryClient: QueryClient
  initialPath: string
  onNavigateRef?: (fn: (path: string) => void) => void
}) {
  function NavCapture() {
    const navigate = useNavigate()
    if (onNavigateRef) {
      onNavigateRef((path: string) => void navigate(path))
    }
    return null
  }

  return (
    <SessionAuthContext.Provider value={auth}>
      <QueryClientProvider client={queryClient}>
        <ForegroundSync />
        <ToastProvider>
          <MemoryRouter initialEntries={[initialPath]}>
            <NavCapture />
            <NotificationBell />
            <Routes>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/services/my-jobs" element={<MyServiceJobsPage />} />
              <Route path="/services/intake" element={<ServiceIntakePage />} />
              <Route path="/services/requests/:id" element={<ServiceRequestDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </SessionAuthContext.Provider>
  )
}

function SessionHarness() {
  const [danielQc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [stellaQc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [dispatchQc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const danielAuth = makeAuthValue(DANIEL_ID, 'Daniel Okello', 'service_technician', MOCK_ROLE_PERMISSIONS.service_technician)
  const stellaAuth = makeAuthValue(STELLA_ID, 'Stella Namukasa', 'service_desk', MOCK_ROLE_PERMISSIONS.service_desk)
  const dispatchAuth = makeAuthValue(DISPATCH_ID, 'Sarah Coordinator', 'service_coordinator', MOCK_ROLE_PERMISSIONS.service_coordinator)

  let navDaniel: (path: string) => void = () => {}

  return (
    <div>
      <section data-testid="daniel-session">
        <button type="button" onClick={() => navDaniel('/services/my-jobs')}>
          Daniel Go Jobs
        </button>
        <SessionWrapper
          auth={danielAuth}
          queryClient={danielQc}
          initialPath={`/services/requests/${REQ_ID}?from=/services/my-jobs`}
          onNavigateRef={(fn) => { navDaniel = fn }}
        />
      </section>
      <section data-testid="stella-session">
        <SessionWrapper
          auth={stellaAuth}
          queryClient={stellaQc}
          initialPath="/dashboard"
        />
      </section>
      <section data-testid="dispatch-session">
        <SessionAuthContext.Provider value={dispatchAuth}>
          <QueryClientProvider client={dispatchQc}>
            <ForegroundSync />
            <ToastProvider>
              <MemoryRouter>
                <NotificationBell />
              </MemoryRouter>
            </ToastProvider>
          </QueryClientProvider>
        </SessionAuthContext.Provider>
      </section>
    </div>
  )
}

describe('Cross-session Fixed Internet handoff, foreground sync, Refresh, and urgent routing', () => {
  let backend: ReturnType<typeof createSharedBackend>

  beforeEach(() => {
    window.localStorage.clear()
    resetProtectedSessionRegistryForTest()
    backend = createSharedBackend()
    realtimePostgresListeners.length = 0
    mockRpc.mockReset()
    mockRpc.mockImplementation((fn: string, args?: Record<string, unknown>) => Promise.resolve(backend.handleRpc(fn, args)))
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('syncs Daniel completion -> Stella dashboard Ready to report -> Provider confirmation -> Closed today & Daniel Past Jobs across live sessions', async () => {
    render(<SessionHarness />)

    const danielEl = screen.getByTestId('daniel-session')
    const stellaEl = screen.getByTestId('stella-session')
    const dispatchEl = screen.getByTestId('dispatch-session')

    // Initial state on Stella's open dashboard: Incoming today 1 (old ticket stays in Awaiting confirmation 1), Ready to report 0, Closed today 0
    await waitFor(() => {
      expect(within(stellaEl).getByRole('link', { name: /Incoming today.*1/i })).toBeInTheDocument()
    })
    expect(within(stellaEl).getByRole('link', { name: /Ready to report.*0/i })).toBeInTheDocument()
    expect(within(stellaEl).getByRole('link', { name: /Awaiting provider confirmation.*1/i })).toBeInTheDocument()
    expect(within(stellaEl).getByRole('link', { name: /Closed today.*0/i })).toBeInTheDocument()

    // Daniel tries completing without customer confirmation
    fireEvent.click(await within(danielEl).findByRole('checkbox', { name: /ONT \/ customer equipment mounted/i }))
    fireEvent.change(
      within(danielEl).getByPlaceholderText(/Document work done, signal readings/i),
      { target: { value: 'ONT spliced, -17dBm optical signal verified.' } },
    )
    fireEvent.click(within(danielEl).getByRole('button', { name: /Complete Work/i }))
    expect(
      await within(danielEl).findByText(/Confirm with the customer that service is working before completing the job/i),
    ).toBeInTheDocument()

    // Daniel checks customer confirmation and completes
    fireEvent.click(within(danielEl).getByRole('checkbox', { name: /Customer confirmed service is working/i }))
    fireEvent.click(within(danielEl).getByRole('button', { name: /Complete Work/i }))
    await within(danielEl).findByText('Ready to report to provider')
    const completeVisitCall = mockRpc.mock.calls.find(([fn]) => fn === 'rpc_service_complete_visit')
    expect(completeVisitCall?.[1]?.p_checklist).toEqual(
      expect.objectContaining({ customer_service_confirmed: true }),
    )

    // Refresh button: verifies failure -> Retry -> Updated states
    backend.setFailNextDetail(true)
    fireEvent.click(within(danielEl).getByRole('button', { name: 'Refresh' }))
    expect(await within(danielEl).findByText(/Refresh failed/i)).toBeInTheDocument()
    backend.setFailNextDetail(false)
    fireEvent.click(within(danielEl).getByRole('button', { name: 'Retry' }))
    expect(await within(danielEl).findByText('Updated')).toBeInTheDocument()

    // Without firing visibilitychange/focus, open Stella & Dispatch sessions sync automatically via live BroadcastChannel push
    await waitFor(() => {
      expect(within(stellaEl).getByRole('link', { name: /Ready to report.*1/i })).toBeInTheDocument()
    })

    // Both Service Desk (with ticket link) and Dispatch (awareness) received notifications
    expect(backend.notifications.find((n) => n.recipientRole === 'service_desk')?.action_path).toBe(`/services/requests/${REQ_ID}`)
    expect(backend.notifications.find((n) => n.recipientRole === 'dispatch')).toBeTruthy()
    await waitFor(() => {
      expect(within(dispatchEl).getByRole('button', { name: /Notifications.*2 unread/i })).toBeInTheDocument()
    })

    // Switch Daniel to My Jobs -> ticket is in With Service Desk showing next owner, NOT Active
    fireEvent.click(within(danielEl).getByRole('button', { name: 'Daniel Go Jobs' }))
    await waitFor(() => {
      expect(within(danielEl).getByRole('button', { name: /With Service Desk \(1\)/i })).toBeInTheDocument()
    })
    expect(within(danielEl).getByText('Next action: Service Desk to report completion to Roke Telkom')).toBeInTheDocument()
    expect(within(danielEl).getByRole('button', { name: /Active \(0\)/i })).toBeInTheDocument()

    // Stella clicks Ready to report card -> opens intake queue -> opens ticket -> reports to provider -> records confirmation
    fireEvent.click(within(stellaEl).getByRole('link', { name: /Ready to report.*1/i }))
    const reportLink = await within(stellaEl).findByRole('button', { name: 'Report to Provider' })
    fireEvent.click(reportLink.closest('a')!)
    fireEvent.click(await within(stellaEl).findByRole('button', { name: 'Report to Provider' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Record Reported to Provider' }))

    await waitFor(() => {
      expect(within(stellaEl).getByRole('button', { name: 'Record Provider Outcome' })).toBeInTheDocument()
    })

    // Open Daniel My Jobs refreshes automatically to "awaiting confirmation from Roke Telkom" without manual focus
    await waitFor(() => {
      expect(within(danielEl).getByText('Next action: Service Desk awaiting confirmation from Roke Telkom')).toBeInTheDocument()
    })

    // Stella records provider confirmation
    fireEvent.click(within(stellaEl).getByRole('button', { name: 'Record Provider Outcome' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm Provider Closure' }))
    await within(stellaEl).findByText('Closed · Provider confirmed')

    // Open Daniel My Jobs automatically moves ticket from With Service Desk (0) to Past Jobs (1)
    await waitFor(() => {
      expect(within(danielEl).getByRole('button', { name: /With Service Desk \(0\)/i })).toBeInTheDocument()
      expect(within(danielEl).getByRole('button', { name: /Past Jobs \(1\)/i })).toBeInTheDocument()
    })
    expect(within(danielEl).getByText('SRV-2026-0700')).toBeInTheDocument()
  })

  it('moves a closed ticket out of pending queue and into Closed today on Stella dashboard & raises provider alert to Service Desk', async () => {
    // Verify Stella dashboard card counts right after closure + Service Desk urgent flag visibility
    const stQc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const stellaAuth = makeAuthValue(STELLA_ID, 'Stella Namukasa', 'service_desk', MOCK_ROLE_PERMISSIONS.service_desk)

    // Pre-mark Bugolobi as provider_confirmed today via backend and add a Service Desk urgent flag
    backend.handleRpc('rpc_service_complete_visit', {
      p_request_id: REQ_ID,
      p_outcome: 'completed',
      p_checklist: { ont_mounted: true, customer_service_confirmed: true },
      p_work_notes: 'Confirmed by customer',
    })
    backend.handleRpc('rpc_service_report_to_provider', { p_id: REQ_ID })
    backend.handleRpc('rpc_service_confirm_provider_handoff', { p_id: REQ_ID, p_decision: 'confirmed' })
    backend.handleRpc('rpc_service_raise_urgent_flag', {
      p_service_request_id: OLD_PENDING_ID,
      p_reason_code: 'provider_reference_issue',
      p_routing_target: 'service_desk',
      p_summary: 'ISP portal ticket number rejected',
    })

    render(
      <SessionAuthContext.Provider value={stellaAuth}>
        <QueryClientProvider client={stQc}>
          <ToastProvider>
            <MemoryRouter initialEntries={['/dashboard']}>
              <Routes>
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/services/intake" element={<ServiceIntakePage />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>
      </SessionAuthContext.Provider>,
    )

    expect(await screen.findByRole('link', { name: /Awaiting provider confirmation.*1/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Closed today.*1/i })).toBeInTheDocument()
    expect(screen.getByText('ISP portal ticket number rejected')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review Alert' })).toBeInTheDocument()

    // Clicking Closed today card opens intake queue showing the confirmed ticket
    fireEvent.click(screen.getByRole('link', { name: /Closed today.*1/i }))
    expect(await screen.findByText('SRV-2026-0700')).toBeInTheDocument()
  })

  it('routes urgent flags by target so service_desk alerts stay actionable only by Service Desk while both reaches Dispatch too', async () => {
    backend.handleRpc('rpc_service_raise_urgent_flag', {
      p_service_request_id: REQ_ID,
      p_visit_id: VISIT_ID,
      p_reason_code: 'provider_provisioning',
      p_routing_target: 'service_desk',
      p_summary: 'ONT activation stuck on Roke OLTs',
    })

    const dispatchQc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const dispatchAuth = makeAuthValue(
      DISPATCH_ID,
      'Sarah Coordinator',
      'service_coordinator',
      MOCK_ROLE_PERMISSIONS.service_coordinator,
    )
    const dispatchView = render(
      <SessionAuthContext.Provider value={dispatchAuth}>
        <QueryClientProvider client={dispatchQc}>
          <ToastProvider>
            <MemoryRouter initialEntries={[`/services/requests/${REQ_ID}`]}>
              <Routes>
                <Route path="/services/requests/:id" element={<ServiceRequestDetailPage />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>
      </SessionAuthContext.Provider>,
    )

    expect(await screen.findByText('ONT activation stuck on Roke OLTs')).toBeInTheDocument()
    expect(screen.getByText('Routed to Service Desk')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Resolve Flag' })).not.toBeInTheDocument()
    dispatchView.unmount()

    const stellaQc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const stellaAuth = makeAuthValue(
      STELLA_ID,
      'Stella Namukasa',
      'service_desk',
      MOCK_ROLE_PERMISSIONS.service_desk,
    )
    render(
      <SessionAuthContext.Provider value={stellaAuth}>
        <QueryClientProvider client={stellaQc}>
          <ToastProvider>
            <MemoryRouter initialEntries={[`/services/requests/${REQ_ID}`]}>
              <Routes>
                <Route path="/services/requests/:id" element={<ServiceRequestDetailPage />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>
      </SessionAuthContext.Provider>,
    )

    expect(await screen.findByText('ONT activation stuck on Roke OLTs')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Acknowledge' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Resolve Flag' })).toBeInTheDocument()
  })

  it('updates Ruth open Warehouse dashboard automatically via BroadcastChannel and Supabase Realtime postgres_changes without focus/visibility events', async () => {
    const ruthId = '88888888-8888-4888-8888-888888888888'
    let fieldCount = 0

    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'rpc_list_stock_requests') {
        return Promise.resolve({ error: null, data: [] })
      }
      if (fn === 'rpc_list_employee_equipment') {
        return {
          abortSignal: () => Promise.resolve({
            error: null,
            data: { linked: true, requests: [], issued: [], total: 0 },
          }),
        } as unknown as Promise<unknown>
      }
      if (fn === 'rpc_list_router_float_overview') {
        return {
          abortSignal: () => Promise.resolve({
            error: null,
            data: { cap: 5, technicians: [], available_routers: [], active_float: [] },
          }),
        } as unknown as Promise<unknown>
      }
      if (fn === 'rpc_read_field_stock') {
        const requests = Array.from({ length: fieldCount }, (_, idx) => ({
          id: `99999999-9999-4999-8999-99999999990${idx + 1}`,
          warehouse_id: '00000000-0000-4000-8000-000000000001',
          warehouse_name: 'Kampala Central',
          requester_name: `Tech ${idx + 1}`,
          status: 'requested',
          finance_value: null,
          created_at: '2026-12-04T10:00:00Z',
          approved_at: null,
          handed_over_at: null,
          lines: [
            {
              id: `99999999-9999-4999-8999-99999999991${idx + 1}`,
              kind: 'router',
              item_key: 'Huawei',
              name: 'Huawei HG8245H5',
              quantity: 1,
              serials: [],
            },
          ],
        }))
        return {
          abortSignal: () => Promise.resolve({
            error: null,
            data: {
              catalog: [],
              router_allowance: 5,
              pending_count: fieldCount,
              requests,
            },
          }),
        } as unknown as Promise<unknown>
      }
      if (fn === 'rpc_get_notification_bell_state') {
        return Promise.resolve({
          error: null,
          data: {
            total_count: 0,
            unread_count: 0,
            unread_urgent_count: 0,
            filter: 'all',
            filtered_count: 0,
            limit: 20,
            offset: 0,
            rows: [],
          },
        })
      }
      if (fn === 'rpc_get_attendance_today') {
        return Promise.resolve({
          error: null,
          data: { enabled: true, enrolled: true, is_workday: true, timezone: 'Africa/Kampala', day: null },
        })
      }
      return Promise.resolve({ error: null, data: null })
    })

    const ruthQc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const ruthAuth = makeAuthValue(
      ruthId,
      'Ruth Namono',
      'warehouse_manager',
      ['inventory.read', 'inventory.issue'],
    )

    render(
      <SessionWrapper
        auth={ruthAuth}
        queryClient={ruthQc}
        initialPath="/dashboard"
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Pending requests.*0/i })).toBeInTheDocument()
    })

    // 1. Live BroadcastChannel signal updates Ruth's open screen without focus/visibilitychange
    fieldCount = 1
    act(() => {
      emitCrossSessionSync('warehouse')
    })
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Pending requests.*1/i })).toBeInTheDocument()
    })

    // 2. Supabase Realtime postgres_changes callback on stock_requests / notifications updates Ruth's open screen too
    fieldCount = 2
    const stockListener = realtimePostgresListeners.find((entry) => entry.table === 'stock_requests')
    expect(stockListener).toBeTruthy()
    act(() => {
      stockListener?.cb()
    })
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Pending requests.*2/i })).toBeInTheDocument()
    })
  })

  it('keeps Ready to report at 0 for unconfirmed legacy completion, surfaces Confirm customer service in Needs your attention even with 8 drafts, and increments Ready to report once confirmed', async () => {
    backend.handleRpc('rpc_service_complete_visit', {
      p_request_id: REQ_ID,
      p_outcome: 'completed',
      p_checklist: { ont_mounted: true },
      p_work_notes: 'Submitted from older iPhone build without customer_service_confirmed.',
    })
    // Seed 8 drafts so an 8-row preview sorted draft-first would have crowded out the unconfirmed job
    for (let i = 1; i <= 8; i += 1) {
      backend.tickets.push({
        id: `44444444-4444-4444-8444-44444444010${i}`,
        internal_code: `SRV-2026-080${i}`,
        provider_name: 'Roke Telkom',
        provider_reference: `RK-DRAFT-${i}`,
        request_type: 'installation',
        priority: 'normal',
        site_name: `Busy Draft Site ${i}`,
        area_label: 'Kololo',
        status: 'draft',
        version: 1,
        created_at: new Date().toISOString(),
        submitted_at: null,
        assigned_at: null,
        work_completed_at: null,
        coordinator_reviewed_at: null,
        reported_to_provider_at: null,
        provider_confirmed_at: null,
        provider_report_note: null,
        provider_confirmation_note: null,
        active_assignment_id: null,
        lead_profile_id: null,
        lead_name: null,
        visit_status: 'in_progress',
        visit_version: 1,
        checklist: {},
        customer_confirmed_working: false,
        work_notes: '',
      })
    }

    const stellaQc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const stellaAuth = makeAuthValue(
      STELLA_ID,
      'Stella Namukasa',
      'service_desk',
      MOCK_ROLE_PERMISSIONS.service_desk,
    )
    let navStella: (path: string) => void = () => {}

    render(
      <SessionWrapper
        auth={stellaAuth}
        queryClient={stellaQc}
        initialPath="/dashboard"
        onNavigateRef={(fn) => { navStella = fn }}
      />,
    )

    // Ready to report card must NOT count unconfirmed legacy job, while Needs your attention surfaces Confirm customer service ahead of all 8 drafts
    expect(await screen.findByRole('link', { name: /Ready to report.*0/i })).toBeInTheDocument()
    const attentionHeading = screen.getByRole('heading', { name: /Needs your attention/i })
    const attentionSection = attentionHeading.closest('section')!
    expect(within(attentionSection).getByText('SRV-2026-0700')).toBeInTheDocument()
    expect(within(attentionSection).getByText('Awaiting customer confirmation')).toBeInTheDocument()
    expect(within(attentionSection).getByRole('button', { name: 'Confirm customer service' })).toBeInTheDocument()
    expect(within(attentionSection).getByRole('link', { name: /All awaiting confirmation \(1\)/i })).toHaveAttribute(
      'href',
      '/services/intake?queue=awaiting_customer_confirmation',
    )

    // Clicking the full confirmation queue link opens only unconfirmed completed jobs (none of the drafts)
    fireEvent.click(within(attentionSection).getByRole('link', { name: /All awaiting confirmation \(1\)/i }))
    expect(await screen.findByText('SRV-2026-0700')).toBeInTheDocument()
    expect(screen.queryByText('SRV-2026-0801')).not.toBeInTheDocument()

    // Return to dashboard, verify Ready to report queue excludes unconfirmed job, then open via Needs your attention
    act(() => {
      navStella('/dashboard')
    })
    fireEvent.click(await screen.findByRole('link', { name: /Ready to report.*0/i }))
    await waitFor(() => {
      expect(screen.queryByText('SRV-2026-0700')).not.toBeInTheDocument()
    })

    act(() => {
      navStella('/dashboard')
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm customer service' }))

    expect(await screen.findByText('Awaiting customer confirmation')).toBeInTheDocument()
    expect(screen.getByText(/Customer confirmation required before reporting to provider/i)).toBeInTheDocument()

    const reportBtn = screen.getByRole('button', { name: 'Report to Provider' })
    expect(reportBtn).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Customer Working' }))
    fireEvent.change(
      await screen.findByPlaceholderText(/Who confirmed service is working/i),
      { target: { value: 'Customer confirmed optical light and browsing.' } },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Customer Service Working' }))

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'rpc_service_confirm_customer_working',
        expect.objectContaining({ p_id: REQ_ID }),
      )
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Report to Provider' })).not.toBeDisabled()
    })
    expect(screen.queryByText(/Customer confirmation required before reporting to provider/i)).not.toBeInTheDocument()

    // Return to Service Desk dashboard: Ready to report increments from 0 -> 1 and confirmation link clears
    act(() => {
      navStella('/dashboard')
    })
    expect(await screen.findByRole('link', { name: /Ready to report.*1/i })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /All awaiting confirmation/i })).not.toBeInTheDocument()

    // Clicking Ready to report card opens the confirmed ticket in the linked queue
    fireEvent.click(screen.getByRole('link', { name: /Ready to report.*1/i }))
    expect(await screen.findByText('SRV-2026-0700')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Report to Provider' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Report to Provider' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Record Reported to Provider' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Record Provider Outcome' })).toBeInTheDocument()
    })
  })

  it('refreshes Daniel open My Jobs automatically via backend service_live_signals when older Service Desk closes with zero notifications or broadcast', async () => {
    backend.handleRpc('rpc_service_complete_visit', {
      p_request_id: REQ_ID,
      p_outcome: 'completed',
      p_checklist: { ont_mounted: true, customer_service_confirmed: true },
      p_work_notes: 'Confirmed working',
    })

    const danielQc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const danielAuth = makeAuthValue(
      DANIEL_ID,
      'Daniel Okello',
      'service_technician',
      MOCK_ROLE_PERMISSIONS.service_technician,
    )

    render(
      <SessionWrapper
        auth={danielAuth}
        queryClient={danielQc}
        initialPath="/services/my-jobs"
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /With Service Desk \(1\)/i })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /Past Jobs \(0\)/i })).toBeInTheDocument()

    // Simulate older Service Desk client reporting + closing with zero notifications and zero BroadcastChannel/broadcast messages
    const notifCountBefore = backend.notifications.length
    backend.handleRpc('rpc_service_report_to_provider', { p_id: REQ_ID })
    backend.handleRpc('rpc_service_confirm_provider_handoff', { p_id: REQ_ID, p_decision: 'confirmed' })
    expect(backend.notifications.length).toBe(notifCountBefore)

    const liveSignalListener = realtimePostgresListeners.find((entry) => entry.table === 'service_live_signals')
    expect(liveSignalListener).toBeTruthy()
    act(() => {
      liveSignalListener?.cb()
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /With Service Desk \(0\)/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Past Jobs \(1\)/i })).toBeInTheDocument()
    })
  })
})
