/** GET /scopes: the sessions and workspaces that own gallery assets, for the All / This project / This session filter. Ids and counts only: what they are called is the host's to say, to who may know. Read-only. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { StudioCore } from '../core.ts'
import { fail, json, url } from './http.ts'
import { parseTagList } from './assets.ts'
import { replyError } from './jobs.ts'

export interface ScopesResult {
  sessions: { id: string; workspaceRoot?: string; count: number; lastAt: number }[]
  workspaces: { root: string; count: number; lastAt: number }[]
  noSession: number
}

export async function serveScopesApi(core: StudioCore, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method-not-allowed')
  try {
    const limit = Math.min(Math.max(Number(url(req).searchParams.get('limit') ?? 200) || 200, 1), 1000)
    return json(res, 200, core.db.scopes(limit, parseTagList(url(req).searchParams.get('excludeTags'))) satisfies ScopesResult)
  } catch (error) { return replyError(res, error) }
}
