/**
 * The Studio engine: a Node process of its own, started by the Pi's server facet (engine-process.ts) and gone with it. It holds the
 * library (SQLite and files under STUDIO_ROOT), the job runner and the provider adapters, and serves two things on a Unix socket only its
 * parent reaches: the workbench's HTTP API (`/x/superdao.studio/v2/...`, proxied by a Pi route for an admitted person) and, under
 * `/internal/`, what the server facet itself asks (agents' tools, uploads for them, imports). Keys and tokens never rest
 * here: each use asks the parent, which reads a key from the owner's Secrets and a subscription's token from the sign-in Pi keeps.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { EngineConfig, Finished, FromEngine, SignInService, SignInStates, SignInToken, ToEngine, ToolAsset } from './protocol.ts'
import { DEFAULT_COMFYUI_BASE_URL, DEFAULT_COMFYUI_TIMEOUT_MS, DEFAULT_GOOGLE_MODEL, DEFAULT_OPENAI_BASE_URL, DEFAULT_OPENAI_MODEL, activeComfyUIWorkflow, resolveComfyUIWorkflows, resolveOpenAICompatChannels } from './shared.ts'
import { collectAgentImage } from './v2/agent-capture.ts'
import type { AssetRecord, JobRecord, ProviderId } from './v2/contracts.ts'
import { AdapterError, TERMINAL_JOB_STATES } from './v2/contracts.ts'
import { createCore, type StudioCore } from './v2/core.ts'
import { HyperframesManager } from './v2/hyperframes/launcher.ts'
import { importLibrary, previewImport } from './v2/import-ohmydsh.ts'
import { CHATGPT_BASE, ChatGptAdapter } from './v2/providers/chatgpt.ts'
import { GoogleDirectAdapter } from './v2/providers/google.ts'
import { ComfyUIAdapter, CompatAdapter, type CompatEndpoint } from './v2/providers/legacy.ts'
import { OpenRouterAdapter } from './v2/providers/openrouter.ts'
import { ReplicateAdapter } from './v2/providers/replicate.ts'
import { XAI_BASE, XaiAdapter } from './v2/providers/xai.ts'
import { HttpError, json, readJson, url } from './v2/routes/http.ts'
import { createV2Handler } from './v2/routes/index.ts'
import { jobView, replyError } from './v2/routes/jobs.ts'
import { describeAsset, jobLine, registerV2Tools, type StudioTool, type ToolExec } from './v2/tools/tools.ts'

const root = process.env.STUDIO_ROOT ?? ''
const socket = process.env.STUDIO_SOCKET ?? ''
if (root === '' || socket === '' || process.send === undefined) { console.error('studio: the engine runs only as the plugin starts it'); process.exit(64) }

const say = (message: FromEngine): void => { if (process.connected) process.send!(message, undefined, undefined, () => undefined) }
const logger = { warn: (text: string) => { say({ kind: 'log', level: 'warn', text }) }, info: (text: string) => { say({ kind: 'log', level: 'info', text }) } }

/** How long a tool call waits for its job before it answers that the session will be told (a script's calls end after two minutes). */
const TOOL_WAIT_MS = Number(process.env.STUDIO_TOOL_WAIT_MS ?? 90_000)
const DAY = 24 * 3600 * 1000

