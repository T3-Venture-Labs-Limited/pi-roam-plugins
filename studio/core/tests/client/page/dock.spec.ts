// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://localhost/"}
import { createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Dock } from '../../../src/client/page/Dock.tsx'
import { MODES, type Mode } from '../../../src/client/page/studio-store.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('Dock', () => {
  let host: HTMLDivElement
  let root: Root
  let current: Mode
  const render = (): void => { act(() => { root.render(h(Dock, { mode: current, onChange: (m: Mode) => { current = m; render() } })) }) }
  beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); current = 'image'; render() })
  afterEach(() => { act(() => { root.unmount() }); host.remove() })

  const tabs = (): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  const press = async (el: Element, key: string): Promise<void> => { await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) }) }

  it('renders the seven modes in order, each with its name, as a labelled tablist', () => {
    expect(host.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Studio mode')
    expect(tabs().map((t) => t.textContent)).toEqual(['Image', 'Video', 'Edit', 'Enhance', 'Restyle', 'Voice', 'Gallery'])
    expect(tabs().map((t) => t.dataset['mode'])).toEqual([...MODES])
  })

  it('marks the selected mode and makes it the only tab stop', () => {
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false', 'false', 'false', 'false'])
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1])
  })

  it('arrow keys switch mode, move focus with it and wrap; Home/End jump', async () => {
    tabs()[0]!.focus()
    await press(tabs()[0]!, 'ArrowRight')
    expect(current).toBe('video')
    expect(document.activeElement).toBe(tabs()[1])
    await press(tabs()[1]!, 'End')
    expect(current).toBe('gallery')
    await press(tabs()[6]!, 'ArrowRight')
    expect(current).toBe('image')
    await press(tabs()[0]!, 'ArrowLeft')
    expect(current).toBe('gallery')
    await press(tabs()[6]!, 'Home')
    expect(current).toBe('image')
  })

  it('clicking selects; other keys do nothing', async () => {
    act(() => { tabs()[3]!.click() })
    expect(current).toBe('enhance')
    await press(tabs()[3]!, 'a')
    expect(current).toBe('enhance')
  })
})
