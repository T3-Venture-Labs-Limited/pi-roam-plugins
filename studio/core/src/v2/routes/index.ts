/** Single prefix route for the v2 API, served by the engine process on its socket; the Pi route proxies to it (server.ts). */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { StudioCore } from '../core.ts'
import { ROUTE_BASE, fail } from './http.ts'
import { serveAssetApi } from './assets.ts'
import { serveJobApi } from './jobs.ts'
import { serveModelApi } from './models.ts'
import { serveHyperframesApi } from './hyperframes.ts'
import { serveSettingsApi } from './settings.ts'
import { serveScopesApi } from './scopes.ts'
import type { SessionDirectory } from '../sessions.ts'
import type { HyperframesManager } from '../hyperframes/launcher.ts'

export { ROUTE_BASE }

export function createV2Handler(core: StudioCore, hf?: HyperframesManager, sessions?: (req: IncomingMessage) => SessionDirectory): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    const full = (req.url ?? '/').split('?')[0]!
    const path = full.startsWith(ROUTE_BASE) ? full.slice(ROUTE_BASE.length) || '/' : full
    if (path.startsWith('/assets') || path === '/masks' || path === '/tags' || path === '/collections' || path === '/spend' || path === '/stats') return serveAssetApi(core, req, res, path)
    if (path === '/scopes') return serveScopesApi(core, req, res)
    if (path === '/settings') return serveSettingsApi(core, req, res)
    if (path.startsWith('/hyperframes/')) return hf === undefined ? fail(res, 503, 'hyperframes-disabled') : serveHyperframesApi(hf, req, res, path)
    if (path.startsWith('/jobs') || path === '/estimate') return serveJobApi(core, req, res, path, sessions?.(req))
    if (path === '/models' || path === '/models/examples' || path === '/providers') return serveModelApi(core, req, res, path)
    return fail(res, 404, 'not-found')
  }
}
