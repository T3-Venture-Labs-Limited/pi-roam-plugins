// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://localhost/"}
import { keepInMemory } from './helpers.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  bridgeStore, closeDetail, defaultState, draftFromAsset, draftFromRequest, followChat, getState, loadState, modeForOp, openDetail, placeNow, showPlace, opForSend, pickScope,
  removeInput, resetStudioStore, sendTo, sessionScopeAvailable, openedIn, setGallery, setMode, setStage, updateDraft, workspaceScopeAvailable,
  GALLERY_SIZE,
} from '../../../src/client/page/studio-store.ts'

beforeEach(() => { resetStudioStore() })

describe('studio store: state + actions', () => {
  it('starts on Image with empty drafts for every make mode', () => {
    const s = getState()
    expect(s.mode).toBe('image')
    expect(Object.keys(s.drafts).sort()).toEqual(['edit', 'enhance', 'image', 'restyle', 'video', 'voice'])
    expect(s.drafts.image).toEqual({ prompt: '', params: {}, inputs: [] })
    expect(s.scope).toEqual({ source: 'none' })
    expect(s.gallery).toEqual({ scope: 'all', sort: 'newest', size: GALLERY_SIZE.default })
    expect(s.detail).toBeUndefined()
  })

  it('setMode ignores unknown modes and does not churn on the same mode', () => {
    const before = getState()
    setMode('image')
    expect(getState()).toBe(before)
    setMode('nope' as never)
    expect(getState().mode).toBe('image')
    setMode('gallery')
    expect(getState().mode).toBe('gallery')
  })

  it('updateDraft patches one mode only', () => {
    updateDraft('video', { prompt: 'a fox', modelId: 'x:y', params: { duration: 6 } })
    expect(getState().drafts.video).toMatchObject({ prompt: 'a fox', modelId: 'x:y', params: { duration: 6 }, inputs: [] })
    expect(getState().drafts.image.prompt).toBe('')
  })

  it('sendTo switches mode, replaces single-slot roles, accumulates references and sets the op', () => {
    sendTo('video', ['a1'], 'startFrame')
    expect(getState().mode).toBe('video')
    expect(getState().drafts.video.inputs).toEqual([{ role: 'startFrame', assetId: 'a1' }])
    // What was written comes back in another key order (the draft's op came before its model): no news, so the inputs stay.
    updateDraft('video', { modelId: 'm' })
    expect(getState().drafts.video.inputs).toHaveLength(1)
    expect(getState().drafts.video.op).toBe('animate')
    sendTo('video', ['a2'], 'startFrame')
    expect(getState().drafts.video.inputs).toEqual([{ role: 'startFrame', assetId: 'a2' }])
    sendTo('image', ['r1', 'r2'], 'reference')
    sendTo('image', ['r2', 'r3'], 'reference')
    expect(getState().drafts.image.inputs.map((i) => i.assetId)).toEqual(['r1', 'r2', 'r3'])
    sendTo('enhance', ['e1'], 'source')
    expect(getState().drafts.enhance.op).toBe('upscale')
    sendTo('restyle', ['v1'], 'video')
    expect(getState().drafts.restyle.op).toBe('restyle')
    sendTo('edit', [], 'source')
    expect(getState().drafts.edit.inputs).toEqual([])
  })

  it('sendTo from the gallery detail closes the detail view', () => {
    openDetail('z9')
    expect(getState()).toMatchObject({ mode: 'gallery', detail: { assetId: 'z9' } })
    sendTo('edit', ['z9'], 'source')
    expect(getState().detail).toBeUndefined()
    expect('detail' in getState()).toBe(false)
  })

  it('removeInput drops one input or a whole role', () => {
    sendTo('image', ['r1', 'r2'], 'reference')
    removeInput('image', 'reference', 'r1')
    expect(getState().drafts.image.inputs).toEqual([{ role: 'reference', assetId: 'r2' }])
    removeInput('image', 'reference')
    expect(getState().drafts.image.inputs).toEqual([])
  })

  it('opForSend picks sensible ops', () => {
    expect(opForSend('edit', 'source', 'inpaint')).toBe('inpaint')
    expect(opForSend('edit', 'source', undefined)).toBe('edit')
    expect(opForSend('video', 'video', undefined)).toBe('extend')
    expect(opForSend('video', 'video', 'restyle')).toBe('restyle')
    expect(opForSend('image', 'reference', undefined)).toBeUndefined()
  })

  it('setGallery merges, clamps the size and removes cleared optional filters', () => {
    setGallery({ kind: 'video', favorite: true, q: 'cat', size: 9999 })
    expect(getState().gallery).toEqual({ scope: 'all', sort: 'newest', size: GALLERY_SIZE.max, kind: 'video', favorite: true, q: 'cat' })
    setGallery({ kind: undefined, favorite: false, q: '', scope: 'session', size: 1 })
    expect(getState().gallery).toEqual({ scope: 'session', sort: 'newest', size: GALLERY_SIZE.min })
  })

  it('setStage caps the batch', () => {
    setStage('image', { jobIds: ['j1'], assetIds: Array.from({ length: 30 }, (_, i) => `a${String(i)}`) })
    expect(getState().stage.image.jobIds).toEqual(['j1'])
    expect(getState().stage.image.assetIds).toHaveLength(12)
  })

  it('openDetail/closeDetail', () => {
    openDetail('d1')
    expect(getState().detail).toEqual({ assetId: 'd1' })
    closeDetail()
    expect(getState().detail).toBeUndefined()
  })
})

