import { z } from 'zod'

import { assertProtectedSessionCurrent, captureProtectedSessionSnapshot, type IdentityScopeRef } from '@/lib/idempotency/pendingOperations'
import { getSupabaseClient } from '@/lib/supabase/client'

const kind = z.enum(['router', 'tool', 'material'])
const id = z.string().uuid()
const status = z.enum(['requested', 'finance_review', 'finance_cleared', 'approved', 'handed_over', 'declined', 'cancelled'])
const unit = z.object({ id, serial_number: z.string() })
const catalogItem = z.object({
  warehouse_id: id, warehouse_name: z.string(), kind, item_key: z.string(),
  name: z.string(), unit: z.string(), available: z.number().int().positive(),
})
const request = z.object({
  id, warehouse_id: id, warehouse_name: z.string(), requester_name: z.string().nullable(), status,
  finance_value: z.number().nullable().optional(), created_at: z.string(), approved_at: z.string().nullable(), handed_over_at: z.string().nullable(),
  lines: z.object({
    id, kind, item_key: z.string(), name: z.string(), quantity: z.number().int(), serials: z.string().array(),
  }).array(),
})
const response = z.object({
  catalog: catalogItem.array(),
  requests: request.array(),
  focused_request: request.nullable().optional(),
  total_count: z.number().int().optional(),
  limit: z.number().int().optional(),
  offset: z.number().int().optional(),
  has_more: z.boolean().optional(),
  pending_count: z.number().int().optional(),
  pending_approval_count: z.number().int().optional(),
  approved_pickup_count: z.number().int().optional(),
  router_allowance: z.number().int(),
})

export type WarehouseItem = z.infer<typeof catalogItem>
export type FieldStockRequest = z.infer<typeof request>
export type FieldStockAction = 'approve' | 'handover' | 'decline' | 'cancel' | 'clear_finance'
export type DraftStockLine = Pick<WarehouseItem, 'kind' | 'item_key'> & { quantity: number }
export type StockSerial = z.infer<typeof unit>
export interface FieldStockReadOptions {
  requestId?: string | null
  stage?: 'all' | 'pending_approval' | 'approved_pickup' | 'completed' | null
  status?: string | null
  search?: string | null
  limit?: number
  offset?: number
}

export function fieldStockApi(scope: IdentityScopeRef) {
  async function call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    const snapshot = captureProtectedSessionSnapshot({
      identityKey: scope.identityKey, authEpoch: scope.authEpoch, isReady: scope.isAuthReady,
    })
    const check = () => {
      signal?.throwIfAborted()
      assertProtectedSessionCurrent(snapshot, scope.latestRef.current)
    }
    check()
    const rpc = getSupabaseClient().rpc(name, args)
    const result = await (signal ? rpc.abortSignal(signal) : rpc)
    check()
    if (result.error) throw new Error(result.error.message || 'The warehouse could not complete this action.')
    return result.data
  }

  return {
    async read(
      manage: boolean,
      signal: AbortSignal,
      requestOrOptions?: string | null | FieldStockReadOptions,
    ) {
      const options: FieldStockReadOptions = typeof requestOrOptions === 'string'
        ? { requestId: requestOrOptions }
        : (requestOrOptions ?? {})
      return response.parse(
        await call(
          'rpc_read_field_stock',
          {
            p_manage: manage,
            ...(options.requestId ? { p_request_id: options.requestId } : {}),
            ...(options.stage && options.stage !== 'all' ? { p_stage: options.stage } : {}),
            ...(options.status ? { p_status: options.status } : {}),
            ...(options.search?.trim() ? { p_search: options.search.trim() } : {}),
            ...(options.limit !== undefined ? { p_limit: options.limit } : {}),
            ...(options.offset !== undefined ? { p_offset: options.offset } : {}),
          },
          signal,
        ),
      )
    },
    async submit(requestId: string, warehouseId: string, lines: DraftStockLine[]) {
      return id.parse(await call('rpc_submit_field_stock_request', {
        p_id: requestId, p_warehouse_id: warehouseId, p_lines: lines,
      }))
    },
    async serials(lineId: string, search: string, signal: AbortSignal) {
      return unit.array().parse(await call('rpc_find_field_stock_serials', {
        p_line_id: lineId, p_search: search,
      }, signal))
    },
    async manage(requestId: string, action: FieldStockAction, selection: Record<string, string[]> = {}) {
      return status.parse(await call('rpc_manage_field_stock_request', {
        p_id: requestId, p_action: action, p_selection: selection,
      }))
    },
  }
}
