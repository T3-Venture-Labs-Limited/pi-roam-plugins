import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadModels, modelsStore, setConnected, takeFrame } from '../../src/client/workbench/live.ts'

let keys: string[]
let hold: Promise<void> | undefined
beforeEach(() => {
  keys = []; hold = undefined; modelsStore.set({ status: 'idle', models: [], configured: {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const now = keys.includes('replicate')
    await hold
    return new Response(JSON.stringify(url.includes('/providers') ? { providers: [{ id: 'replicate', configured: now }] } : { models: [] }))
  }))
})
afterEach(() => { setConnected(false); vi.unstubAllGlobals() })
const usable = (): boolean | undefined => modelsStore.get().configured['replicate']

// A key is added in the settings or in Secrets, where the page isn't and hears nothing.
it('knows a key that was added while the page was away', async () => {
  setConnected(true); await loadModels(); expect(usable()).toBe(false)
  setConnected(false); keys.push('replicate'); setConnected(true)
  await vi.waitFor(() => { expect(usable()).toBe(true) })
})

it('reads once more when a key comes while it is reading', async () => {
  setConnected(true)
  const { promise, resolve } = Promise.withResolvers<void>(); hold = promise
  const reading = loadModels()
  keys.push('replicate'); takeFrame({ event: 'models', data: null }); hold = undefined; resolve()
  await reading
  expect(usable()).toBe(true)
})
