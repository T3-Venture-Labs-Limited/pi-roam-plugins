/**
 * Gallery capture of media the agents make in any session with tools Studio does not own (Pi's own `generate_images`, MCP tools, ...).
 * The session's worker sees the tool's result (worker.ts, an `afterTool` hook) and hands the bytes over; here they are stored with
 * provenance (tool, session, prompt, provider/model the agent asked for). Content addressing makes it idempotent: a file whose bytes are
 * already stored is "already there", and a hash that was captured once is remembered so a gallery deletion is never undone.
 */
import { isCollectable } from './collectable.ts'
import { sha256Of, sniffMediaType } from './assets/blobs.ts'
import type { AssetOrigin, ProviderId } from './contracts.ts'
import type { StudioCore } from './core.ts'
import { normalizeRoot } from './sessions.ts'

export const MAX_AGENT_IMAGE_BYTES = 100 * 1024 * 1024
const PROVIDER_IDS: readonly string[] = ['openrouter', 'replicate', 'google', 'comfyui', 'openai', 'openai-compat', 'xai']
/** The only settings key prefix this module writes: `agent-seen:<sha256>` → asset id. */
export const SEEN_PREFIX = 'agent-seen:'

export type CaptureOutcome = 'imported' | 'already' | 'skipped'
export interface Provenance { name: string; prompt?: string; provider?: string; model?: string; sessionId?: string; cwd?: string }

/** Dedupe on content, then store one image an agent's tool made. */
export async function collectAgentImage(core: StudioCore, bytes: Uint8Array, p: Provenance): Promise<CaptureOutcome> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_AGENT_IMAGE_BYTES || !isCollectable(p.name)) return 'skipped'
  if (sniffMediaType(bytes)?.startsWith('image/') !== true) return 'skipped'
  const { db } = core
  const sha = sha256Of(bytes)
  if (db.getSetting(SEEN_PREFIX + sha) !== undefined || db.findBySha(sha) !== undefined) return 'already'
  const origin: AssetOrigin = { tool: p.name, ...(p.provider === undefined ? {} : { provider: p.provider }), ...(p.model === undefined ? {} : { model: p.model }) }
  const provider = p.provider !== undefined && PROVIDER_IDS.includes(p.provider) ? p.provider as ProviderId : undefined
  const tag = p.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40)
  // The session's folder is the workspace (its filter in the gallery); `workspacePath` is a file saved into it.
  const workspaceRoot = normalizeRoot(p.cwd)
  const asset = await core.assets.ingestBytes(bytes, undefined, {
    source: 'agent', origin, tags: ['agent', ...(tag === '' || tag === 'agent' ? [] : [tag])],
    ...(p.prompt === undefined ? {} : { prompt: p.prompt.slice(0, 8000) }), ...(provider === undefined ? {} : { provider }),
    ...(p.sessionId === undefined ? {} : { sessionId: p.sessionId.slice(0, 120) }), ...(workspaceRoot === undefined ? {} : { workspaceRoot }),
  })
  db.setSetting(SEEN_PREFIX + sha, asset.id)
  return 'imported'
}
