/**
 * Model-facing v2 tools: studio_make (any operation), studio_job, studio_gallery, studio_models, studio_organise.
 * Design: compact schemas, capped output, results as attachments/paths (never base64), session permission respected
 * (writes happen only inside the Studio store and, when asked, the session workspace), long jobs mirrored into ctx.jobs.
 */
import type { ImageAttachmentRef } from '../../host-types.ts'
import { AdapterError, ACTIVE_JOB_STATES, type ProviderId, capabilitiesFor, mediaKindOf, type AssetRecord, type JobRecord, type MediaKind, type Operation } from '../contracts.ts'
import type { StudioCore } from '../core.ts'
import { parseOperationRequest } from '../request.ts'
import { sha256Of, sniffMediaType } from '../assets/blobs.ts'
import { newId } from '../assets/service.ts'
import { STYLES } from '../../client/workbench/styles-data.ts'
import { expandCanvas } from '../assets/masks.ts'
import { normalizeRoot } from '../sessions.ts'
import { HttpError } from '../routes/http.ts'

const MAX_TEXT = 6000
const clip = (s: string, n = 300): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const usd = (n: number | undefined): string => (n === undefined ? 'unknown' : n === 0 ? '$0 (included)' : `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`)

export function describeAsset(a: AssetRecord): string {
  const dims = a.width !== undefined && a.height !== undefined ? ` ${String(a.width)}x${String(a.height)}` : ''
  const dur = a.durationMs === undefined ? '' : ` ${(a.durationMs / 1000).toFixed(1)}s`
  return `${a.id} [${a.kind}${dims}${dur}] ${a.modelId ?? a.source}${a.prompt === undefined ? '' : ` — "${clip(a.prompt, 90)}"`}${a.favorite ? ' ★' : ''}${a.tags.length > 0 ? ` #${a.tags.join(' #')}` : ''}`
}

export function jobLine(job: JobRecord): string {
  const bits = [`${job.id} ${job.state}`, job.modelId]
  if (job.progress !== undefined && job.state === 'running') bits.push(`${String(Math.round(job.progress * 100))}%`)
  if (job.message !== undefined && !['succeeded', 'failed'].includes(job.state)) bits.push(job.message)
  if (job.estimateUsd !== undefined && job.costUsd === undefined) bits.push(`est ${usd(job.estimateUsd)}`)
  if (job.costUsd !== undefined) bits.push(`cost ${usd(job.costUsd)} (${job.costSource ?? 'estimate'})`)
  if (job.error !== undefined) bits.push(`${job.error.kind}: ${clip(job.error.message, 240)}`)
  if (job.assetIds.length > 0) bits.push(`assets: ${job.assetIds.join(', ')}`)
  return bits.join(' | ')
}


const ATTACHMENT_SCHEMA = { type: 'object', additionalProperties: false, properties: {
  attachmentId: { type: 'string', required: true }, mediaType: { type: 'string', required: true }, bytes: { type: 'integer', required: true }, width: { type: 'integer', required: true }, height: { type: 'integer', required: true }, name: { type: 'string' },
  originalDimensions: { type: 'object', additionalProperties: false, properties: { width: { type: 'integer', required: true }, height: { type: 'integer', required: true } } },
} } as const

/** Output contract shared by studio_make / studio_job / studio_gallery / studio_models. */
const RESULT_OUTPUT = {
  schema: { type: 'object', additionalProperties: false, properties: {
    text: { type: 'string', required: true }, jobId: { type: 'string' }, state: { type: 'string' }, assetIds: { type: 'array', items: { type: 'string' } },
    attachments: { type: 'array', items: ATTACHMENT_SCHEMA },
  } },
  render: (_args: unknown, value: { text: string; attachments?: ImageAttachmentRef[] }) => [
    { type: 'text' as const, text: value.text },
    ...(value.attachments ?? []).map(attachment => ({ type: 'image' as const, attachment })),
  ],
} as const

export interface V2Result { text: string; jobId?: string; state?: string; assetIds?: string[]; attachments?: ImageAttachmentRef[] }

export interface ReferenceSelectors { source_attachment_id?: string; source_attachment_ids?: string[]; source_path?: string; source_paths?: string[] }
/** One tool as this module defines it; `parameters` is documentation here (the model's schemas are Chord's, in worker.ts). */
export interface StudioTool { name: string; description: string; parameters: Record<string, unknown>; output: unknown; execute(args: any, exec: ToolExec): Promise<V2Result> }
/** A call: its cancellation and whose it is. */
export interface ToolExec { signal: AbortSignal; agent?: unknown }
const defineTool = (tool: StudioTool): StudioTool => tool