describe('studio store: scope', () => {
  it('beside a chat files under that chat, whatever was picked in another; a pick holds until it is opened again', () => {
    pickScope({ sessionId: 's2', sessionTitle: 'Chat two' })
    openedIn('s1', { sessionTitle: 'Chat one', workspaceRoot: '/w/a', workspaceTitle: 'a' })
    expect(getState().scope).toEqual({ source: 'bridge', sessionId: 's1', sessionTitle: 'Chat one', workspaceRoot: '/w/a', workspaceTitle: 'a' })
    pickScope(undefined); expect(getState().scope).toEqual({ source: 'picked' })
    followChat(); expect(getState().scope).toEqual({ source: 'bridge', sessionId: 's1' })
    pickScope({ sessionId: 's2' }); openedIn('s3')
    expect(getState().scope).toEqual({ source: 'bridge', sessionId: 's3' })
  })

  it('from the sidebar files under no session, also right after a chat', () => {
    openedIn('s1'); openedIn(undefined)
    expect(getState().scope).toEqual({ source: 'picked' }); expect(bridgeStore.get().sessionId).toBeUndefined()
    expect(sessionScopeAvailable(getState().scope)).toBe(false)
  })

  it('reports availability: nothing known → This session/workspace unavailable', () => {
    expect(sessionScopeAvailable(getState().scope)).toBe(false)
    expect(workspaceScopeAvailable(getState().scope)).toBe(false)
    openedIn('s1', { workspaceRoot: '/w' })
    expect(sessionScopeAvailable(getState().scope)).toBe(true)
    expect(workspaceScopeAvailable(getState().scope)).toBe(true)
  })

  it('followChat with no bridge falls back to none', () => {
    pickScope({ sessionId: 'x' })
    followChat()
    expect(getState().scope).toEqual({ source: 'none' })
  })
})

