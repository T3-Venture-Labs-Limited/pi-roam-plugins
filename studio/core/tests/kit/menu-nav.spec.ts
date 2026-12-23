import { describe, expect, it } from 'vitest'
import { stepIndex } from '../../src/kit/menu-nav.ts'

const items = [{ text: 'Apple' }, { text: 'Avocado', disabled: true }, { text: 'Banana' }, { text: 'Blueberry' }, { text: 'Cherry', disabled: true }]

describe('menu-nav', () => {
  it('walks enabled rows and wraps', () => {
    expect(stepIndex(items, -1, 1)).toBe(0)
    expect(stepIndex(items, 0, 1)).toBe(2)
    expect(stepIndex(items, 3, 1)).toBe(0)
    expect(stepIndex(items, 0, -1)).toBe(3)
    expect(stepIndex(items, items.length, -1)).toBe(3)
    expect(stepIndex(items, 3, 1, false)).toBe(-1)
    expect(stepIndex([], 0, 1)).toBe(-1)
    expect(stepIndex([{ text: 'a', disabled: true }], -1, 1)).toBe(-1)
  })
})
