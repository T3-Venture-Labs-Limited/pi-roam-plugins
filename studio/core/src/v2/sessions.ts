/**
 * The host's sessions, as far as Studio needs them: whether an id is one the asker may file under, and which place it is in. A client's
 * "this job belongs to session X" is checked against this, so a body can never attribute media to a session (or a place) of its choosing:
 * places always come from the host, never from a request.
 */
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'

export const SESSION_ID = /^[0-9A-Za-z][0-9A-Za-z._:-]{0,119}$/
const MAX_ROOT = 500

/** `cwd`: the root its media is filed under: the session's place (`pi:<id>`). */
export interface SessionInfo { id: string; cwd?: string }

export interface SessionDirectory {
  /** One session by id, or `undefined` when the asker may not file under it. Never throws. */
  get(id: string): Promise<SessionInfo | undefined>
}

/**
 * Normalise a working directory so equal places compare equal: absolute, symlinks resolved when the directory exists, no trailing
 * slash. `undefined` for anything that is not a usable absolute path (relative, empty, NUL, the filesystem root, too long).
 */
export function normalizeRoot(path: string | undefined): string | undefined {
  if (typeof path === 'string' && PLACE.test(path)) return path
  if (typeof path !== 'string' || path.length === 0 || path.length > MAX_ROOT || path.includes('\0') || !path.startsWith('/')) return undefined
  let out = resolve(path)
  try { out = realpathSync(out) } catch { /* the folder is gone: keep the lexical form */ }
  out = out.replace(/\/+$/, '')
  return out === '' || out.length > MAX_ROOT ? undefined : out
}

/** A place of the host (`pi:<id>`), a root like a folder is. */
const PLACE = /^pi:[0-9A-Za-z-]{1,100}$/