export interface ToolEnv {
  ctx: { tools: { register(tool: StudioTool): void } }; core: StudioCore
  /** How long a call waits for its job before it answers that the job goes on (Pi: a script's calls have a time limit); left out: as long as it takes. */
  waitMs?: number
  /** Has the asking session told once job `id` ends; false when nobody is there to tell. */
  tellWhenDone?(id: string, exec: ToolExec): boolean
  sessionOf(exec: unknown): string | undefined
  /** The session's working directory (its workspace), when the host can tell. Recorded on what the tool makes as `workspaceRoot`. */
  workspaceOf?(exec: unknown): string | undefined
  attachImage?(asset: AssetRecord): Promise<ImageAttachmentRef | undefined>
  /** Resolve conversation attachments, or workspace files to image bytes (the legacy studio_edit sources). */
  resolveReferences?(selectors: ReferenceSelectors, exec: unknown): Promise<{ data: Uint8Array; mediaType: string }[]>
  /** The bytes of a file handed over for this call under `id` (`handed:<id>` in place of an asset id). */
  handedOver?(id: string): Uint8Array
  /** The asset this session made last, when an edit that names no source means it (nothing newer was handed over). */
  newestMade?(exec: ToolExec): string | undefined
  /** The user's configured default provider, preferred when no provider/model is given. */
  defaultProvider?(): ProviderId | undefined
  /** Copy a produced image into the session workspace when the user enabled it; returns the saved path. */
  saveToWorkspace?(ref: ImageAttachmentRef, bytes: Uint8Array, exec: unknown): Promise<{ path?: string; error?: string }>
}