describe('studio store: what the host keeps', () => {
  let kept: ReturnType<typeof keepInMemory>
  beforeEach(() => { kept = keepInMemory() })
  afterEach(() => { kept.stop() })

  it('writes mode, drafts (without inputs), stage and gallery filters, not where media are filed', () => {
    setMode('video')
    updateDraft('video', { prompt: 'p', params: { n: 2 } })
    sendTo('video', ['a1'], 'startFrame')
    setStage('video', { jobIds: ['j'], assetIds: ['a'] })
    pickScope({ sessionId: 's9', sessionTitle: 'T' })
    setGallery({ kind: 'image', size: 240 })
    expect(kept.data.get('mode')).toBe('video')
    const drafts = kept.data.get('drafts') as Record<string, Record<string, unknown>>
    expect(drafts['video']).toMatchObject({ prompt: 'p', params: { n: 2 }, op: 'animate' })
    expect(drafts['video']).not.toHaveProperty('inputs')
    expect(getState().drafts.video.inputs).toEqual([{ role: 'startFrame', assetId: 'a1' }])
    // What was written comes back in another key order (the draft's op came before its model): no news, so the inputs stay.
    updateDraft('video', { modelId: 'm' })
    expect(getState().drafts.video.inputs).toHaveLength(1)
    expect(kept.data.get('stage')).toMatchObject({ video: { jobIds: ['j'], assetIds: ['a'] } })
    expect(kept.data.has('scope' as never)).toBe(false)
    expect(kept.data.get('gallery')).toMatchObject({ kind: 'image', size: 240 })
  })

  it('takes a part that is read late, and leaves the parts it is not about', () => {
    updateDraft('image', { prompt: 'typed' })
    kept.late('mode', 'enhance')
    expect(getState().mode).toBe('enhance')
    expect(getState().drafts.image.prompt).toBe('typed')
  })

  it('loadState restores a saved state and survives garbage', () => {
    const saved: Record<string, unknown> = {
      mode: 'edit', drafts: { edit: { prompt: 'hi', modelId: 'm', params: { a: 1, b: { bad: true } } }, image: 5 },
      gallery: { scope: 'workspace', sort: 'oldest', size: 99999, kind: 'weird' },
    }
    const s = loadState((part) => saved[part])
    expect(s.mode).toBe('edit')
    expect(s.drafts.edit).toEqual({ prompt: 'hi', modelId: 'm', params: { a: 1 }, inputs: [] })
    expect(s.drafts.image).toEqual({ prompt: '', params: {}, inputs: [] })
    expect(s.gallery).toEqual({ scope: 'workspace', sort: 'oldest', size: GALLERY_SIZE.max })
    expect(loadState(() => '[[[')).toEqual(defaultState())
  })
})

describe('the address', () => {
  it('names the mode and the asset open in the Gallery, and shows what it names', () => {
    showPlace({ mode: 'gallery', asset: 'a1' })
    expect(placeNow()).toEqual({ mode: 'gallery', asset: 'a1' })
    showPlace({ mode: 'gallery' })
    expect(getState().detail).toBeUndefined()
    openDetail('a2'); setMode('image')
    expect(placeNow()).toEqual({ mode: 'image' })
    showPlace({})
    expect(getState().mode).toBe('image')
  })
})

describe('reuse settings', () => {
  it('modeForOp routes ops to modes', () => {
    expect(modeForOp('upscale', 'image')).toBe('enhance')
    expect(modeForOp('inpaint', 'image')).toBe('edit')
    expect(modeForOp('animate', 'video')).toBe('video')
    expect(modeForOp('restyle', 'video')).toBe('restyle')
    expect(modeForOp('generate', 'video')).toBe('video')
    expect(modeForOp(undefined, undefined)).toBe('image')
  })

  it('draftFromAsset rebuilds prompt, model, params and inputs from the edges', () => {
    const { mode, draft } = draftFromAsset(
      { kind: 'video', op: 'animate', modelId: 'google:veo', prompt: 'a fox', negativePrompt: 'blur', params: { duration: 6, nested: { x: 1 } } },
      [{ childId: 'c', parentId: 'f', role: 'first_frame', ord: 0 }, { childId: 'c', parentId: 'r', role: 'reference', ord: 1 }, { childId: 'c', parentId: 'p', role: 'upscale-of', ord: 2 }],
    )
    expect(mode).toBe('video')
    expect(draft).toEqual({ prompt: 'a fox', modelId: 'google:veo', op: 'animate', params: { duration: 6, negative_prompt: 'blur' }, inputs: [{ role: 'startFrame', assetId: 'f' }, { role: 'reference', assetId: 'r' }] })
  })

  it('draftFromRequest maps a stored job request', () => {
    const { mode, draft } = draftFromRequest({ op: 'inpaint', modelId: 'm', prompt: 'p', inputs: { source: { assetId: 's' }, mask: { assetId: 'k' } } as never, params: { q: 'hd' } })
    expect(mode).toBe('edit')
    expect(draft.inputs).toEqual([{ role: 'source', assetId: 's' }, { role: 'mask', assetId: 'k' }])
    expect(draft).toMatchObject({ prompt: 'p', modelId: 'm', op: 'inpaint', params: { q: 'hd' } })
  })
})
