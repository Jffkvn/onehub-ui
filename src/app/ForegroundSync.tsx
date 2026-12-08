import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getSupabaseClient } from '@/lib/supabase/client'
import { useAuth } from '@/modules/auth/AuthProvider'

export type CrossSessionSyncTopic = 'service' | 'warehouse' | 'all'

const LIVE_SYNC_CHANNEL = 'onehub-live-sync'
const LIVE_SYNC_EVENT = 'queue-sync'
const FOREGROUND_SYNC_COOLDOWN_MS = 1500

const foregroundSyncKeys = [
  ['field-services'],
  ['work-dashboard'],
  ['field-stock'],
  ['warehouse'],
  ['employee-equipment'],
  ['notifications'],
] as const

const topicQueryKeys: Record<CrossSessionSyncTopic, ReadonlyArray<readonly string[]>> = {
  service: [['field-services'], ['work-dashboard'], ['notifications']],
  warehouse: [['field-stock'], ['warehouse'], ['employee-equipment'], ['work-dashboard'], ['notifications']],
  all: foregroundSyncKeys,
}

type RealtimeChannelHandle = {
  send?: (args: {
    type: 'broadcast'
    event: string
    payload: Record<string, unknown>
  }) => unknown
  unsubscribe?: () => unknown
}

let activeRealtimeChannel: RealtimeChannelHandle | null = null

function parseSyncTopic(value: unknown): CrossSessionSyncTopic {
  if (value === 'service' || value === 'warehouse' || value === 'all') return value
  return 'all'
}

export function emitCrossSessionSync(topic: CrossSessionSyncTopic = 'all') {
  const payload = { topic, at: Date.now() }

  if (typeof BroadcastChannel === 'function') {
    try {
      const channel = new BroadcastChannel(LIVE_SYNC_CHANNEL)
      channel.postMessage(payload)
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          try {
            channel.close()
          } catch {
            // Ignore cleanup errors on closed channels
          }
        }, 50)
      } else {
        channel.close()
      }
    } catch {
      // BroadcastChannel unavailable or blocked in restricted context
    }
  }

  if (activeRealtimeChannel && typeof activeRealtimeChannel.send === 'function') {
    try {
      void Promise.resolve(
        activeRealtimeChannel.send({
          type: 'broadcast',
          event: LIVE_SYNC_EVENT,
          payload,
        }),
      ).catch(() => {
        // Realtime broadcast best-effort only
      })
    } catch {
      // Ignore synchronous send errors when disconnected
    }
  }
}

export function ForegroundSync() {
  const queryClient = useQueryClient()
  const auth = useAuth()
  const signedIn = auth.status === 'authenticated'
  const recipientProfileId = auth.access?.profile?.id ?? auth.session?.userId ?? null

  useEffect(() => {
    if (!signedIn || typeof window === 'undefined' || typeof document === 'undefined') return

    const invalidateTopic = (topic: CrossSessionSyncTopic) => {
      for (const queryKey of topicQueryKeys[topic]) {
        void queryClient.invalidateQueries({ queryKey: [...queryKey] })
      }
    }

    let lastSyncAt = 0
    const syncActiveQueues = () => {
      if (document.visibilityState === 'hidden') return
      const now = Date.now()
      if (now - lastSyncAt < FOREGROUND_SYNC_COOLDOWN_MS) return
      lastSyncAt = now
      invalidateTopic('all')
    }

    let broadcast: BroadcastChannel | null = null
    if (typeof BroadcastChannel === 'function') {
      try {
        broadcast = new BroadcastChannel(LIVE_SYNC_CHANNEL)
        broadcast.onmessage = (event: MessageEvent<unknown>) => {
          const data = event?.data
          const rawTopic = data && typeof data === 'object' && 'topic' in data ? (data as { topic?: unknown }).topic : undefined
          invalidateTopic(parseSyncTopic(rawTopic))
        }
      } catch {
        broadcast = null
      }
    }

    let supabaseClient: ReturnType<typeof getSupabaseClient> | null = null
    let realtimeChannel: RealtimeChannelHandle | null = null
    try {
      supabaseClient = getSupabaseClient()
    } catch {
      supabaseClient = null
    }

    if (supabaseClient && typeof supabaseClient.channel === 'function') {
      try {
        const channel = supabaseClient.channel(LIVE_SYNC_CHANNEL, {
          config: { broadcast: { self: false } },
        })
        if (channel && typeof channel.on === 'function') {
          channel.on('broadcast', { event: LIVE_SYNC_EVENT }, (msg: { payload?: { topic?: unknown } }) => {
            invalidateTopic(parseSyncTopic(msg?.payload?.topic))
          })
          channel.on(
            'postgres_changes',
            recipientProfileId
              ? {
                  event: 'INSERT',
                  schema: 'public',
                  table: 'notifications',
                  filter: `recipient_profile_id=eq.${recipientProfileId}`,
                }
              : {
                  event: 'INSERT',
                  schema: 'public',
                  table: 'notifications',
                },
            () => invalidateTopic('all'),
          )
          channel.on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'stock_requests' },
            () => invalidateTopic('warehouse'),
          )
          channel.on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'service_live_signals' },
            () => invalidateTopic('service'),
          )
          if (typeof channel.subscribe === 'function') {
            channel.subscribe()
          }
          realtimeChannel = channel
          activeRealtimeChannel = realtimeChannel
        }
      } catch {
        realtimeChannel = null
      }
    }

    document.addEventListener('visibilitychange', syncActiveQueues)
    window.addEventListener('focus', syncActiveQueues)
    window.addEventListener('pageshow', syncActiveQueues)
    window.addEventListener('online', syncActiveQueues)
    return () => {
      document.removeEventListener('visibilitychange', syncActiveQueues)
      window.removeEventListener('focus', syncActiveQueues)
      window.removeEventListener('pageshow', syncActiveQueues)
      window.removeEventListener('online', syncActiveQueues)
      if (broadcast) {
        try {
          broadcast.close()
        } catch {
          // Ignore close errors
        }
      }
      if (activeRealtimeChannel === realtimeChannel) {
        activeRealtimeChannel = null
      }
      if (realtimeChannel) {
        try {
          if (supabaseClient && typeof supabaseClient.removeChannel === 'function') {
            void Promise.resolve(
              supabaseClient.removeChannel(realtimeChannel as Parameters<typeof supabaseClient.removeChannel>[0]),
            ).catch(() => {})
          } else if (typeof realtimeChannel.unsubscribe === 'function') {
            void Promise.resolve(realtimeChannel.unsubscribe()).catch(() => {})
          }
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }, [queryClient, recipientProfileId, signedIn])

  return null
}
