// Pure helpers behind the scope pill: session → place resolution, and the recent-session list grouped by place. No React.
import type { Scope } from './studio-store.ts'

/** A session as the host lists it; `cwd` is its place's root (`names.ts`). */
export interface SessionRow { id: string; title?: string; displayTitle?: string; cwd?: string; origin?: string; running?: boolean; blank?: boolean; updatedAt?: number }
export interface SessionsLike { ids?: readonly string[]; byId?: Readonly<Record<string, SessionRow | undefined>> }
/** A place as the host names it. */
export interface WorkspaceRow { workspaceId?: string; path: string; title: string; sessionIds?: readonly string[] }
export interface WorkspacesLike { items?: readonly WorkspaceRow[] }
/** What the host gives the page: the sessions its reader sees (`settled`: the ids it has looked up, there or not) and their places. */
export interface HostData { sessions: SessionsLike & { settled: readonly string[] }; workspaces: WorkspacesLike }

/** Same normalisation the host uses for `workspace_root`: no trailing slash (the root itself stays `/`). */
export function normalisePath(path: string): string {
  const trimmed = path.replace(/[\\/]+$/u, '')
  return trimmed === '' ? path.slice(0, 1) : trimmed
}
export const basename = (path: string): string => { const n = normalisePath(path); return n.slice(Math.max(n.lastIndexOf('/'), n.lastIndexOf('\\')) + 1) || n }

export const sessionTitle = (row: SessionRow | undefined, id: string): string => {
  const title = row?.displayTitle ?? row?.title
  return title !== undefined && title !== '' ? title : `Session ${id.slice(0, 8)}`
}

/** Workspace of a session: the Workspace that lists it, else the one whose path is the session's cwd, else the cwd itself. */
export function workspaceOf(sessionId: string, row: SessionRow | undefined, workspaces: readonly WorkspaceRow[]): { root?: string; title?: string } {
  const cwd = row?.cwd === undefined ? undefined : normalisePath(row.cwd)
  const byMembership = workspaces.find((w) => w.sessionIds?.includes(sessionId) === true)
  const byPath = cwd === undefined ? undefined : workspaces.find((w) => normalisePath(w.path) === cwd)
  const hit = byPath ?? byMembership
  const root = cwd ?? (hit === undefined ? undefined : normalisePath(hit.path))
  if (root === undefined) return {}
  return { root, title: hit?.title ?? basename(root) }
}

/** Titles and workspace for a session id, as stored on the scope. */
export function deriveScope(sessionId: string, sessions: SessionsLike | undefined, workspaces: WorkspacesLike | undefined): Omit<Scope, 'source' | 'sessionId'> {
  const row = sessions?.byId?.[sessionId]
  const ws = workspaceOf(sessionId, row, workspaces?.items ?? [])
  return {
    ...(row === undefined ? {} : { sessionTitle: sessionTitle(row, sessionId) }),
    ...(ws.root === undefined ? {} : { workspaceRoot: ws.root }),
    ...(ws.title === undefined ? {} : { workspaceTitle: ws.title }),
  }
}

/* ---------------------------------- recent sessions for the scope pill ---------------------------------- */

export interface ScopeSessionItem { id: string; title: string; updatedAt: number; running: boolean; /** Assets filed under it (GET /scopes). */ count?: number }
export interface ScopeGroup { root: string; title: string; sessions: ScopeSessionItem[]; /** Assets in the workspace (GET /scopes). */ count?: number }
/** The parts of GET /scopes the pill uses. */
export interface ScopeCounts { sessions: Readonly<Record<string, number>>; workspaces: Readonly<Record<string, number>>; noSession: number }

/** Index a GET /scopes answer by id / workspace root (roots normalised like the host does). */
export function scopeCounts(scopes: { sessions: readonly { id: string; count: number }[]; workspaces: readonly { root: string; count: number }[]; noSession: number } | undefined): ScopeCounts | undefined {
  if (scopes === undefined) return undefined
  return {
    sessions: Object.fromEntries(scopes.sessions.map((x) => [x.id, x.count])),
    workspaces: Object.fromEntries(scopes.workspaces.map((x) => [normalisePath(x.root), x.count])),
    noSession: scopes.noSession,
  }
}

/**
 * Recent real chats (no blank drafts, no subagent rows), newest first, capped, grouped by workspace. Groups are ordered by their
 * newest session, so the workspace the user just worked in comes first; the current session is always included.
 */
export function recentSessionGroups(sessions: SessionsLike | undefined, workspaces: WorkspacesLike | undefined, options: { limit?: number; currentId?: string | undefined; counts?: ScopeCounts | undefined } = {}): ScopeGroup[] {
  const limit = options.limit ?? 8
  const byId = sessions?.byId ?? {}
  const ids = sessions?.ids ?? Object.keys(byId)
  const rows: SessionRow[] = []
  for (const id of ids) { const row = byId[id]; if (row !== undefined && row.blank !== true && row.origin !== 'subagent') rows.push({ ...row, id }) }
  rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  let picked = rows.slice(0, limit)
  // The chat we are filing under is always listed, even a blank "New Session" the user has not typed in yet.
  const currentRow = options.currentId === undefined ? undefined : byId[options.currentId]
  const current = options.currentId === undefined || currentRow === undefined ? undefined : (rows.find((r) => r.id === options.currentId) ?? { ...currentRow, id: options.currentId })
  if (current !== undefined && !picked.some((r) => r.id === current.id)) picked = [...picked.slice(0, Math.max(0, limit - 1)), current]
  const groups = new Map<string, ScopeGroup>()
  const wsList = workspaces?.items ?? []
  for (const row of picked) {
    const ws = workspaceOf(row.id, row, wsList)
    const root = ws.root ?? ''
    let group = groups.get(root)
    if (group === undefined) { group = { root, title: ws.title ?? 'No workspace', sessions: [] }; groups.set(root, group) }
    const count = options.counts?.sessions[row.id]
    group.sessions.push({ id: row.id, title: sessionTitle(row, row.id), updatedAt: row.updatedAt ?? 0, running: row.running === true, ...(count === undefined ? {} : { count }) })
  }
  if (options.counts !== undefined) for (const group of groups.values()) { const count = options.counts.workspaces[group.root]; if (count !== undefined) group.count = count }
  return [...groups.values()]
}

/** "2m", "1h", "3d" like a sidebar's. */
export function compactAgo(ms: number, now = Date.now()): string {
  if (ms <= 0) return ''
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return 'now'
  if (s < 3600) return `${String(Math.round(s / 60))}m`
  if (s < 86_400) return `${String(Math.round(s / 3600))}h`
  if (s < 86_400 * 30) return `${String(Math.round(s / 86_400))}d`
  return `${String(Math.round(s / (86_400 * 30)))}mo`
}