// ---------------------------------------------------------------- one engine per library
/** Held for the process's life by the kernel: a predecessor still closing is waited for, so two runners never drive one library. */
async function takeLibrary(): Promise<DatabaseSync> {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const lock = new DatabaseSync(join(root, 'engine.lock'))
  for (let tries = 0; ; tries++) {
    try { lock.exec('PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE'); return lock } catch (error) {
      if (tries >= 200) throw error
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
}

// ---------------------------------------------------------------- keys, tokens and settings, from the parent
type Answer = Extract<ToEngine, { id: number }>
const questions = new Map<number, (answer: Answer) => void>()
let asked = 0
const ask = <A extends Answer>(question: (id: number) => FromEngine): Promise<A> => new Promise(resolve => { const id = ++asked; questions.set(id, answer => { resolve(answer as A) }); say(question(id)) })
/** A key's value; one that is there but can't be read stops the job that needs it, with the reason. */
const key = async (ref: string): Promise<string | undefined> => {
  const { value, error } = await ask<Extract<ToEngine, { kind: 'key' }>>(id => ({ kind: 'key', id, ref }))
  if (error !== undefined) throw new AdapterError('auth', `${ref} can't be read: ${error}`)
  return value
}
const hasKey = (ref: string) => async (): Promise<boolean> => (await ask<Extract<ToEngine, { kind: 'has' }>>(id => ({ kind: 'has', id, ref }))).there
const tokenOf = async (service: SignInService): Promise<SignInToken> => {
  const { token, error } = await ask<Extract<ToEngine, { kind: 'token' }>>(id => ({ kind: 'token', id, service }))
  if (token === undefined) throw new AdapterError('auth', error ?? 'Sign in again in the Studio settings')
  return token
}
let signIns: SignInStates = { grok: { state: 'none' }, chatgpt: { state: 'none' } }
const signedIn = (service: SignInService) => async (): Promise<boolean> => signIns[service].state === 'ready'
/** A sign-in's token goes to its own company; only a test on this machine may stand in for it. */
const standIn = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.STUDIO_SUBSCRIPTIONS_AT ?? '') ? process.env.STUDIO_SUBSCRIPTIONS_AT! : undefined

let config: EngineConfig = {}
const set = (value: string | undefined, fallback: string): string => { const v = value?.trim() ?? ''; return v === '' ? fallback : v }

/** The provider adapters over the settings as they are now. The adapters read most settings at each use; an address is fixed per adapter, so a change registers new ones. */
function registerProviders(core: StudioCore): void {
  const { registry } = core
  const base = (value: string | undefined): { baseUrl?: string } => { const v = set(value, ''); return v === '' ? {} : { baseUrl: v.replace(/\/+$/, '') } }
  // The subscriptions first: what is included is tried before what costs.
  registry.register(new XaiAdapter({ id: 'grok-sub', token: async () => (await tokenOf('grok')).token, isConfigured: signedIn('grok'), baseUrl: standIn === undefined ? XAI_BASE : `${standIn}/xai/v1` }))
  registry.register(new ChatGptAdapter({ token: () => tokenOf('chatgpt'), isConfigured: signedIn('chatgpt'), baseUrl: standIn === undefined ? CHATGPT_BASE : `${standIn}/chatgpt` }))
  registry.register(new OpenRouterAdapter({ apiKey: () => key('OPENROUTER_API_KEY'), hasKey: hasKey('OPENROUTER_API_KEY'), cache: { get: k => core.db.getCache(k), put: (k, payload, now) => { core.db.putCache(k, payload, now) } }, ...base(config.openrouterBaseURL) }))
  registry.register(new ReplicateAdapter({ apiToken: () => key('REPLICATE_API_TOKEN'), hasKey: hasKey('REPLICATE_API_TOKEN'), pinned: () => (config.replicatePinned ?? core.db.getSetting('replicate.pinned') ?? '').split(/[\s,]+/).filter(Boolean), ...base(config.replicateBaseURL) }))
  registry.register(new GoogleDirectAdapter({ apiKey: () => key('GEMINI_API_KEY'), hasKey: hasKey('GEMINI_API_KEY'), extraImageModels: () => [set(config.googleModel, DEFAULT_GOOGLE_MODEL)], ...base(config.googleBaseURL) }))
  const strict = (): boolean => config.strictImageDownloads === true
  const endpoints: Record<'openai' | 'openai-compat', () => CompatEndpoint[]> = {
    openai: () => [{ id: 'default', label: 'OpenAI', baseURL: set(config.openaiBaseURL, DEFAULT_OPENAI_BASE_URL), apiKey: () => key('OPENAI_API_KEY'), hasKey: hasKey('OPENAI_API_KEY'), models: [set(config.openaiModel, DEFAULT_OPENAI_MODEL)], provider: 'openai', strict: strict() }],
    'openai-compat': () => resolveOpenAICompatChannels(config).map(ch => ({ id: ch.id, label: ch.label, baseURL: ch.baseURL, apiKey: () => key(ch.keyRef), hasKey: hasKey(ch.keyRef), models: [...new Set([ch.model, ...(ch.models ?? [])].filter(m => m.length > 0))], provider: 'openai-compat', strict: strict() })),
  }
  for (const provider of ['openai', 'openai-compat'] as const) registry.register(new CompatAdapter(provider, endpoints[provider]))
  registry.register(new XaiAdapter({ id: 'xai', token: () => key('XAI_API_KEY'), isConfigured: hasKey('XAI_API_KEY'), baseUrl: set(config.xaiBaseURL, XAI_BASE), extraImageModels: () => [set(config.xaiModel, '')].filter(m => m !== '') }))
  registry.register(new ComfyUIAdapter({
    baseURL: () => set(config.comfyuiBaseURL, DEFAULT_COMFYUI_BASE_URL), timeoutMs: () => config.comfyuiTimeoutMs ?? DEFAULT_COMFYUI_TIMEOUT_MS,
    workflows: () => { const all = resolveComfyUIWorkflows(config); const active = activeComfyUIWorkflow(config); return active === undefined ? all : [active, ...all.filter(w => w.name !== active.name)] },
  }))
}

// ---------------------------------------------------------------- telling a session its job ended
const TELL = 'tell:'
interface Tell { session: string; conversation?: string }
const settled = (job: JobRecord): boolean => TERMINAL_JOB_STATES.includes(job.state) || job.state === 'needs_attention'
const toolAsset = (a: AssetRecord): ToolAsset => ({ id: a.id, kind: a.kind, ext: a.ext, mime: a.mime, bytes: a.bytes, sha256: a.sha256 })
const assetsOf = (core: StudioCore, ids: readonly string[]): AssetRecord[] => ids.map(id => core.db.getAsset(id)).filter((a): a is AssetRecord => a !== undefined)

/** Tells the parent a job ended that a session waits to hear of; the parent's `told` forgets it (else it is told again after a restart). */
function tell(core: StudioCore, job: JobRecord): void {
  const raw = core.db.getSetting(TELL + job.id)
  if (raw === undefined || raw === '' || !settled(job)) return
  const who = JSON.parse(raw) as Tell
  const assets = assetsOf(core, job.assetIds)
  const text = [
    job.state === 'succeeded' ? `Studio finished your job.` : job.state === 'needs_attention' ? 'A Studio job needs a person: a key, a sign-in or the credits.' : `A Studio job ended: ${job.state}.`,
    jobLine(job), ...assets.map(describeAsset),
    ...(assets.length === 0 ? [] : [`studio_job {id:"${job.id}"} saves ${assets.length === 1 ? 'the file' : 'the files'} into the session's folder and lets you see ${assets.length === 1 ? 'it' : 'them'}.`]),
  ].join('\n')
  const finished: Finished = { jobId: job.id, session: who.session, ...(who.conversation === undefined ? {} : { conversation: who.conversation }), state: job.state, op: job.op, text: installedNames(text), assets: assets.map(toolAsset) }
  say({ kind: 'finished', finished })
}

/** The tools' names as the agents call them in a script. */
const installedNames = (text: string): string => text.replace(/\bstudio_(make|models|job|gallery|organise)\b/g, 'superdao__studio__studio__$1')

// ---------------------------------------------------------------- what the server facet asks
interface Call extends ToolExec { session: string; conversation?: string; staged: string[]; place?: string; newestAt?: number }

/** Files the agents hand over for a call, kept until the call takes them (or an hour passed). */
class Staged {
  private readonly files = new Map<string, { at: number; chunks: Buffer[]; size: number }>()
  private next = 0
  begin(): string {
    for (const [id, f] of this.files) if (Date.now() - f.at > 3_600_000) this.files.delete(id)
    const id = `f${String(++this.next)}`; this.files.set(id, { at: Date.now(), chunks: [], size: 0 }); return id
  }
  append(id: string, chunk: Buffer): void {
    const f = this.files.get(id); if (f === undefined) throw new HttpError(404, 'no-such-upload')
    if (f.size + chunk.length > 512 * 1024 * 1024) { this.files.delete(id); throw new HttpError(413, 'body-too-large') }
    f.chunks.push(chunk); f.size += chunk.length
  }
  take(id: string): Uint8Array { const f = this.files.get(id); if (f === undefined) throw new HttpError(404, 'no-such-upload'); this.files.delete(id); return new Uint8Array(Buffer.concat(f.chunks)) }
}

async function bytesOf(req: IncomingMessage): Promise<Buffer> { const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer); return Buffer.concat(chunks) }

