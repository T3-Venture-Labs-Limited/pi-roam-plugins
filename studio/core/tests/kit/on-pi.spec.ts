// @vitest-environment jsdom
// What the page adds to Pi's own controls; what those do by themselves is Pi's to test.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useRef, useState } from 'react'
import { Chip, IconButton, Menu, Popover, SegmentedControl, type MenuEntry } from '../../src/kit/index.ts'
import { cleanup, click, flush, h, key, mount, q, qa } from './helpers.ts'

afterEach(cleanup)

function Card() {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  return h('div', {},
    h(Chip, { ref: anchor, id: 'opens', onClick: () => { setOpen((o) => !o) } }, 'Ratio'),
    h('button', { id: 'elsewhere' }, 'Elsewhere'),
    h(Popover, { open, onOpenChange: setOpen, anchor, label: 'Ratios' }, h('button', { id: 'one' }, 'One'), h('button', { id: 'two', 'data-autofocus': '' }, 'Two')))
}

describe('Popover', () => {
  it('names itself, tells its anchor, focuses the marked control; Escape closes it and gives the focus back', async () => {
    mount(h(Card)); const anchor = q('#opens')
    anchor.focus(); click(anchor); await flush(20)
    const card = q('.stk-popover')
    expect(card.getAttribute('aria-label')).toBe('Ratios')
    expect([anchor.getAttribute('aria-expanded'), anchor.getAttribute('aria-controls')]).toEqual(['true', card.id])
    expect(document.activeElement?.id).toBe('two')
    key(document.activeElement, 'Escape'); await flush(20)
    expect(document.querySelector('.stk-popover')).toBeNull()
    expect(anchor.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(anchor)
  })
  it('a press on its anchor closes it once (never closes and opens again), one elsewhere closes it too', async () => {
    mount(h(Card)); const anchor = q('#opens')
    click(anchor); await flush(20)
    click(anchor); await flush(20)
    expect(document.querySelector('.stk-popover')).toBeNull()
    click(anchor); await flush(20)
    click(q('#elsewhere')); await flush(20)
    expect(document.querySelector('.stk-popover')).toBeNull()
  })
})

describe('Menu', () => {
  const items: MenuEntry[] = [
    { type: 'label', id: 'head', text: '117 items' },
    { id: 'open', label: 'Open', shortcut: 'O' },
    { id: 'helpers', label: 'Show helpers', kind: 'checkbox', checked: true },
    { type: 'separator', id: 'line' },
    { type: 'section', id: 'more', label: 'More', items: [{ id: 'gone', label: 'Gone', disabled: true }] },
  ]
  it('draws items, checks, words and sections; a checkbox leaves it open, an item closes it', async () => {
    const onSelect = vi.fn()
    mount(h(Menu, { label: 'More', items, onSelect, children: h(IconButton, { label: 'More', icon: '…' }) }))
    click(q('[aria-label="More"]')); await flush(20)
    expect(q('[role="menu"]').textContent).toContain('117 items')
    expect(q('[role="menuitemcheckbox"]').getAttribute('aria-checked')).toBe('true')
    expect(qa('[role="menuitem"]').map((row) => row.getAttribute('aria-disabled'))).toEqual([null, 'true'])
    expect(q('[role="group"]').textContent).toContain('More')
    click(q('[role="menuitemcheckbox"]')); await flush(20)
    expect(document.querySelector('[role="menu"]')).not.toBeNull()
    click(qa('[role="menuitem"]')[0]!); await flush(20)
    expect(onSelect.mock.calls.map(([id]) => id as string)).toEqual(['helpers', 'open'])
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })
})

describe('SegmentedControl', () => {
  it('has one choice always, and says only a new one', () => {
    const onChange = vi.fn()
    mount(h(SegmentedControl<string>, { id: 's', label: 'Scope', value: 'a', onChange, options: [{ value: 'a', label: 'All', count: 3 }, { value: 'b', label: 'This' }, { value: 'c', label: 'Off', disabled: true }] }))
    expect(qa('button').map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false'])
    click(q('#s-a')); expect(onChange).not.toHaveBeenCalled()
    click(q('#s-b')); expect(onChange).toHaveBeenCalledExactlyOnceWith('b')
  })
})
