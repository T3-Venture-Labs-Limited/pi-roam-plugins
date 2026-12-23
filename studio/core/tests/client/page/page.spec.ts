// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://localhost/"}
import { createElement as h, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioPage } from '../../../src/client/page/StudioPage.tsx'
import { modeViews } from '../../../src/client/page/mode-registry.ts'
import { getState, resetStudioStore, openedIn } from '../../../src/client/page/studio-store.ts'
import { liveStore } from '../../../src/client/workbench/live.ts'
import type { JobView } from '../../../src/client/workbench/types.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const byId = {
  s1: { id: 's1', displayTitle: 'Spring launch visuals', cwd: '/w/shop', updatedAt: Date.now() - 120_000 },
  s2: { id: 's2', displayTitle: 'Studio redesign', cwd: '/w/ohmydsh', updatedAt: Date.now() - 3_600_000 },
}
const sessions = { ids: ['s1', 's2'], byId, settled: ['gone-session'] }
const workspaces = { items: [{ path: '/w/shop', title: 'shop', sessionIds: ['s1'] }, { path: '/w/ohmydsh', title: 'ohmydsh', sessionIds: ['s2'] }] }
const job = (over: Partial<JobView>): JobView => ({ id: 'j1', state: 'running', op: 'generate', modelId: 'grok-sub:grok-imagine', provider: 'grok-sub' as never, createdAt: 1, updatedAt: 2, assetIds: [], origin: 'ui', attempt: 1, ...over })

// The mode views registered by other teams (stage: image/video) would replace the placeholders this spec asserts on: take them out for the shell tests.
const registered = { ...modeViews }