function internalHandler(core: StudioCore): (req: IncomingMessage, res: ServerResponse, path: string) => Promise<void> {
  const staged = new Staged()
  const tools = new Map<string, StudioTool>()
  registerV2Tools({
    ctx: { tools: { register: tool => { tools.set(tool.name, tool) } } }, core, waitMs: TOOL_WAIT_MS,
    sessionOf: exec => (exec as Call).session,
    workspaceOf: exec => (exec as Call).place,
    defaultProvider: () => { const p = config.provider; return typeof p === 'string' && p.length > 0 ? p as ProviderId : undefined },
    tellWhenDone: (id, exec) => {
      const { session, conversation } = exec as Call
      core.db.setSetting(TELL + id, JSON.stringify({ session, ...(conversation === undefined ? {} : { conversation }) } satisfies Tell))
      const job = core.db.getJob(id); if (job !== undefined) tell(core, job)
      return true
    },
    // An edit naming no source takes the session's newest picture: the one made here, unless a person put one into the conversation
    // since (the worker hands that one over with its time).
    newestMade: exec => {
      const { session, newestAt } = exec as Call
      return (core.db.db.prepare("SELECT id FROM assets WHERE session_id=? AND kind='image' AND deleted_at IS NULL AND created_at > ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(session, newestAt ?? 0) as { id: string } | undefined)?.id
    },
    handedOver: id => staged.take(id),
    resolveReferences: async (_selectors, exec) => (exec as Call).staged.map(id => ({ data: staged.take(id), mediaType: 'application/octet-stream' })),
  })
  return async (req, res, path) => {
    try {
      if (path === '/internal/stage' && req.method === 'POST') return json(res, 200, { id: staged.begin() })
      if (path.startsWith('/internal/stage/') && req.method === 'POST') { staged.append(path.slice('/internal/stage/'.length), await bytesOf(req)); return json(res, 200, {}) }
      if (path === '/internal/tool' && req.method === 'POST') {
        const body = await readJson(req) as { name: string; args: Record<string, unknown>; session: string; conversation?: string; staged?: string[]; place?: string }
        const tool = tools.get(`studio_${body.name}`)
        if (tool === undefined) throw new HttpError(404, 'no-such-tool')
        const gone = new AbortController()
        res.on('close', () => { if (!res.writableEnded) gone.abort(new Error('the call was cancelled')) })
        try {
          const { newest_at: newestAt, ...args } = body.args
          const result = await tool.execute(args, { signal: gone.signal, session: body.session, staged: body.staged ?? [], ...(typeof newestAt === 'number' ? { newestAt } : {}), ...(body.conversation === undefined ? {} : { conversation: body.conversation }), ...(body.place === undefined ? {} : { place: body.place }) } as Call)
          // An agent that asked for the job itself needs no message about it any more.
          if (body.name === 'job' && result.jobId !== undefined && result.state !== undefined && settled({ state: result.state } as JobRecord)) core.db.setSetting(TELL + result.jobId, '')
          return json(res, 200, { text: installedNames(result.text), ...(result.jobId === undefined ? {} : { jobId: result.jobId }), ...(result.state === undefined ? {} : { state: result.state }), assets: assetsOf(core, result.assetIds ?? []).map(toolAsset) })
        } catch (error) { return json(res, 422, { error: 'tool-failed', message: installedNames(error instanceof Error ? error.message : String(error)) }) }
      }
      if (path === '/internal/saved' && req.method === 'POST') { const b = await readJson(req) as { asset: string; path: string }; core.db.updateAsset(b.asset, { workspacePath: b.path }); return json(res, 200, {}) }
      if (path === '/internal/collect' && req.method === 'POST') {
        const b = await readJson(req) as { staged: string; name: string; prompt?: string; provider?: string; model?: string; session: string; place?: string }
        const bytes = staged.take(b.staged)
        if (config.captureAgentMedia === false) return json(res, 200, { outcome: 'skipped' })
        return json(res, 200, { outcome: await collectAgentImage(core, bytes, { name: b.name, sessionId: b.session, ...(b.place === undefined ? {} : { cwd: b.place }), ...(b.prompt === undefined ? {} : { prompt: b.prompt }), ...(b.provider === undefined ? {} : { provider: b.provider }), ...(b.model === undefined ? {} : { model: b.model }) }) })
      }
      if (path === '/internal/import' && req.method === 'GET') return json(res, 200, await previewImport(core, url(req).searchParams.get('from') ?? ''))
      if (path === '/internal/import' && req.method === 'POST') return json(res, 200, await importLibrary(core, (await readJson(req) as { from: string }).from))
      return json(res, 404, { error: 'not-found' })
    } catch (error) { return replyError(res, error) }
  }
}

// ---------------------------------------------------------------- the process
async function main(): Promise<void> {
  const lock = await takeLibrary()
  const first = Promise.withResolvers<void>()
  let core: StudioCore | undefined
  let hyperframes: HyperframesManager | undefined
  process.on('message', (message: ToEngine) => {
    if (message.kind === 'config') { config = message.config; hyperframes?.resetCli(); if (core !== undefined) registerProviders(core); first.resolve() }
    else if (message.kind === 'signIns') signIns = message.signIns
    else if ('id' in message) { questions.get(message.id)?.(message); questions.delete(message.id) }
    else if (message.kind === 'told') core?.db.forgetSetting(TELL + message.jobId)
  })
  await first.promise
  const opened = core = createCore({ root, runner: { logger } })
  core.keys = key
  registerProviders(core)
  core.runner.onJob(job => { say({ kind: 'frame', frame: { event: 'job', data: jobView(job) } }); tell(opened, job) })
  core.assets.onAsset(asset => { say({ kind: 'frame', frame: { event: 'asset', data: asset } }) })
  hyperframes = new HyperframesManager(core, { logger, cliPath: () => config.hyperframesCli ?? opened.db.getSetting('hyperframes.cli'), allowNpx: () => config.hyperframesNpx ?? opened.db.getSetting('hyperframes.npx') === '1' })
  // The server facet says, beside a request that names a session, that its asker may file under it, and where it is.
  const page = createV2Handler(core, hyperframes, req => ({
    get: async id => { const { 'x-studio-session': session, 'x-studio-place': place } = req.headers; return session === id ? { id, ...(typeof place === 'string' ? { cwd: place } : {}) } : undefined },
  }))
  const internal = internalHandler(core)

  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]!
    void (path.startsWith('/internal/') ? internal(req, res, path) : page(req, res)).catch((error: unknown) => { replyError(res, error) })
  })
  // An upload or a render import may take as long as it takes; the parent bounds what it asks.
  server.requestTimeout = 0
  rmSync(socket, { force: true })
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(socket, resolve) })

  const purge = setInterval(() => { void opened.assets.purge(30 * DAY).catch(() => undefined) }, DAY)
  let closing = false
  const close = async (): Promise<void> => {
    if (closing) return
    closing = true
    clearInterval(purge)
    // Whatever hangs, the process goes: its parent is gone or waits for it.
    setTimeout(() => process.exit(0), 3000).unref()
    server.close(); server.closeAllConnections()
    await hyperframes?.dispose().catch(() => undefined)
    await opened.close().catch(() => undefined)
    lock.close(); rmSync(socket, { force: true })
    process.exit(0)
  }
  // The channel ends when the parent does, however it ends (its own crash included).
  process.on('disconnect', () => { void close() })
  process.on('SIGTERM', () => { void close() })
  process.on('SIGINT', () => undefined)

  const back = await core.runner.resume()
  if (back.resumed.length + back.lost.length + back.requeued.length > 0) logger.info(`resumed ${String(back.resumed.length)} job(s), requeued ${String(back.requeued.length)}, marked ${String(back.lost.length)} lost in flight`)
  for (const row of core.db.db.prepare("SELECT key FROM settings_kv WHERE key LIKE 'tell:%'").all() as { key: string }[]) { const job = core.db.getJob(row.key.slice(TELL.length)); if (job !== undefined) tell(core, job) }
  say({ kind: 'ready' })
}

// The parent may already be gone when this runs: without its channel nothing would ever end this process.
if (!process.connected) process.exit(0)
process.on('disconnect', () => { setTimeout(() => process.exit(0), 4000).unref() })
main().catch((error: unknown) => { console.error(`studio: the engine could not start: ${error instanceof Error ? error.stack ?? error.message : String(error)}`); process.exit(1) })
