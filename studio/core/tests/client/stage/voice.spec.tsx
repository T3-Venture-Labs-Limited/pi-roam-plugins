// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://localhost/"}
import { createElement as h, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { languageName } from '../../../src/client/prompt/ChipRow.tsx'
import { Tile } from '../../../src/client/gallery/Tile.tsx'
import { getState, resetStudioStore, updateDraft } from '../../../src/client/page/studio-store.ts'
import { StudioToolCard } from '../../../src/client/workbench/tool-card.tsx'
import { VoiceView } from '../../../src/client/stage/voice/index.tsx'
import { assetCache } from '../../../src/client/workbench/gallery-data.ts'
import { liveStore, modelsStore, takeFrame } from '../../../src/client/workbench/live.ts'
import type { AssetRecord, JobView, ModelDescriptor } from '../../../src/client/workbench/types.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const recording = (id: string, over: Partial<AssetRecord> = {}): AssetRecord => ({ id, sha256: id, kind: 'audio', ext: 'mp3', mime: 'audio/mpeg', bytes: 100, durationMs: 65_000, createdAt: Date.now(), source: 'generated', op: 'speak', modelId: 'grok-sub:tts', prompt: `Text of ${id}`, params: { voice: 'castor' }, favorite: false, tags: [], ...over })
const speech: ModelDescriptor = { id: 'grok-sub:tts', provider: 'grok-sub', remoteId: 'tts', label: 'Grok Voice', capabilities: ['tts'], inputs: {}, async: 'sync', curated: true, params: [
  { key: 'voice', label: 'Voice', type: 'enum', values: ['eve', 'castor'], default: 'eve' }, { key: 'language', label: 'Language', type: 'enum', values: ['auto', 'nl'], default: 'auto' },
  { key: 'speed', label: 'Speed', type: 'number', min: 0.7, max: 1.5, step: 0.05, default: 1 }, { key: 'format', label: 'File', type: 'enum', values: ['mp3', 'wav'], default: 'mp3' }] }

describe('the Voice page', () => {
  let host: HTMLDivElement; let root: Root
  let sent: { path: string; body: any }[]; let items: AssetRecord[]
  let playing: Set<HTMLMediaElement>
  const q = (sel: string): HTMLElement => host.querySelector<HTMLElement>(sel)!
  const settle = async (ms = 0): Promise<void> => { await act(async () => { await new Promise((r) => setTimeout(r, ms)) }) }
  const show = async (configured = true): Promise<void> => {
    modelsStore.set({ status: 'ready', models: [speech], configured: { 'grok-sub': configured } })
    await act(async () => { root.render(h(VoiceView, { mode: 'voice', scope: getState().scope })) }); await settle()
  }
  const plays = (): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('[data-recording-play]')]
  beforeEach(() => {
    resetStudioStore(); liveStore.set({ jobs: {}, connected: true, loaded: true }); assetCache.set({}); sent = []; items = []; playing = new Set()
    vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost'); const path = url.pathname.replace('/plugins/dsh-studio/v2', '')
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body)); sent.push({ path, body })
      const out = path === '/assets' ? { items, total: items.length } : path === '/estimate' ? { ok: true, issues: [], configured: true } : path === '/jobs' && init?.method === 'POST' ? { job: { id: 'job-9', state: 'queued', op: 'speak', modelId: speech.id, provider: 'grok-sub', createdAt: Date.now(), updatedAt: Date.now(), assetIds: [], origin: 'ui', attempt: 0, prompt: body.prompt } } : { jobs: [] }
      return { ok: true, status: 200, text: async () => JSON.stringify(out) }
    }))
    vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) { return !playing.has(this) })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) { playing.add(this) })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) { if (playing.delete(this)) this.dispatchEvent(new Event('pause')) })
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  })
  afterEach(() => { act(() => { root.unmount() }); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('sends the text as it is with the voice chosen, and shows the recording once it is there', async () => {
    await show()
    expect(q('[data-empty="voice"] h1').textContent).toBe('Voice')
    expect(host.querySelector('.svp-plus')).toBeNull()
    act(() => { updateDraft('voice', { prompt: 'Good evening,\nParis.', params: { voice: 'castor' } }) }); await settle(400)
    expect(q('[data-cost]').textContent).toBe('Included')
    await act(async () => { q('[data-send]').click() }); await settle()
    expect(sent.find((c) => c.path === '/jobs' && c.body !== undefined)!.body).toMatchObject({ op: 'speak', modelId: 'grok-sub:tts', prompt: 'Good evening,\nParis.', inputs: {}, params: { voice: 'castor', language: 'auto', speed: 1, format: 'mp3' } })
    expect(q('[data-speech-job="queued"]').textContent).toContain('Good evening, Paris.')
    await act(async () => { takeFrame({ event: 'job', data: { ...liveStore.get().jobs['job-9'], state: 'succeeded', assetIds: ['rec-1'], updatedAt: Date.now() + 1 } as JobView }); takeFrame({ event: 'asset', data: recording('rec-1') }) })
    expect(host.querySelector('[data-speech-job]')).toBeNull()
    expect(q('[data-recording="rec-1"]').textContent).toContain('Castor'); expect(q('.svs-rec-time').textContent).toBe('0:00 / 1:05')
  })

  it('plays one recording at a time and stops it when the page goes', async () => {
    items = [recording('rec-1'), recording('rec-2')]; await show()
    await act(async () => { plays()[0]!.click() })
    expect(plays().map((b) => b.getAttribute('aria-label')!.split(':')[0])).toEqual(['Pause', 'Play'])
    await act(async () => { plays()[1]!.click() })
    expect(plays().map((b) => b.getAttribute('aria-label')!.split(':')[0])).toEqual(['Play', 'Pause']); expect(playing.size).toBe(1)
    act(() => { root.render(null) }); expect(playing.size).toBe(0)
  })

  it('says why speech failed, and what to connect when nothing can speak', async () => {
    liveStore.set((s) => ({ ...s, jobs: { j: { id: 'j', state: 'needs_attention', op: 'speak', modelId: speech.id, provider: 'grok-sub', createdAt: 1, updatedAt: 1, assetIds: [], origin: 'ui', attempt: 1, prompt: 'Hello', error: { kind: 'quota', message: "Your Grok plan's allowance is used up." } } as JobView } }))
    await show(false)
    expect(q('[role="alert"][data-speech-job]').textContent).toContain("allowance is used up")
    expect(host.textContent).toContain('Sign in to Grok in Studio settings.')
  })

  it('shows a recording in the Gallery with its words and a play button, never as a source of a picture', async () => {
    const none = (): void => undefined
    await act(async () => { root.render(h(Tile, { asset: recording('rec-1'), x: 0, w: 200, h: 130, selected: false, selecting: false, active: true, onClick: none, onCheck: none, onFocusTile: none, onFav: none, onQuick: none, onKeyDown: none })) })
    expect(q('.svgal-rec').textContent).toContain('Text of rec-1'); expect(host.querySelector('img')).toBeNull()
    expect(host.querySelectorAll('.svgal-qa-l button')).toHaveLength(0)
    await act(async () => { plays()[0]!.click() }); expect(playing.size).toBe(1)
  })

  it('shows a recording an agent made with its player in the chat', async () => {
    assetCache.set({ 'rec-1': recording('rec-1') })
    await act(async () => { root.render(h(StudioToolCard, { assetIds: ['rec-1'], onOpen: () => undefined })) }); await settle()
    expect(q('[data-recording="rec-1"]').textContent).toContain('Text of rec-1'); expect(host.querySelector('img')).toBeNull()
    expect(host.textContent).not.toContain('HyperFrames')
  })

  it('shows what an agent made: one large with its actions, several as a group that opens each in Studio', async () => {
    const picture = (id: string, width: number): AssetRecord => ({ ...recording(id), kind: 'image', ext: 'png', mime: 'image/png', width, height: 100 })
    assetCache.set({ p1: picture('p1', 150), p2: picture('p2', 50) }); const opened: unknown[] = []
    const card = async (assetIds: string[]): Promise<void> => { await act(async () => { root.render(h(StudioToolCard, { assetIds, onOpen: (intent) => { opened.push(intent) } })) }); await settle() }
    await card(['p1'])
    expect(q('.st-shot').style.getPropertyValue('--ar')).toBe('1.5')
    expect([...host.querySelectorAll('.st-tool__acts button')].map((b) => b.textContent)).toEqual(['Edit', 'Upscale', 'Animate', 'Download', 'Open in Studio'])
    await card(['p1', 'p2'])
    expect(host.querySelectorAll('.st-shots .st-shot')).toHaveLength(2)
    expect([...host.querySelectorAll('.st-tool__acts button')].map((b) => b.textContent)).toEqual(['Open in Studio'])
    await act(async () => { host.querySelectorAll<HTMLElement>('.st-shot')[1]!.click() })
    expect(opened).toEqual([{ tab: 'gallery', assetId: 'p2' }])
  })

  it('names languages for people', () => { expect(['auto', 'nl', 'pt-BR'].map(languageName)).toEqual(['Any language', 'Dutch', 'Brazilian Portuguese']) })
})
