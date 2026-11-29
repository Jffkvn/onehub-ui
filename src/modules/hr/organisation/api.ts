import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { getSupabaseClient } from '@/lib/supabase/client'
import { useAuth } from '@/modules/auth/AuthProvider'
import {
  assertProtectedSessionCurrent,
  captureProtectedSessionSnapshot,
  useProtectedIdentityScope,
} from '@/lib/idempotency/pendingOperations'

const person = z.object({
  id: z.string().uuid(),
  name: z.string(),
  department: z.string().nullable(),
  title: z.string().nullable(),
  manager_id: z.string().uuid().nullable(),
  is_top_level: z.boolean(),
  version: z.number().int().nonnegative(),
})

const structure = z.object({ employees: z.array(person), can_edit: z.boolean() })
const teams = z.object({
  tower: z.array(z.object({
    project_id: z.string().uuid(),
    project_name: z.string(),
    coordinator_names: z.array(z.string()),
  })).nullable(),
  fixed_internet: z.array(z.object({
    lead_id: z.string().uuid(),
    lead_name: z.string(),
    job_count: z.number().int().nonnegative(),
    assistants: z.array(z.object({
      id: z.string().uuid(), name: z.string(), job_count: z.number().int().nonnegative(),
    })),
  })).nullable(),
  can_view_project_cash: z.boolean(),
})

const changes = z.array(z.object({
  id: z.string().uuid(),
  actor_name: z.string().nullable(),
  previous_manager_name: z.string().nullable(),
  manager_name: z.string().nullable(),
  previous_top_level: z.boolean(),
  is_top_level: z.boolean(),
  reason: z.string(),
  changed_at: z.string().datetime({ offset: true }),
}))

export type OrganisationPerson = z.infer<typeof person>
export type OrganisationTeams = z.infer<typeof teams>

interface ReportingChange {
  p_employee_id: string
  p_manager_id: string | null
  p_is_top_level: boolean
  p_expected_version: number
  p_reason: string
}

async function read<T>(rpc: string, schema: z.ZodType<T>, signal: AbortSignal, args?: Record<string, unknown>) {
  const response = await getSupabaseClient().rpc(rpc, args).abortSignal(signal)
  if (response.error) throw response.error
  return schema.parse(response.data)
}

function useScope() {
  const scope = useProtectedIdentityScope(useAuth())
  return { scope, key: ['organisation', scope.identityKey, scope.authEpoch] as const }
}

export function useOrganisationStructure() {
  const { scope, key } = useScope()
  return useQuery({
    queryKey: [...key, 'structure'],
    enabled: scope.isAuthReady,
    queryFn: ({ signal }) => read('rpc_get_organisation_structure', structure, signal),
  })
}

export function useOrganisationTeams(enabled: boolean) {
  const { scope, key } = useScope()
  return useQuery({
    queryKey: [...key, 'teams'],
    enabled: enabled && scope.isAuthReady,
    queryFn: ({ signal }) => read('rpc_get_organisation_teams', teams, signal),
  })
}

export function useOrganisationChanges(employeeId: string, canEdit: boolean) {
  const { scope, key } = useScope()
  return useQuery({
    queryKey: [...key, 'changes', employeeId],
    enabled: canEdit && scope.isAuthReady,
    queryFn: ({ signal }) => read('rpc_list_organisation_changes', changes, signal, { p_employee_id: employeeId }),
  })
}

export function useSaveReportingLine() {
  const { scope, key } = useScope()
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (change: ReportingChange) => {
      const snapshot = captureProtectedSessionSnapshot({
        identityKey: scope.identityKey, authEpoch: scope.authEpoch, isReady: scope.isAuthReady,
      })
      assertProtectedSessionCurrent(snapshot, scope.latestRef.current)
      const { error } = await getSupabaseClient().rpc('rpc_set_organisation_reporting_line', change)
      assertProtectedSessionCurrent(snapshot, scope.latestRef.current)
      if (error) throw error
      await client.invalidateQueries({ queryKey: key })
      assertProtectedSessionCurrent(snapshot, scope.latestRef.current)
    },
  })
}
