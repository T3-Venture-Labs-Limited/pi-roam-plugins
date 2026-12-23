import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { StudioDb } from '../../src/v2/assets/db.ts'

let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'studio-reopened-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

// Taking a row out of the search index writes a mark whose own number is past what a JavaScript number holds, and `run` answers the last
// number written: it threw although the change was made, in any library opened again since the picture came in.
it('marks, tags, deletes and restores what came in before the last start', () => {
  const ids = Array.from({ length: 24 }, (_, i) => `asset-${String(i).padStart(4, '0')}`)
  for (const id of ids) {
    const db = new StudioDb(join(dir, 'studio.db'))
    db.insertAsset({ id, sha256: id, kind: 'image', ext: 'png', mime: 'image/png', bytes: 1, createdAt: 1, source: 'import', favorite: false, tags: ['new'], prompt: `boat ${id}` })
    db.close()
  }
  for (const change of [
    (db: StudioDb, id: string) => { db.updateAsset(id, { favorite: true }) },
    (db: StudioDb, id: string) => { db.addTag(id, 'sea') },
    (db: StudioDb, id: string) => { db.removeTag(id, 'new') },
    (db: StudioDb, id: string) => { db.setDeleted(id, 1) },
    (db: StudioDb, id: string) => { db.setDeleted(id, null) },
  ]) {
    const db = new StudioDb(join(dir, 'studio.db'))
    for (const id of ids) change(db, id)
    db.close()
  }
  const db = new StudioDb(join(dir, 'studio.db'))
  expect(db.queryAssets({ query: 'boat', tag: 'sea', favorite: true }).total).toBe(24)
  expect(db.queryAssets({ tag: 'new' }).total).toBe(0)
  db.close()
})
