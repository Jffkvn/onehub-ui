import { describe, expect, it } from 'vitest'
import { validateFieldQuantity } from './fieldDraft'

describe('warehouse request quantity', () => {
  it('uses the shared warehouse count, including quantities already in the draft', () => {
    expect(validateFieldQuantity('3', 2, null)).toBe('Only 2 available. Reduce the quantity to continue.')
    expect(validateFieldQuantity('2', 2, null)).toBe('')
  })

  it('applies the remaining router allowance, stock cap, and 5-router limit with explicit explanations', () => {
    expect(validateFieldQuantity('6', 8, 5)).toBe('You can’t request more than five routers.')
    expect(validateFieldQuantity('3', 2, 5)).toBe('Only 2 available in stock — you can request up to 2 routers.')
    expect(validateFieldQuantity('3', 8, 2)).toBe(
      'You can request up to 2 more routers (2 remaining in your five-router allowance).',
    )
    expect(validateFieldQuantity('1', 5, 0)).toBe(
      'You already have five routers in your allowance, so you can’t request more right now.',
    )
    expect(validateFieldQuantity('2', 8, 2)).toBe('')
  })

  it('requires a positive whole quantity', () => {
    for (const value of ['', '0', '-1', '1.5']) {
      expect(validateFieldQuantity(value, 10, null)).toBe('Enter a positive whole quantity.')
    }
  })
})
