import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { collectAgentImage } from '../../src/v2/agent-capture.ts'
import { isCollectable } from '../../src/v2/collectable.ts'
import { createCore, type StudioCore } from '../../src/v2/core.ts'

const TOOL = 'pi__model_tools__tools__generate_images'
const png = async (r: number): Promise<Uint8Array> => new Uint8Array(await sharp({ create: { width: 8, height: 6, channels: 3, background: { r, g: 20, b: 20 } } }).png().toBuffer())
let dir: string; let core: StudioCore
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'studio-agent-')); core = createCore({ root: dir }) })
afterEach(async () => { await core.close(); await rm(dir, { recursive: true, force: true }) })

describe('agent media capture', () => {
  it('stores an image with where it came from, once', async () => {
    const bytes = await png(200)
    expect(await collectAgentImage(core, bytes, { name: TOOL, prompt: 'a red fox', provider: 'openrouter', model: 'm', sessionId: 's1' })).toBe('imported')
    expect(await collectAgentImage(core, bytes, { name: TOOL, prompt: 'again' })).toBe('already')
    const list = core.db.queryAssets({ source: 'agent' })
    expect(list.total).toBe(1)
    expect(list.items[0]).toMatchObject({ prompt: 'a red fox', provider: 'openrouter', sessionId: 's1', width: 8, origin: { tool: TOOL, model: 'm' } })
    expect(core.db.queryAssets({ fromChats: true }).total).toBe(1)
  })
  it('does not bring back what a person deleted, and takes no non-image', async () => {
    const bytes = await png(10)
    await collectAgentImage(core, bytes, { name: TOOL })
    await core.assets.softDelete(core.db.queryAssets({}).items[0]!.id)
    expect(await collectAgentImage(core, bytes, { name: TOOL })).toBe('already')
    expect(await collectAgentImage(core, new TextEncoder().encode('<html>'), { name: TOOL })).toBe('skipped')
  })
  it('collects from makers, never from viewers or its own tools', () => {
    for (const name of [TOOL, 'mcp__art__draw', 'image_generate']) expect(isCollectable(name), name).toBe(true)
    for (const name of ['read', 'codemode', 'bash', 'mcp__figma__get_screenshot', 'browser_take', 'superdao__studio__studio__make', 'studio_make']) expect(isCollectable(name), name).toBe(false)
  })
})