export function registerV2Tools(env: ToolEnv): void {
  const { ctx, core } = env
  /** What a call says of a job it leaves running. */
  const goesOn = (job: JobRecord, exec: ToolExec): string => env.tellWhenDone?.(job.id, exec) === true
    ? `You will get a message in this session when it is done; do not poll. studio_job {id:"${job.id}"} shows its state.`
    : `Check it with studio_job {id:"${job.id}"}.`

  ctx.tools.register(defineTool({
    name: 'studio_models',
    description: 'List the image/video models Studio can use right now, with capabilities, accepted parameters and price estimates. Call before studio_make when the user asks for a specific kind of result (inpaint, upscale, video, first/last frame) or a specific model. Only configured providers are listed unless all=true.',
    parameters: {
      capability: { type: 'string', enum: ['t2i', 'i2i', 'inpaint', 'upscale-image', 't2v', 'i2v', 'v2v', 'extend', 'upscale-video', 'first-last-frame', 'tts'], description: 'Only models with this capability.' },
      all: { type: 'boolean', description: 'Include models of providers that have no API key yet (they cannot be run).' },
      limit: { type: 'integer', description: 'Maximum models to list, 1-40 (default 15).' },
      styles: { type: 'boolean', description: 'List Studio\'s styles instead, for studio_make\'s style.' },
    },
    output: RESULT_OUTPUT,
    async execute(args): Promise<V2Result> {
      if (args.styles === true) return { text: STYLES.map(s => `${s.id} — ${s.name} (${s.category}${s.aspect === undefined ? '' : `, suits ${s.aspect}`})`).join('\n') }
      const models = await core.registry.listModels({ ...(args.capability === undefined ? {} : { capability: args.capability as never }), configuredOnly: args.all !== true })
      const limit = Math.min(40, Math.max(1, args.limit ?? 15))
      const ranked = [...models].sort((a, b) => Number(b.curated) - Number(a.curated) || (a.tier === 'quality' ? -1 : 0) - (b.tier === 'quality' ? -1 : 0))
      const lines = ranked.slice(0, limit).map(m => {
        const params = m.params.slice(0, 6).map(p => p.type === 'enum' ? `${p.key}=${p.values.slice(0, 6).join('|')}${p.values.length > 6 ? '|…' : ''}` : `${p.key}:${p.type}`).join(', ')
        const price = m.pricing === undefined ? '' : ` ~${usd(m.pricing.usd)}/${m.pricing.unit}`
        return `${m.id} — ${m.label} [${m.capabilities.join(',')}]${price}${m.tier === undefined ? '' : ` (${m.tier})`}${params === '' ? '' : `\n    params: ${params}`}`
      })
      const configured = await core.registry.configuredProviders()
      const head = `Configured providers: ${configured.length === 0 ? 'none — ask the user to sign in with Grok or ChatGPT, or to add an API key, in the Studio settings' : configured.join(', ')}. ${String(models.length)} model(s)${models.length > limit ? `, showing ${String(limit)}` : ''}.`
      return { text: clip([head, ...lines].join('\n'), MAX_TEXT) }
    },
  }))

  const makeParams = {
    op: { type: 'string', enum: ['generate', 'edit', 'inpaint', 'upscale', 'animate', 'restyle', 'extend', 'speak'], required: true, description: 'generate: new image/video from text (optionally with references or first/last frame). edit: change an existing image. inpaint: repaint a masked area. upscale: enlarge an image or video. animate: turn an image into a video. restyle: change a video. extend: continue a video. speak: read the prompt aloud (speech).' },
    model: { type: 'string', description: 'Model id from studio_models (provider:model). OMIT to let Studio pick the best configured model for the operation.' },
    kind: { type: 'string', enum: ['image', 'video'], description: 'What generate makes: an image (default) or a video.' },
    style: { type: 'string', description: 'One of Studio\'s styles by its id or name; studio_models {styles:true} lists them.' },
    prompt: { type: 'string', description: 'What to create or change. Required for generate/edit/inpaint/animate/restyle/extend.' },
    negative_prompt: { type: 'string', description: 'What to avoid (only models that support it).' },
    source: { type: 'string', description: 'Asset id of the image or video to operate on (from studio_gallery or a previous result).' },
    source_attachment_id: { type: 'string', description: 'Attachment id of an image already in this conversation (uploaded or generated). It is stored in the gallery and used as the source (edit/inpaint/animate) or as a reference (generate).' },
    source_attachment_ids: { type: 'array', items: { type: 'string' }, description: 'Ordered attachment ids of several conversation images; the first is the source, the rest are references. "image 1" / "image 2" in the prompt follow this order.' },
    source_path: { type: 'string', description: 'Absolute or workspace-relative path of an image file inside the session workspace. Prefer it when the user names a file.' },
    source_paths: { type: 'array', items: { type: 'string' }, description: 'Ordered paths of several image files in the session workspace.' },
    prompts: { type: 'array', items: { type: 'string' }, description: 'Batch: 1-10 prompts, one result each, run in order with the same settings. Use instead of prompt for variations or illustration sets.' },
    provider: { type: 'string', description: 'OMIT unless the user names a provider. Restrict the model choice to one provider (grok-sub, chatgpt-sub, openrouter, replicate, google, comfyui, openai, openai-compat, xai).' },
    references: { type: 'array', items: { type: 'string' }, description: 'Extra reference image asset ids.' },
    mask: { type: 'string', description: 'Asset id of a mask image for inpaint. White marks the area to change. Masks are resized to the source and inverted per model automatically.' },
    expand: { type: 'object', additionalProperties: true, properties: {}, description: 'Outpaint: grow the source canvas before filling it. {"left":N,"right":N,"top":N,"bottom":N} in pixels (at least one). Studio extends the image, builds the mask for the new area and runs an inpaint with the prompt. Use op "inpaint"; omit mask.' },
    last_frame: { type: 'string', description: 'Asset id of the final frame image for animate (first/last frame videos).' },
    params: { type: 'object', additionalProperties: true, properties: {}, description: 'Model parameters from studio_models, e.g. {"aspect_ratio":"16:9","duration":"6","resolution":"720p"}.' },
    wait: { type: 'boolean', description: 'Wait for the result (default true for images, false for video: use studio_job to check).' },
    run_in_background: { type: 'boolean', description: 'Do not wait: answer at once, and get a message in this session when the job is done.' },
    tags: { type: 'array', items: { type: 'string' }, description: 'Tags to store with the result.' },
  } as const

  ctx.tools.register(defineTool({
    name: 'studio_make',
    description: 'Create or transform an image or video with Studio (replaces studio_generate, studio_edit and studio_generate_batch): generate, edit, inpaint (mask), upscale, animate (image to video), restyle or extend video. Results are saved in the Studio gallery (content-addressed, with lineage) and returned as asset ids; images are also attached to the conversation. Cost is estimated before the call and recorded after. Video jobs take minutes: do not wait on them unless asked, use studio_job.',
    parameters: makeParams,
    output: RESULT_OUTPUT,
    async execute(inputArgs, exec): Promise<V2Result> {
      const prompts = Array.isArray(inputArgs.prompts) ? inputArgs.prompts.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0) : []
      if (inputArgs.prompts !== undefined && prompts.length === 0) throw new Error('prompts must list at least one non-empty prompt')
      if (prompts.length > 10) throw new Error(`studio_make accepts at most 10 prompts per call (got ${String(prompts.length)}); split larger batches into several calls`)
      if (prompts.length === 0) return runOne(inputArgs, exec)
      // Batch: sequential on purpose (the shared reference images are resolved once; provider concurrency limits stay predictable).
      const results: V2Result[] = []; const failures: string[] = []
      for (const [index, prompt] of prompts.entries()) {
        if (exec.signal.aborted) { failures.push(`#${String(index + 1)} not started: aborted`); continue }
        try { results.push(await runOne({ ...inputArgs, prompt, prompts: undefined, wait: inputArgs.wait ?? true }, exec)) } catch (error) { failures.push(`#${String(index + 1)} "${clip(prompt, 60)}": ${error instanceof Error ? error.message : String(error)}`) }
      }
      const text = [`Batch: ${String(results.length)} of ${String(prompts.length)} succeeded.`, ...results.map((r, i) => `[${String(i + 1)}] ${r.text}`), ...failures.map(f => `Failed ${f}`)].join('\n')
      return { text: clip(text, MAX_TEXT), assetIds: results.flatMap(r => r.assetIds ?? []), attachments: results.flatMap(r => r.attachments ?? []).slice(0, 10), state: failures.length === 0 ? 'succeeded' : results.length === 0 ? 'failed' : 'partial' }
    },
  }))
  async function runOne(inputArgs: Record<string, unknown>, exec: { signal: AbortSignal; agent?: unknown }): Promise<V2Result> {
      let args: Record<string, any> = inputArgs
      const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
      const list = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined)
      if (args.expand !== undefined) args = await withHanded(args)
      // Outpaint: prepare the expanded canvas + mask first, then continue as an ordinary inpaint on those two assets.
      if (typeof args.expand === 'object' && args.expand !== null && !Array.isArray(args.expand)) {
        const src = str(args.source) === undefined ? undefined : core.db.getAsset(str(args.source)!)
        if (src === undefined || src.kind !== 'image') throw new Error('expand needs source: the asset id of an image')
        const side = (k: string): number | undefined => { const v = (args.expand as Record<string, unknown>)[k]; return typeof v === 'number' && Number.isFinite(v) ? v : undefined }
        const pad = { ...(side('top') === undefined ? {} : { top: side('top')! }), ...(side('right') === undefined ? {} : { right: side('right')! }), ...(side('bottom') === undefined ? {} : { bottom: side('bottom')! }), ...(side('left') === undefined ? {} : { left: side('left')! }) }
        let prepared
        try { prepared = await expandCanvas(new Uint8Array(await core.blobs.read(src.sha256, src.ext)), pad) } catch (error) { throw new Error(error instanceof Error ? error.message : String(error)) }
        const image = await core.assets.ingestBytes(prepared.image, 'image/png', { source: 'derived', title: `${src.title ?? src.id} (expanded)`, tags: ['outpaint'], parents: [{ assetId: src.id, role: 'source' }] })
        const mask = await core.assets.ingestBytes(prepared.mask, 'image/png', { source: 'derived', tags: ['mask'], title: `Mask for ${image.title ?? image.id}`, parents: [{ assetId: image.id, role: 'source' }] })
        args = { ...args, op: 'inpaint', source: image.id, mask: mask.id }
      }
      // Conversation / workspace references (the legacy studio_edit sources): stored as assets so they get lineage and survive the chat.
      {
        const selectors: ReferenceSelectors = {
          ...(str(args.source_attachment_id) === undefined ? {} : { source_attachment_id: str(args.source_attachment_id)! }),
          ...(list(args.source_attachment_ids) === undefined ? {} : { source_attachment_ids: list(args.source_attachment_ids)! }),
          ...(str(args.source_path) === undefined ? {} : { source_path: str(args.source_path)! }),
          ...(list(args.source_paths) === undefined ? {} : { source_paths: list(args.source_paths)! }),
        }
        // Legacy studio_edit behaviour: an edit with no explicit source uses the newest image in the conversation.
        const implicitLatest = Object.keys(selectors).length === 0 && args.op === 'edit' && str(args.source) === undefined && env.resolveReferences !== undefined
        const made = implicitLatest ? env.newestMade?.(exec) : undefined
        if (made !== undefined) args = { ...args, source: made }
        else if (Object.keys(selectors).length > 0 || implicitLatest) {
          if (env.resolveReferences === undefined) throw new Error('Conversation and workspace references are not available in this session; pass an asset id from studio_gallery')
          const files = await env.resolveReferences(selectors, exec)
          if (files.length === 0) throw new Error('No reference image could be found: upload or generate an image first, or pass source (an asset id)')
          const stored: string[] = []
          // A picture the gallery has already is that asset, with its lineage, not a second one.
          for (const f of files.slice(0, 16)) stored.push(core.db.findBySha(sha256Of(f.data))?.id ?? (await core.assets.ingestBytes(f.data, f.mediaType, { source: 'import', tags: ['reference'] })).id)
          const [first, ...rest] = stored
          // For editing-style operations the first image is the source; for plain generation they are all references.
          const asSource = args.op !== 'generate'
          args = { ...args, source: asSource ? first : args.source, references: [...(list(args.references) ?? []), ...(asSource ? rest : stored)] }
          if (!asSource && args.source === undefined) delete args.source
        }
      }
      // Any other file handed over (a mask, the last frame, more references) becomes an asset the same way.
      args = await withHanded(args)
      const styled = withStyle(str(args.style), str(args.prompt), args.op)
      const paramsIn = (typeof args.params === 'object' && args.params !== null && !Array.isArray(args.params) ? args.params : {}) as Record<string, string | number | boolean>
      const body = {
        op: args.op, modelId: str(args.model), prompt: styled?.prompt ?? str(args.prompt), negativePrompt: str(args.negative_prompt) ?? styled?.negative, tags: list(args.tags), params: paramsIn,
        inputs: { ...(str(args.source) === undefined ? {} : { source: str(args.source) }), ...(list(args.references) === undefined ? {} : { references: list(args.references) }), ...(str(args.mask) === undefined ? {} : { mask: str(args.mask) }), ...(str(args.last_frame) === undefined ? {} : { lastFrame: str(args.last_frame) }),
          ...(args.op === 'animate' && str(args.source) !== undefined ? { firstFrame: str(args.source) } : {}) },
      }
      let request
      try {
        const placeholder = body.modelId ?? 'auto:auto'
        request = parseOperationRequest({ ...body, modelId: placeholder }, 'agent', env.sessionOf(exec), env.sessionOf(exec) === undefined ? undefined : normalizeRoot(env.workspaceOf?.(exec)))
      } catch (error) { throw new Error(error instanceof HttpError ? `${error.code}: ${error.message}` : String(error)) }
      if (args.model === undefined) {
        const kind: MediaKind = args.op === 'speak' ? 'audio' : args.op === 'animate' || args.op === 'extend' || args.op === 'restyle' ? 'video' : (str(args.source) !== undefined && (core.db.getAsset(str(args.source)!)?.kind === 'video')) ? 'video' : args.kind === 'video' || (args.kind === undefined && 'duration' in paramsIn) ? 'video' : 'image'
        const only = str(args.provider) as ProviderId | undefined
        const picked = await core.registry.pickDefault(request, kind, [], { ...(only === undefined ? {} : { only }), ...(env.defaultProvider?.() === undefined ? {} : { prefer: env.defaultProvider()! }) })
        if (picked === undefined) throw new Error(`No configured model can do "${String(args.op)}"${kind === 'video' ? ' for video' : ''}${only === undefined ? '' : ` on provider ${only}`}. Call studio_models with all=true to see what needs a key or a sign-in, then ask the user to add it in the Studio settings.`)
        request = { ...request, modelId: picked.id }
      }
      // A video source for upscale/restyle/extend travels as `video`.
      if (request.inputs.source !== undefined && ['upscale', 'restyle', 'extend'].includes(request.op) && core.db.getAsset(request.inputs.source.assetId)?.kind === 'video') {
        const { source, ...rest } = request.inputs
        request = { ...request, inputs: { ...rest, video: source } }
      }
      // A model that only makes the other kind would quietly give a picture for a film.
      if (args.kind !== undefined && args.op === 'generate') {
        const makes = mediaKindOf((await core.registry.resolveModel(request.modelId)).model.capabilities)
        if (makes !== args.kind) throw new Error(`${request.modelId} makes ${makes === 'image' ? 'images' : makes === 'video' ? 'video' : 'speech'}, not ${String(args.kind)}; leave out model or pick one from studio_models`)
      }
      let job: JobRecord
      try { job = await core.runner.submit(request) } catch (error) {
        if (error instanceof AdapterError) throw new Error(error.message)
        throw error
      }
      const { model } = await core.registry.resolveModel(job.modelId)
      const kind = mediaKindOf(model.capabilities)
      const wait = args.wait ?? (kind !== 'video')
      const head = `Job ${job.id} started on ${model.label}${job.provider.endsWith('-sub') ? '; included in the owner\'s subscription, it uses its allowance' : job.estimateUsd === undefined ? '; its cost is not known: the provider lists no price for this model' : `, estimated ${usd(job.estimateUsd)}`}.`
      if (args.run_in_background === true || !wait) return { text: `${head} It runs in the background (video typically takes 1-5 minutes). ${goesOn(job, exec)}`, jobId: job.id, state: job.state }
      const done = await waitFor(job.id, exec.signal)
      if (done === undefined) return { text: `${head} It is still running. ${goesOn(job, exec)}`, jobId: job.id, state: core.db.getJob(job.id)?.state ?? job.state }
      return finish(env, done, head, exec)
  }

  const HANDED = /^handed:([0-9A-Za-z_-]{1,40})$/
  /** Stores file `id` handed over for this call; a file the gallery has already is that asset. */
  async function keepHanded(id: string, tags: readonly string[]): Promise<AssetRecord> {
    if (env.handedOver === undefined) throw new Error('Files are not available in this session; pass an asset id from studio_gallery')
    const data = env.handedOver(id)
    const known = core.db.findBySha(sha256Of(data))
    if (known !== undefined && known.deletedAt === undefined) return known
    if (sniffMediaType(data) === undefined) throw new Error('The file is not a recognised image, video or recording (MP3, WAV)')
    return core.assets.ingestBytes(data, 'application/octet-stream', { source: 'import', tags: [...tags] })
  }
  async function withHanded(args: Record<string, any>): Promise<Record<string, any>> {
    const one = async (value: unknown): Promise<unknown> => { const m = typeof value === 'string' ? HANDED.exec(value) : null; return m === null ? value : (await keepHanded(m[1]!, ['reference'])).id }
    const out = { ...args }
    for (const field of ['source', 'mask', 'last_frame']) if (out[field] !== undefined) out[field] = await one(out[field])
    if (Array.isArray(out.references)) out.references = await Promise.all(out.references.map(one))
    return out
  }
  /** The prompt in one of Studio's styles, as the page's Style chip writes it. */
  function withStyle(style: string | undefined, prompt: string | undefined, op: unknown): { prompt: string; negative?: string } | undefined {
    if (style === undefined) return undefined
    const wanted = style.trim().toLowerCase()
    const found = STYLES.find(s => s.id === wanted || s.name.toLowerCase() === wanted)
    if (found === undefined) throw new Error(`Unknown style "${style}". Styles: ${STYLES.map(s => s.id).join(', ')}`)
    const subject = prompt?.trim() ?? ''
    return { prompt: found.prompt.replace('{subject}', subject === '' && op === 'restyle' ? 'the scene' : subject).replace(/^\s*,\s*/, '').trim(), ...(found.negative === undefined ? {} : { negative: found.negative }) }
  }

  /** The settled job, or undefined once `waitMs` passed. A cancelled call cancels its job, so nothing is paid for nobody. */
  async function waitFor(id: string, signal: AbortSignal): Promise<JobRecord | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined
    let stop: (() => void) | undefined
    try {
      return await Promise.race([
        core.runner.wait(id),
        new Promise<never>((_, reject) => {
          stop = () => { void core.runner.cancel(id); reject(signal.reason) }
          if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true })
        }),
        ...(env.waitMs === undefined ? [] : [new Promise<undefined>(resolve => { timer = setTimeout(() => { resolve(undefined) }, env.waitMs) })]),
      ])
    } finally { clearTimeout(timer); if (stop !== undefined) signal.removeEventListener('abort', stop) }
  }

  ctx.tools.register(defineTool({
    name: 'studio_job',
    description: 'Check, wait for, cancel or retry a Studio job started by studio_make. Without id, lists recent jobs.',
    parameters: {
      id: { type: 'string', description: 'Job id (job_…). Omit to list recent jobs.' },
      action: { type: 'string', enum: ['status', 'wait', 'cancel', 'retry'], description: 'status (default), wait (up to 60 s), cancel, or retry a failed job (a new paid call).' },
    },
    output: RESULT_OUTPUT,
    async execute(args): Promise<V2Result> {
      if (args.id === undefined) {
        const jobs = core.db.listJobs({ limit: 12 })
        return { text: jobs.length === 0 ? 'No Studio jobs yet.' : clip(jobs.map(jobLine).join('\n'), MAX_TEXT), assetIds: [], }
      }
      if (!/^job_[0-9A-Za-z]+$/.test(args.id)) throw new Error('Invalid job id')
      let job = core.db.getJob(args.id)
      if (job === undefined) throw new Error(`Unknown job ${args.id}`)
      const action = args.action ?? 'status'
      if (action === 'cancel') job = (await core.runner.cancel(args.id)) ?? job
      else if (action === 'retry') job = await core.runner.retry(args.id)
      else if (action === 'wait' && ACTIVE_JOB_STATES.includes(job.state)) job = await core.runner.wait(args.id, 60_000)
      return finish(env, job, `Job ${job.id}:`)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'studio_gallery',
    description: 'Search the Studio gallery (every image and video Studio ever made or imported). Returns asset ids you can pass to studio_make as source/references/mask. Supports full-text search of prompts, tags, favourites, kind, model and lineage.',
    parameters: {
      query: { type: 'string', description: 'Words to find in prompts, titles, tags and notes.' },
      kind: { type: 'string', enum: ['image', 'video', 'audio'], description: 'Only this media kind.' },
      favorites: { type: 'boolean', description: 'Only favourites.' },
      tag: { type: 'string', description: 'Only assets with this tag.' },
      model: { type: 'string', description: 'Only assets made with this model id.' },
      derived_from: { type: 'string', description: 'Only assets derived from this asset id.' },
      limit: { type: 'integer', description: 'Maximum results, 1-30 (default 10).' },
      asset: { type: 'string', description: 'Show full detail and lineage of one asset id instead of searching.' },
      collection: { type: 'string', description: 'Only assets in this collection (its name).' },
      deleted: { type: 'boolean', description: 'List what was deleted in the last 30 days and can be restored.' },
      spend_days: { type: 'integer', description: 'Say what was spent in the last N days instead of searching.' },
    },
    output: RESULT_OUTPUT,
    async execute(args): Promise<V2Result> {
      if (args.asset !== undefined) {
        const a = core.db.getAsset(args.asset); if (a === undefined || a.deletedAt !== undefined) throw new Error(`Unknown asset ${args.asset}`)
        const parents = core.db.parents(a.id).map(e => `${e.role}:${e.parentId}`).join(', ')
        const text = [describeAsset(a), `created ${new Date(a.createdAt).toISOString()}${a.costUsd === undefined ? '' : `, cost ${usd(a.costUsd)}`}${a.seed === undefined ? '' : `, seed ${String(a.seed)}`}`, a.prompt === undefined ? '' : `prompt: ${clip(a.prompt, 600)}`, a.params === undefined ? '' : `params: ${clip(JSON.stringify(a.params), 300)}`, parents === '' ? 'no parents' : `derived from: ${parents}`].filter(Boolean).join('\n')
        return { text, assetIds: [a.id], }
      }
      if (args.spend_days !== undefined) return { text: spendText(args.spend_days) }
      if (args.deleted === true) {
        const gone = core.db.deletedAssets(Math.min(30, args.limit ?? 10))
        return { text: gone.length === 0 ? 'Nothing was deleted in the last 30 days.' : clip(`Deleted, can be restored:\n${gone.map(describeAsset).join('\n')}`, MAX_TEXT), assetIds: gone.map(a => a.id) }
      }
      const collection = args.collection === undefined ? undefined : collectionNamed(args.collection)
      const found = core.db.queryAssets({ limit: Math.min(30, args.limit ?? 10), ...(args.query === undefined ? {} : { query: args.query }), ...(args.kind === undefined ? {} : { kind: args.kind as MediaKind }), ...(args.favorites === true ? { favorite: true } : {}), ...(args.tag === undefined ? {} : { tag: args.tag }), ...(args.model === undefined ? {} : { modelId: args.model }), ...(args.derived_from === undefined ? {} : { parentOf: args.derived_from }), ...(collection === undefined ? {} : { collection: collection.id }) })
      return { text: found.items.length === 0 ? 'No matching assets.' : clip(`${String(found.total)} match(es):\n${found.items.map(describeAsset).join('\n')}`, MAX_TEXT), assetIds: found.items.map(a => a.id), }
    },
  }))

  function collectionNamed(name: string): { id: string; name: string } {
    const all = core.db.listCollections()
    const found = all.find(c => c.name.toLowerCase() === name.trim().toLowerCase())
    if (found === undefined) throw new Error(`There is no collection "${name}". ${all.length === 0 ? 'There are none yet.' : `Collections: ${all.map(c => `${c.name} (${String(c.count)})`).join(', ')}`}`)
    return found
  }
  function spendText(days: number): string {
    const rows = core.db.spend(Date.now() - Math.min(3650, Math.max(1, days)) * 86_400_000)
    const by = new Map<string, { usd: number; count: number }>()
    for (const r of rows) { const b = by.get(r.provider) ?? { usd: 0, count: 0 }; by.set(r.provider, { usd: b.usd + r.usd, count: b.count + r.count }) }
    const plans = core.db.listJobs({ states: ['succeeded'], since: Date.now() - Math.max(1, days) * 86_400_000, limit: 1000 }).filter(j => j.provider.endsWith('-sub')).length
    const total = [...by.values()].reduce((n, b) => n + b.usd, 0)
    return [`Last ${String(days)} day(s): ${usd(total)} paid.`, ...[...by].map(([p, b]) => `${p}: ${usd(b.usd)} for ${String(b.count)} job(s)`), `On subscriptions, without a price: ${String(plans)} job(s).`].join('\n')
  }

  ctx.tools.register(defineTool({
    name: 'studio_organise',
    description: 'Change the gallery: bring in files, and mark, rate, name, tag, group, delete or restore assets.',
    parameters: {
      assets: { type: 'array', items: { type: 'string' }, description: 'The asset ids to change.' },
      add: { type: 'array', items: { type: 'string' }, description: 'Files to bring into the gallery; the other fields apply to them too.' },
      favourite: { type: 'boolean', description: 'Mark (true) or unmark (false) as favourite.' },
      rating: { type: 'integer', description: '1 to 5 stars, 0 for none.' },
      title: { type: 'string', description: 'A new name; empty for none.' },
      notes: { type: 'string', description: 'Notes; empty for none.' },
      add_tags: { type: 'array', items: { type: 'string' }, description: 'Tags to add.' },
      remove_tags: { type: 'array', items: { type: 'string' }, description: 'Tags to take off.' },
      collection: { type: 'string', description: 'Put into this collection by its name; made if there is none.' },
      remove_from_collection: { type: 'string', description: 'Take out of this collection.' },
      delete: { type: 'boolean', description: 'Delete; for 30 days restore brings it back.' },
      restore: { type: 'boolean', description: 'Bring deleted assets back.' },
    },
    output: RESULT_OUTPUT,
    async execute(args): Promise<V2Result> {
      const ids = [...new Set<string>(args.assets ?? [])]
      if (args.delete === true && args.restore === true) throw new Error('Either delete or restore, not both')
      // Everything is looked at before anything changes.
      for (const id of ids) {
        const a = core.db.getAsset(id)
        if (a === undefined) throw new Error(`Unknown asset ${id}`)
        if (a.deletedAt !== undefined && args.restore !== true) throw new Error(`${id} is deleted; restore it first`)
      }
      const leaving = args.remove_from_collection === undefined ? undefined : collectionNamed(args.remove_from_collection)
      for (const file of args.add ?? []) { const m = HANDED.exec(file); if (m === null) throw new Error(`${file} was not handed over`); ids.push((await keepHanded(m[1]!, [])).id) }
      if (ids.length === 0) throw new Error('Name assets (ids from studio_gallery) or files to add')
      const name = args.collection?.trim().slice(0, 80)
      const orNull = (text: string | undefined, max: number): string | null | undefined => text === undefined ? undefined : text.trim() === '' ? null : text.trim().slice(0, max)
      const title = orNull(args.title, 120); const notes = orNull(args.notes, 4000)
      core.db.transaction(() => {
        let into: string | undefined
        if (name !== undefined && name !== '') {
          into = core.db.listCollections().find(c => c.name.toLowerCase() === name.toLowerCase())?.id
          if (into === undefined) { into = newId(); core.db.createCollection(into, name, Date.now()) }
        }
        for (const id of ids) {
          if (args.restore === true) core.db.setDeleted(id, null)
          core.db.updateAsset(id, {
            ...(args.favourite === undefined ? {} : { favorite: args.favourite }), ...(title === undefined ? {} : { title }), ...(notes === undefined ? {} : { notes }),
            ...(args.rating === undefined ? {} : { rating: args.rating === 0 ? null : Math.min(5, Math.max(1, Math.round(args.rating))) }),
          })
          for (const t of args.add_tags ?? []) if (t.trim() !== '' && t.length <= 40) core.db.addTag(id, t)
          for (const t of args.remove_tags ?? []) core.db.removeTag(id, t)
          if (into !== undefined) core.db.addToCollection(into, id)
          if (leaving !== undefined) core.db.removeFromCollection(leaving.id, id)
          if (args.delete === true) core.db.setDeleted(id, Date.now())
        }
      })
      for (const id of ids) core.assets.changed(id)
      const now = ids.map(id => core.db.getAsset(id)).filter((a): a is AssetRecord => a !== undefined)
      const head = args.delete === true ? `Deleted ${String(ids.length)}; restore brings them back for 30 days.` : args.restore === true ? `Restored ${String(ids.length)}.` : `Changed ${String(ids.length)}.`
      return { text: clip([head, ...now.map(describeAsset)].join('\n'), MAX_TEXT), assetIds: args.delete === true ? [] : ids }
    },
  }))
  void capabilitiesFor; void (0 as unknown as Operation)
}

