import { describe, expect, it } from 'vitest'
import { closureStats, pendingEquipmentRequests, fallsOnDay, lateReturn, previousWorkDate, previousWorkDateLabel, runningLow } from './workDashboardData'

describe('work dashboard counts', () => {
  it('uses provider receipt to confirmation and keeps missing deadlines out of on-time totals', () => {
    const record = {
      provider_received_at: '2026-11-24T09:00:00+03:00',
      provider_confirmed_at: '2026-11-24T13:00:00+03:00',
      provider_deadline_at: '2026-11-24T14:00:00+03:00',
    }
    expect(closureStats([
      record,
      { ...record, provider_confirmed_at: '2026-11-24T15:00:00+03:00' },
      { ...record, provider_deadline_at: null },
      { ...record, provider_confirmed_at: null },
      { ...record, provider_confirmed_at: '2026-11-24T07:00:00+03:00' },
    ])).toEqual({ hours: 14 / 3, timed: 3, onTime: 1, withDeadline: 2 })
  })

  it('counts a provider deadline even when receipt time was omitted at intake', () => {
    expect(closureStats([{
      provider_received_at: null,
      provider_confirmed_at: '2026-11-24T13:00:00+03:00',
      provider_deadline_at: '2026-11-24T14:00:00+03:00',
    }])).toEqual({ hours: null, timed: 0, onTime: 1, withDeadline: 1 })
  })

  it('does not double-count equipment requests already handed to a stock queue', () => {
    expect(pendingEquipmentRequests([
      { id: 'one', stock_request_id: 'stock', status: 'awaiting_approval' },
      { id: 'two', stock_request_id: null, status: 'pending' },
      { id: 'three', stock_request_id: null, status: 'fulfilled' },
      { id: 'four', stock_request_id: null, status: 'needs_information' },
    ]).map(({ id }) => id)).toEqual(['two', 'four'])
  })

  it('compares against Kampala dates, return due dates, and item reorder levels', () => {
    expect(fallsOnDay('2026-11-24T22:00:00Z', '2026-11-25')).toBe(true)
    expect(fallsOnDay(null, '2026-11-25')).toBe(false)
    expect(lateReturn('2026-11-25', '2026-11-25')).toBe(false)
    expect(lateReturn('2026-11-24', '2026-11-25')).toBe(true)
    expect(runningLow({ balance: 3, reorder_level: 2 })).toBe(false)
    expect(runningLow({ balance: 2, reorder_level: 2 })).toBe(true)
  })

  it('skips Sundays when resolving the previous workday', () => {
    expect(previousWorkDate('2026-11-24')).toBe('2026-11-23')
    expect(previousWorkDate('2026-11-29')).toBe('2026-11-28')
    expect(previousWorkDate('2026-11-30')).toBe('2026-11-28')
    expect(previousWorkDateLabel('2026-11-29', '2026-11-28')).toBe('Yesterday · 28 Nov')
    expect(previousWorkDateLabel('2026-11-30', '2026-11-28')).toBe('Previous workday · 28 Nov')
  })
})
