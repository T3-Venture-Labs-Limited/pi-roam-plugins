// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { Chip, ChipSelect } from '../../src/kit/Chip.tsx'
import { cleanup, click, flush, h, mount, q, qa, type } from './helpers.ts'

afterEach(cleanup)

describe('Chip', () => {
  it('is a button with an icon, its words and a chevron', () => {
    mount(h(Chip, { icon: h('i', { className: 'ico' }), chevron: true, selected: true, id: 'c' }, '3:2'))
    const chip = q('#c')
    expect(chip.getAttribute('type')).toBe('button')
    expect(chip.hasAttribute('data-selected')).toBe(true)
    expect(chip.querySelector('.ico')).not.toBeNull()
    expect(chip.textContent).toBe('3:2')
    expect(chip.querySelectorAll('svg')).toHaveLength(1)
  })

  it('supports toggle chips and disabled', () => {
    const onClick = vi.fn()
    mount(h(Chip, { 'aria-pressed': true, onClick, id: 'c' }, 'Audio'), )
    click(q('#c'))
    expect(onClick).toHaveBeenCalledTimes(1)
    cleanup()
    mount(h(Chip, { disabled: true, onClick, id: 'd' }, 'Off'))
    expect((q('#d') as HTMLButtonElement).disabled).toBe(true)
  })
})

const ratios = [
  { value: '1:1', label: '1:1' },
  { value: '3:2', label: '3:2', description: 'Landscape' },
  { value: '16:9', label: '16:9', disabled: true },
]

describe('ChipSelect', () => {
  function Harness(props: { searchable?: boolean }) {
    const [value, setValue] = useState<string | undefined>('3:2')
    return h(ChipSelect<string>, { value, onChange: setValue, options: ratios, label: 'Aspect ratio', searchable: props.searchable ?? false })
  }

  it('names the chip with its label and value and opens a radio menu; a choice changes the chip and closes it', async () => {
    mount(h(Harness))
    const chip = q('button.stk-chip')
    expect(chip.getAttribute('aria-label')).toBe('Aspect ratio: 3:2')
    click(chip); await flush(20)
    expect(q('[role="menu"]').getAttribute('aria-label')).toBe('Aspect ratio')
    const radios = qa('[role="menuitemradio"]')
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    expect(radios[2]?.getAttribute('aria-disabled')).toBe('true')
    click(radios[0]!); await flush(20)
    expect(q('button.stk-chip').textContent).toBe('1:1')
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('searchable mode opens a combobox', async () => {
    mount(h(Harness, { searchable: true }))
    click(q('button.stk-chip')); await flush(20)
    expect(document.activeElement?.getAttribute('role')).toBe('combobox')
    type(document.activeElement as HTMLInputElement, '16')
    expect(qa('[role="option"]').map((o) => o.textContent)).toEqual(['16:9'])
  })

  it('shows the placeholder when nothing is selected', () => {
    mount(h(ChipSelect<string>, { value: undefined, onChange: () => {}, options: ratios, label: 'Style', placeholder: 'Style' }))
    expect(q('button.stk-chip').getAttribute('aria-label')).toBe('Style: Style')
    expect(q('button.stk-chip').hasAttribute('data-selected')).toBe(false)
  })
})
