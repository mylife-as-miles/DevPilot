import { describe, expect, it } from 'vitest'
import { canDispatch, type DispatchFacts } from '@shared/verification'

describe('dispatch policy', () => {
  for (let mask = 0; mask < 16; mask++) {
    const bits = mask.toString(2).padStart(4, '0')
    it('checks cancellation, prerequisites, ownership and approval for ' + bits, () => {
      expect(
        canDispatch({
          cancelled: bits[0] === '1',
          prerequisitesMet: bits[1] === '1',
          ownsSlot: bits[2] === '1',
          approved: bits[3] === '1',
        }),
      ).toBe(bits === '0111')
    })
  }

  it('fails closed when a required signal is absent or not a boolean', () => {
    const valid = { cancelled: false, prerequisitesMet: true, ownsSlot: true, approved: true }
    for (const key of Object.keys(valid)) {
      for (const value of [undefined, null, 0, 1, 'false', 'true']) {
        expect(canDispatch({ ...valid, [key]: value } as DispatchFacts)).toBe(false)
      }
    }
  })
})
