import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCore, type StudioCore } from '../../src/v2/core.ts'
import { importLibrary, previewImport } from '../../src/v2/import-ohmydsh.ts'

const png = async (r: number): Promise<Uint8Array> => new Uint8Array(await sharp({ create: { width: 8, height: 6, channels: 3, background: { r, g: 90, b: 20 } } }).png().toBuffer())
let dir: string; let theirs: string; let core: StudioCore
let ids: string[]
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'studio-import-')); theirs = join(dir, 'theirs')
  const old = createCore({ root: theirs })
  const a = await old.assets.ingestBytes(await png(1), 'image/png', { source: 'generated', prompt: 'a lighthouse at dusk', tags: ['sea'], costUsd: 0.04 })
  const b = await old.assets.ingestBytes(await png(2), 'image/png', { source: 'derived', prompt: 'bluer', parents: [{ assetId: a.id, role: 'source' }], favorite: true })
  const gone = await old.assets.ingestBytes(await png(3), 'image/png', { source: 'import' }); await old.assets.softDelete(gone.id)
  old.db.createCollection('col1', 'Coast', 1); old.db.addToCollection('col1', a.id)
  old.db.setSetting('agent-seen:x', a.id); old.db.setSetting('private.other', 'stays')
  old.db.insertJob({ id: 'job_running', createdAt: 1, updatedAt: 2, state: 'running', op: 'generate', modelId: 'x:y', provider: 'openrouter', request: { op: 'generate', modelId: 'x:y', inputs: {}, params: {} }, attempt: 1, assetIds: [], origin: 'ui', remote: { id: 'r' } })
  old.db.insertJob({ id: 'job_waiting', createdAt: 1, updatedAt: 2, state: 'needs_attention', op: 'generate', modelId: 'x:y', provider: 'openrouter', request: { op: 'generate', modelId: 'x:y', inputs: {}, params: {} }, attempt: 1, assetIds: [], origin: 'ui' })
  await old.assets.thumbFor(a, 320)
  await mkdir(join(theirs, 'hyperframes', 'reel'), { recursive: true }); await writeFile(join(theirs, 'hyperframes', 'reel', 'index.html'), 'x')
  await old.close(); ids = [a.id, b.id]
  core = createCore({ root: join(dir, 'ours') })
})
afterEach(async () => { await core.close(); await rm(dir, { recursive: true, force: true }) })

describe('import from ohmydsh', () => {
  it('brings assets, files, lineage, search and collections, leaves the source untouched, and a second run adds nothing', async () => {
    const own = await core.assets.ingestBytes(await png(9), 'image/png', { source: 'generated', prompt: 'mine' })
    const db = join(theirs, 'studio.db'); const hash = async (): Promise<string> => createHash('sha256').update(await readFile(db)).digest('hex')
    const was = [await hash(), (await stat(db)).mtimeMs]
    expect(await previewImport(core, theirs)).toMatchObject({ source: { assets: 2, collections: 1, deleted: 1 }, here: { assets: 1 } })
    const report = await importLibrary(core, theirs)
    expect(report).toMatchObject({ added: 2, missingFiles: 0, before: { assets: 1 }, after: { assets: 3, collections: 1 }, source: { assets: 2 } })
    expect([await hash(), (await stat(db)).mtimeMs]).toEqual(was)
    expect(core.db.queryAssets({ query: 'lighthouse' }).items.map(i => i.id)).toEqual([ids[0]])
    expect(core.db.queryAssets({ tag: 'sea' }).total).toBe(1); expect(core.db.queryAssets({ favorite: true }).items[0]!.id).toBe(ids[1])
    expect(core.db.parents(ids[1]!)).toMatchObject([{ parentId: ids[0], role: 'source' }])
    expect(core.db.collectionsOf(ids[0]!)).toEqual(['col1'])
    expect((await core.assets.readInput({ assetId: ids[0]! })).bytes).toEqual(await png(1))
    expect((await stat(core.blobs.derivedPath('thumb', core.db.getAsset(ids[0]!)!.sha256, '320'))).size).toBeGreaterThan(0)
    expect(await readFile(join(core.root, 'hyperframes', 'reel', 'index.html'), 'utf8')).toBe('x')
    // Its running job is ohmydsh's: here it has ended, so it is never polled from two apps.
    expect(core.db.getJob('job_running')).toMatchObject({ state: 'canceled' })
    expect(core.db.getJob('job_waiting')).toMatchObject({ state: 'failed' })
    expect((await core.runner.resume()).resumed).toEqual([])
    expect(core.db.getSetting('agent-seen:x')).toBe(ids[0]); expect(core.db.getSetting('private.other')).toBeUndefined()
    expect(core.db.getAsset(own.id)!.prompt).toBe('mine')
    core.db.updateAsset(ids[0]!, { title: 'renamed here' })
    expect(await importLibrary(core, theirs)).toMatchObject({ added: 0, after: { assets: 3 } })
    expect(core.db.getAsset(ids[0]!)!.title).toBe('renamed here')
  })
  it('leaves out an asset whose file is gone, and says so; no library is a plain refusal', async () => {
    const other = createCore({ root: theirs }); const a = other.db.getAsset(ids[0]!)!; await rm(other.assets.pathOf(a)); await other.close()
    expect(await importLibrary(core, theirs)).toMatchObject({ missingFiles: 1, added: 1 })
    expect(core.db.getAsset(ids[0]!)).toBeUndefined()
    await expect(importLibrary(core, join(dir, 'nowhere'))).rejects.toMatchObject({ status: 404 })
  })
})