describe('StudioPage', () => {
  let host: HTMLDivElement
  let root: Root
  const mount = (props: Record<string, unknown> = {}): void => { act(() => { root.render(h(StudioPage, { host: { sessions, workspaces }, place: {}, onPlace: () => {}, openSettings: () => {}, ...props } as never)) }) }
  const click = (el: Element | null | undefined): void => { act(() => { (el as HTMLElement).click() }) }
  const settle = async (): Promise<void> => { await act(async () => { await new Promise((r) => setTimeout(r, 20)) }) }
  const q = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel)

  beforeEach(() => {
    for (const k of Object.keys(modeViews)) delete modeViews[k as keyof typeof modeViews]
    resetStudioStore(); liveStore.set({ jobs: {}, connected: false, loaded: true })
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))))
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  })
  afterEach(() => { act(() => { root.unmount() }); host.remove(); vi.unstubAllGlobals(); for (const k of Object.keys(modeViews)) delete modeViews[k as keyof typeof modeViews]; Object.assign(modeViews, registered) })

  it('shows the placeholder for a mode without a view and the registered view once one is mounted in the registry', () => {
    mount()
    expect(host.querySelector('[data-placeholder-mode="image"]')).not.toBeNull()
    modeViews.image = ({ mode }) => h('div', { 'data-test-view': mode }, 'real view')
    act(() => { root.unmount() }); root = createRoot(host); mount()
    expect(host.querySelector('[data-test-view="image"]')?.textContent).toBe('real view')
    expect(host.querySelector('[data-placeholder-mode]')).toBeNull()
  })

  it('switches mode through the dock and moves the address with it', () => {
    const onPlace = vi.fn()
    mount({ place: { mode: 'image' }, onPlace })
    click(host.querySelector('[data-mode="gallery"]'))
    expect(getState().mode).toBe('gallery')
    expect(onPlace).toHaveBeenCalledExactlyOnceWith({ mode: 'gallery' }, 'go')
    expect(host.querySelector('[data-placeholder-mode="gallery"]')).not.toBeNull()
    expect(host.querySelector('#sv-outlet')?.getAttribute('aria-labelledby')).toBe('sv-dock-gallery')
  })

  it('opens on the mode its address names, and follows it; a bare one takes the mode the person was in', () => {
    const onPlace = vi.fn()
    mount({ place: { mode: 'video' }, onPlace })
    expect(getState().mode).toBe('video')
    mount({ place: { mode: 'gallery', asset: 'a1' }, onPlace })
    expect(getState()).toMatchObject({ mode: 'gallery', detail: { assetId: 'a1' } })
    expect(onPlace).not.toHaveBeenCalled()
    act(() => { root.unmount() }); root = createRoot(host); mount({ onPlace })
    expect(onPlace).toHaveBeenCalledExactlyOnceWith({ mode: 'gallery', asset: 'a1' }, 'replace')
  })

  it('scope pill: shows the chat and workspace from the bridge; "This session" is unavailable without one', () => {
    mount()
    expect(host.querySelector('[data-studio-scope]')?.textContent).toBe('No session yet')
    act(() => { openedIn('s1') })
    const pill = host.querySelector('[data-studio-scope]')!
    expect(pill.textContent).toBe('Spring launch visuals')
    expect(pill.getAttribute('aria-label')).toContain('Spring launch visuals shop')
  })

  const scopeMenu = async (): Promise<HTMLElement> => { click(host.querySelector('[data-studio-scope]')); await settle(); return q('[data-studio-menu]')! }
  const pickRow = async (start: string): Promise<void> => { click([...q('[data-studio-menu]')!.querySelectorAll('[role^="menuitem"]')].find((b) => b.textContent?.startsWith(start))); await settle() }

  it('scope menu: lists recent chats by workspace, picks one, "No session", and follows the chat again', async () => {
    mount()
    act(() => { openedIn('s1') })
    const menu = await scopeMenu()
    expect(menu.textContent).toContain('File new generations in')
    expect([...menu.querySelectorAll('[role="group"]')].map((n) => n.textContent!.slice(0, 7))).toEqual(['shopSpr', 'ohmydsh'])
    expect(menu.querySelector('[aria-checked="true"]')?.textContent).toContain('Spring launch visuals')
    expect(menu.textContent).not.toContain('Back to Spring launch visuals')
    await pickRow('Studio redesign')
    expect(getState().scope).toMatchObject({ source: 'picked', sessionId: 's2', sessionTitle: 'Studio redesign', workspaceTitle: 'ohmydsh' })
    expect(q('[data-studio-menu]')).toBeNull()
    await scopeMenu(); await pickRow('This session')
    expect(getState().scope).toMatchObject({ source: 'bridge', sessionId: 's1' })
    await scopeMenu(); await pickRow('No session')
    expect(getState().scope).toEqual({ source: 'picked' })
    expect(host.querySelector('[data-studio-scope]')?.textContent).toBe('No session')
  })

  it('scope menu: shows per-chat, per-workspace and "No session" counts from /scopes', async () => {
    const scopes = { sessions: [{ id: 's1', title: 'x', count: 12, lastAt: 1 }], workspaces: [{ root: '/w/shop', title: 'shop', count: 52, lastAt: 1 }], noSession: 4 }
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(scopes)) })))
    mount()
    act(() => { openedIn('s1') })
    const menu = await scopeMenu()
    expect(menu.textContent).toContain('shop · 52')
    expect([...menu.querySelectorAll('[role="menuitemradio"] [title]')].map((n) => n.textContent)).toEqual(['12', '4'])
  })

  it('a followed chat that no longer exists says so', () => {
    mount()
    act(() => { openedIn('gone-session') })
    expect(host.querySelector('[data-studio-scope]')?.textContent).toBe('A session that isn’t here')
  })

  it('jobs indicator: idle label, then spinner + "N running", popover groups with progress and cancel', async () => {
    mount()
    expect(host.querySelector('[data-studio-jobs]')?.textContent).toBe('Jobs')
    act(() => { liveStore.set({ jobs: { a: job({ id: 'a', progress: 0.62 }), b: job({ id: 'b', state: 'queued', op: 'restyle', modelId: 'x:wan' }), c: job({ id: 'c', state: 'succeeded', assetIds: ['asset1'], updatedAt: 5 }) }, connected: true, loaded: true }) })
    const trigger = host.querySelector('[data-studio-jobs]')!
    expect(trigger.textContent).toBe('2 running')
    click(trigger); await settle()
    const pop = q('.sv-pop-jobs')!
    expect(pop.textContent).toContain('Running · 1')
    expect(pop.textContent).toContain('Generating · 62%')
    expect(pop.textContent).toContain('Queued')
    expect(pop.textContent).toContain('Finished')
    expect(pop.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('62')
    expect(pop.querySelectorAll('[aria-label^="Cancel"]')).toHaveLength(2)
    // The link to a finished result puts it on the stage of its mode.
    click(pop.querySelector('button[title="Show result"]')); await settle()
    expect(getState().mode).toBe('image')
    expect(getState().stage.image).toEqual({ jobIds: ['c'], assetIds: ['asset1'] })
    expect(q('.sv-pop-jobs')).toBeNull()
  })

  it('settings gear calls openSettings, and is left out without it', () => {
    const open = vi.fn()
    mount({ openSettings: open })
    click(host.querySelector('[data-studio-settings]'))
    expect(open).toHaveBeenCalledOnce()
    mount({ openSettings: undefined })
    expect(host.querySelector('[data-studio-settings]')).toBeNull()
  })
})