/** Build the result text and attach produced images to the conversation (videos are referenced by id and path). */
async function finish(env: ToolEnv, job: JobRecord, head: string, exec?: unknown): Promise<V2Result> {
  const assets = job.assetIds.map(id => env.core.db.getAsset(id)).filter((a): a is AssetRecord => a !== undefined)
  const attachments: ImageAttachmentRef[] = []
  const saved = new Map<string, string>(); const saveErrors: string[] = []
  for (const a of assets.slice(0, 4)) {
    if (a.kind === 'image' && env.attachImage !== undefined) {
      const ref = await env.attachImage(a).catch(() => undefined)
      if (ref !== undefined) {
        attachments.push(ref)
        if (env.saveToWorkspace !== undefined && exec !== undefined) {
          const bytes = new Uint8Array(await env.core.blobs.read(a.sha256, a.ext))
          const r: { path?: string; error?: string } = await env.saveToWorkspace(ref, bytes, exec).catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }))
          if (r.path !== undefined) { saved.set(a.id, r.path); env.core.db.updateAsset(a.id, { workspacePath: r.path }) } else if (r.error !== undefined) saveErrors.push(r.error)
        }
      }
    }
  }
  const lines = [head, jobLine(job)]
  for (const a of assets) lines.push(a.kind !== 'image' ? `${a.kind === 'video' ? 'Video' : 'Recording'} ${a.id} saved to the Studio gallery.` : `Image ${a.id} saved to the Studio gallery${saved.has(a.id) ? ` and to the workspace at ${JSON.stringify(saved.get(a.id)!)}` : ''}.`)
  for (const e of saveErrors.slice(0, 1)) lines.push(`Saving to the workspace failed: ${e}`)
  if (job.state === 'needs_attention') lines.push('This needs the user: fix the key, the sign-in or the credits (Studio settings), then retry with studio_job.')
  return { text: clip(lines.join('\n'), MAX_TEXT), jobId: job.id, state: job.state, assetIds: [...job.assetIds], attachments }
}
