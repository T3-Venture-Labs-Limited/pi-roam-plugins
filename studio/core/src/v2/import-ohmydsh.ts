/**
 * Import of ohmydsh's Studio library (`~/.dsh/studio`) into this one. The two libraries share their format, their ids are unique and their
 * files are named by content, so the import is a merge: rows this library lacks are added, files are copied, nothing here is overwritten,
 * and running it again brings only what is new. The source is only read: its database is copied with SQLite's own backup (safe while
 * ohmydsh runs), and that copy is what gets upgraded and read.
 */
import { constants } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'
import type { ImportCounts, ImportReport } from '../protocol.ts'
import { ACTIVE_JOB_STATES } from './contracts.ts'
import { DB_FILE, type StudioCore } from './core.ts'
import { BlobStore } from './assets/blobs.ts'
import { StudioDb } from './assets/db.ts'
import { HttpError } from './routes/http.ts'

/** Settings that go with the assets (or with the person's setup) and are copied where this library has none. */
const SETTINGS = ["key LIKE 'note:%'", "key LIKE 'public-url:%'", "key LIKE 'agent-seen:%'", "key IN ('replicate.pinned','hyperframes.cli','hyperframes.npx')"].join(' OR ')

export function countsOf(db: StudioDb): ImportCounts {
  const s = db.storageStats()
  const n = (sql: string): number => (db.db.prepare(sql).get() as { n: number }).n
  return { assets: s.count, images: s.images, videos: s.videos, audio: s.audio, bytes: s.bytes, collections: n('SELECT COUNT(*) n FROM collections'), jobs: n('SELECT COUNT(*) n FROM jobs'), deleted: n('SELECT COUNT(*) n FROM assets WHERE deleted_at IS NOT NULL') }
}

/** Runs `use` over a private, upgraded copy of the library database in folder `from`. */
async function withCopy<T>(core: StudioCore, from: string, use: (copy: StudioDb, path: string) => Promise<T>): Promise<T> {
  const path = join(from, DB_FILE)
  try { await stat(path) } catch { throw new HttpError(404, 'nothing-to-import', `There is no Studio library in ${from}`) }
  const folder = await mkdtemp(join(core.root, 'import-'))
  try {
    const target = join(folder, DB_FILE)
    const source = new DatabaseSync(path, { readOnly: true })
    try { await backup(source, target) } finally { source.close() }
    const copy = new StudioDb(target)
    try { return await use(copy, target) } finally { copy.close() }
  } finally { await rm(folder, { recursive: true, force: true }) }
}

export async function previewImport(core: StudioCore, from: string): Promise<{ source: ImportCounts; here: ImportCounts }> {
  return withCopy(core, from, async copy => ({ source: countsOf(copy), here: countsOf(core.db) }))
}

export async function importLibrary(core: StudioCore, from: string): Promise<ImportReport> {
  return withCopy(core, from, async (copy, copyPath) => {
    const before = countsOf(core.db)
    // Files first: a row is only written once its file is here.
    const blobs = new BlobStore(from)
    const rows = copy.db.prepare('SELECT id, sha256, ext, poster_sha FROM assets').all() as { id: string; sha256: string; ext: string; poster_sha: string | null }[]
    const missing = new Set<string>()
    for (const row of rows) {
      const target = core.blobs.pathFor(row.sha256, row.ext)
      if (!(await copied(blobs.pathFor(row.sha256, row.ext), target))) missing.add(row.id)
      if (row.poster_sha !== null) await copied(blobs.derivedPath('poster', row.poster_sha), core.blobs.derivedPath('poster', row.poster_sha))
    }
    await folderCopied(join(from, 'derived', 'thumb'), join(core.root, 'derived', 'thumb'))
    await folderCopied(join(from, 'hyperframes'), join(core.root, 'hyperframes'))

    const db = core.db.db
    const known = new Set((db.prepare('SELECT id FROM assets').all() as { id: string }[]).map(r => r.id))
    const fresh = rows.filter(r => !known.has(r.id) && !missing.has(r.id)).map(r => r.id)
    // The columns both sides have: a library written by a newer ohmydsh may have more.
    const names = (of: DatabaseSync, table: string): string[] => (of.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name)
    const columns = (table: string): string => { const ours = names(db, table); return names(copy.db, table).filter(c => ours.includes(c)).join(',') }
    const bring = (table: string, where = ''): void => { const c = columns(table); db.exec(`INSERT OR IGNORE INTO main.${table}(${c}) SELECT ${c} FROM src.${table} ${where}`) }
    // Read as big integers: the last row written may be one of the search index's (`StudioDb.write`).
    const attach = db.prepare('ATTACH DATABASE ? AS src'); attach.setReadBigInts(true); attach.run(copyPath)
    try {
      core.db.transaction(() => {
        db.exec('CREATE TEMP TABLE IF NOT EXISTS fresh(id TEXT PRIMARY KEY); DELETE FROM temp.fresh;')
        const add = db.prepare('INSERT INTO temp.fresh(id) VALUES(?)'); add.setReadBigInts(true)
        for (const id of fresh) add.run(id)
        bring('assets', 'WHERE id IN (SELECT id FROM temp.fresh)')
        bring('asset_edges', 'WHERE child_id IN (SELECT id FROM main.assets) AND parent_id IN (SELECT id FROM main.assets)')
        bring('tags', 'WHERE asset_id IN (SELECT id FROM temp.fresh)')
        bring('collections')
        bring('collection_items', 'WHERE asset_id IN (SELECT id FROM temp.fresh)')
        bring('prompts')
        // A job still running over there is ohmydsh's: taken along as ended, so it is never polled or charged from two apps.
        const active = ACTIVE_JOB_STATES.map(s => `'${s}'`).join(',')
        db.exec(`UPDATE src.jobs SET message='Was still running in ohmydsh when it was imported', state='canceled', finished_at=updated_at WHERE state IN (${active})`)
        // One that waited for a person waits in ohmydsh: here it has failed, for the reason it has.
        db.exec("UPDATE src.jobs SET state='failed', finished_at=COALESCE(finished_at, updated_at) WHERE state='needs_attention'")
        bring('jobs')
        bring('settings_kv', `WHERE ${SETTINGS}`)
        db.exec('DELETE FROM temp.fresh')
      })
    } finally { db.exec('DETACH DATABASE src') }
    for (const id of fresh) core.db.reindex(id)
    const after = countsOf(core.db)
    return { source: countsOf(copy), before, after, added: after.assets - before.assets, missingFiles: missing.size }
  })
}

/** Copies a file unless it is there already; false when the source is missing. */
async function copied(from: string, to: string): Promise<boolean> {
  let size: number
  try { size = (await stat(from)).size } catch { return false }
  try { if ((await stat(to)).size === size) return true } catch { /* not here yet */ }
  await mkdir(dirname(to), { recursive: true })
  await copyFile(from, to, constants.COPYFILE_FICLONE)
  return true
}

/** Copies what `to` lacks of folder `from`, never over a file that is there. */
async function folderCopied(from: string, to: string): Promise<void> {
  try { await readdir(from) } catch { return }
  await mkdir(dirname(to), { recursive: true })
  await cp(from, to, { recursive: true, force: false, errorOnExist: false, verbatimSymlinks: true })
}
