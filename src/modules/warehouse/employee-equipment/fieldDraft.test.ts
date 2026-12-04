import { describe, expect, it } from 'vitest'
import { validateFieldQuantity } from './fieldDraft'

describe('warehouse request quantity', () => {
  it('uses the shared warehouse count, including quantities already in the draft', () => {
    expect(validateFieldQuantity('3', 2, null)).toBe('Only 2 available. Reduce the quantity to continue.')
    expect(validateFieldQuantity('2', 2, null)).toBe('')
  })

  it('applies the remaining router allowance in addition to stock limits', () => {
    expect(validateFieldQuantity('3', 8, 2)).toBe('You can request 2 more routers.')
    expect(validateFieldQuantity('2', 8, 2)).toBe('')
  })

  it('requires a positive whole quantity', () => {
    for (const value of ['', '0', '-1', '1.5']) {
      expect(validateFieldQuantity(value, 10, null)).toBe('Enter a positive whole quantity.')
    }
  })
})
