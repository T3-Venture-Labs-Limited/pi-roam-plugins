/**
 * xAI (Grok) adapter, for an API key (`xai`) and for the Grok subscription through Pi's sign-in (`grok-sub`): the same service and models.
 *  - Images: POST /images/generations, and /images/edits with up to 5 references as data URLs (sync, base64).
 *  - Video: POST /videos/generations (text, first and last frame, references), /videos/edits and /videos/extensions with the clip as a
 *    data URL; each answers a request id, polled at GET /videos/{id}. The finished file is at a short-lived address on a host of its own.
 *  - Speech: POST /tts answers the audio file itself; GET /tts/voices lists the voices.
 * Wire facts from docs.x.ai and its openapi.json, read 2026-12-22; the model and voice lists were read with a real sign-in that day.
 */
import { AdapterError, type AdapterContext, type AssetRef, type ModelDescriptor, type OperationRequest, type ParamSpec, type PollResult, type ProducedFile, type ProviderAdapter, type SubmitResult, type ValidationIssue } from '../contracts.ts'
import { asArray, asNumber, asRecord, asString, classifyHttp, jsonRequest, toDataUrl } from './http.ts'

export const XAI_BASE = 'https://api.x.ai/v1'
export const XAI_IMAGE_MODEL = 'grok-imagine-image-2.0'
export const SPEECH_MAX = 60_000
const VOICES_TTL_MS = 24 * 3600 * 1000
/** A data URL of a clip travels in the request's body: larger ones are refused here, before anything is sent. */
const CLIP_MAX = 48 * 1024 * 1024
/** One US dollar in the service's ticks. */
const TICKS = 10_000_000_000

export interface XaiOptions {
  id: 'xai' | 'grok-sub'
  /** The key, or this one request's token; throws an AdapterError in words when there is one that can't be had. */
  token(): Promise<string | undefined>
  isConfigured(): Promise<boolean>
  baseUrl?: string
  /** More image model ids (the settings' own). */
  extraImageModels?(): readonly string[]
  fetch?: typeof fetch
  now?: () => number
}

const IMAGE_ASPECTS = ['auto', '1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16', '21:9', '2:1', '1:2'] as const
const VIDEO_ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9'] as const
/** The voices shown until the service's own list was read (its documented ones). */
export const KNOWN_VOICES = ['eve', 'ara', 'leo', 'rex', 'carina', 'luna', 'orion', 'iris', 'altair', 'helios', 'zenith', 'atlas'] as const
/** What the speech is spoken in; `auto` lets the service tell. */
const LANGUAGES = ['auto', 'en', 'nl', 'es-ES', 'es-MX', 'fr', 'de', 'it', 'pt-BR', 'pt-PT', 'pl', 'tr', 'ru', 'ar-EG', 'hi', 'id', 'vi', 'th', 'ja', 'ko', 'zh'] as const

const imageParams: readonly ParamSpec[] = [
  { key: 'aspect_ratio', label: 'Aspect ratio', type: 'enum', values: IMAGE_ASPECTS, default: '1:1' },
  { key: 'resolution', label: 'Resolution', type: 'enum', values: ['1k', '1.5k', '2k'], default: '1k' },
  { key: 'quality', label: 'Quality', type: 'enum', values: ['low', 'medium'], default: 'medium' },
  { key: 'n', label: 'Images', type: 'integer', min: 1, max: 4, default: 1 },
]
const videoParams: readonly ParamSpec[] = [
  { key: 'duration', label: 'Duration (s)', type: 'integer', min: 1, max: 15, default: 6 },
  { key: 'resolution', label: 'Resolution', type: 'enum', values: ['480p', '720p', '1080p'], default: '720p' },
  { key: 'aspect_ratio', label: 'Aspect ratio', type: 'enum', values: VIDEO_ASPECTS, default: '16:9' },
]

export class XaiAdapter implements ProviderAdapter {
  readonly id: 'xai' | 'grok-sub'
  private readonly base: string
  private voices: { at: number; ids: string[] } | undefined
  constructor(private readonly options: XaiOptions) { this.id = options.id; this.base = (options.baseUrl ?? XAI_BASE).replace(/\/+$/, '') }

  isConfigured(): Promise<boolean> { return this.options.isConfigured() }

  private async token(): Promise<string> {
    const token = await this.options.token()
    if (token === undefined) throw new AdapterError('auth', this.id === 'xai' ? 'xAI has no API key. Add XAI_API_KEY in the Studio settings.' : 'Sign in to Grok in the Studio settings, then retry.')
    return token
  }

  async listModels(options: { refresh?: boolean } = {}): Promise<readonly ModelDescriptor[]> {
    const of = (remoteId: string, { pricing, ...rest }: Omit<ModelDescriptor, 'id' | 'provider' | 'remoteId' | 'curated' | 'verifiedAt'>, variant = ''): ModelDescriptor => ({
      id: `${this.id}:${remoteId}${variant}`, provider: this.id, remoteId, curated: true, verifiedAt: '2026-12-22', ...rest,
      // Included in the plan: no price, so no estimate and no cost in the spend list.
      ...(this.id === 'grok-sub' || pricing === undefined ? {} : { pricing }),
    })
    const image = (remoteId: string, label: string): ModelDescriptor => of(remoteId, { label, tier: 'quality', async: 'sync', capabilities: ['t2i', 'i2i'], inputs: { images: { max: 5, roles: ['ref', 'source'] } }, params: imageParams, pricing: { unit: 'image', usd: 0.06, note: '1k; 2k ≈ $0.08, low quality from $0.04' } })
    const extra = (this.options.extraImageModels?.() ?? []).filter(m => /^[\w.-]+$/.test(m) && m !== XAI_IMAGE_MODEL)
    return [
      image(XAI_IMAGE_MODEL, 'Grok Imagine 2.0'),
      ...extra.map(m => ({ ...image(m, m), curated: false })),
      of('grok-imagine-video-1.5', { label: 'Grok Video 1.5', tier: 'quality', async: 'job', capabilities: ['t2v', 'i2v', 'first-last-frame'], inputs: { images: { max: 14, roles: ['first', 'last', 'ref'] } }, limits: { maxDurationS: 15 }, params: videoParams, pricing: { unit: 'second', usd: 0.08, note: 'from $0.08 a second; higher resolutions cost more' } }),
      of('grok-imagine-video-1.5-lite', { label: 'Grok Video 1.5 Lite', tier: 'draft', async: 'job', capabilities: ['t2v', 'i2v'], inputs: { images: { max: 1, roles: ['first'] } }, limits: { maxDurationS: 15 }, params: videoParams, pricing: { unit: 'second', usd: 0.02, note: 'from $0.02 a second; higher resolutions cost more' } }),
      of('grok-imagine-video', { label: 'Grok Video Edit', tier: 'value', async: 'job', capabilities: ['v2v'], inputs: { video: { max: 1 } }, limits: { maxInputMB: 48 }, params: [] }, '/edit'),
      of('grok-imagine-video', { label: 'Grok Video Extend', tier: 'value', async: 'job', capabilities: ['extend'], inputs: { video: { max: 1 } }, limits: { maxInputMB: 48 }, params: [{ key: 'duration', label: 'Seconds to add', type: 'integer', min: 2, max: 10, default: 6 }] }, '/extend'),
      of('tts', { label: 'Grok Voice', tier: 'quality', async: 'sync', capabilities: ['tts'], inputs: {}, params: await this.speechParams(options.refresh === true) }),
    ]
  }

  private async speechParams(refresh: boolean): Promise<ParamSpec[]> {
    const voices = await this.voiceIds(refresh)
    return [
      { key: 'voice', label: 'Voice', type: 'enum', values: voices, default: voices.includes('eve') ? 'eve' : voices[0]! },
      { key: 'language', label: 'Language', type: 'enum', values: LANGUAGES, default: 'auto' },
      { key: 'speed', label: 'Speed', type: 'number', min: 0.7, max: 1.5, step: 0.05, default: 1 },
      { key: 'format', label: 'File', type: 'enum', values: ['mp3', 'wav'], default: 'mp3' },
    ]
  }

  /** The service's voices, read once a day; its documented ones while it doesn't answer. */
  private async voiceIds(refresh: boolean): Promise<readonly string[]> {
    const now = (this.options.now ?? Date.now)()
    if (this.voices !== undefined && !refresh && now - this.voices.at < VOICES_TTL_MS) return this.voices.ids
    if (!(await this.isConfigured().catch(() => false))) return KNOWN_VOICES
    try {
      const token = await this.token()
      const { json } = await jsonRequest(this.options.fetch ?? fetch, `${this.base}/tts/voices`, { method: 'GET', headers: headersOf(token), signal: AbortSignal.timeout(8000), secrets: [token] })
      const ids = asArray(asRecord(json).voices).map(v => asString(asRecord(v).voice_id)).filter((v): v is string => v !== undefined && /^[\w-]{1,60}$/.test(v))
      if (ids.length === 0) return KNOWN_VOICES
      this.voices = { at: now, ids }
      return ids
    } catch { return this.voices?.ids ?? KNOWN_VOICES }
  }

  validate(request: OperationRequest, model: ModelDescriptor): ValidationIssue[] {
    const issues: ValidationIssue[] = []
    const add = (path: string, message: string): void => { issues.push({ path, message }) }
    const prompt = (request.prompt ?? '').trim()
    const { inputs } = request
    if (model.capabilities.includes('tts')) {
      if (prompt === '') add('prompt', 'Type the text to speak')
      if (prompt.length > SPEECH_MAX) add('prompt', `The text has ${String(prompt.length)} characters; one recording takes at most ${String(SPEECH_MAX)}`)
      return issues
    }
    const refs = (inputs.source === undefined ? 0 : 1) + (inputs.references?.length ?? 0)
    if (model.capabilities.includes('t2i')) { if (prompt === '') add('prompt', 'Describe the picture'); if (refs > 5) add('inputs', 'Grok takes at most 5 pictures at once'); return issues }
    if (model.capabilities.includes('t2v')) {
      if (prompt === '' && firstOf(request) === undefined) add('prompt', 'Describe the shot')
      if ((inputs.references?.length ?? 0) > 14) add('inputs', 'Grok takes at most 14 reference pictures')
      if (model.remoteId.endsWith('-lite') && (inputs.references?.length ?? 0) > 0) add('inputs', 'Grok Video 1.5 Lite takes a first frame, but no reference pictures')
      return issues
    }
    if (clipOf(request) === undefined) add('inputs.video', 'Pick the clip to change')
    if (prompt === '') add('prompt', request.op === 'extend' ? 'Describe what happens next' : 'Describe the change')
    return issues
  }

  estimate(request: OperationRequest, model: ModelDescriptor): { usd?: number } | undefined {
    if (this.id === 'grok-sub') return undefined
    if (model.capabilities.includes('tts')) return { usd: Math.round((request.prompt ?? '').length * 0.15) / 10_000 }
    return undefined
  }

  async submit(request: OperationRequest, model: ModelDescriptor, context: AdapterContext): Promise<SubmitResult> {
    const token = await this.token()
    if (model.capabilities.includes('tts')) return this.speak(request, context, token)
    if (model.capabilities.includes('t2i')) return this.paint(request, model, context, token)
    return this.film(request, model, context, token)
  }

  // ------------------------------------------------------------------------------------------------ images
  private async paint(request: OperationRequest, model: ModelDescriptor, context: AdapterContext, token: string): Promise<SubmitResult> {
    const refs = [...(request.inputs.source === undefined ? [] : [request.inputs.source]), ...(request.inputs.references ?? [])]
    const images = await Promise.all(refs.map(async ref => ({ type: 'image_url', url: await dataUrl(context, ref) })))
    const p = request.params
    const body = {
      model: model.remoteId, prompt: request.prompt ?? '', response_format: 'b64_json',
      ...(images.length === 0 ? {} : images.length === 1 ? { image: images[0] } : { images }),
      // One source keeps its own shape: the service refuses a ratio beside it.
      ...(images.length !== 1 && typeof p.aspect_ratio === 'string' ? { aspect_ratio: p.aspect_ratio } : {}),
      ...(typeof p.resolution === 'string' ? { resolution: p.resolution } : {}), ...(typeof p.quality === 'string' ? { quality: p.quality } : {}),
      ...(typeof p.n === 'number' && p.n > 1 ? { n: p.n } : {}),
    }
    const json = await this.ask(context, token, images.length === 0 ? '/images/generations' : '/images/edits', body)
    const outputs = asArray(asRecord(json).data).flatMap((item): ProducedFile[] => {
      const row = asRecord(item); const b64 = asString(row.b64_json)
      return b64 === undefined ? [] : [{ bytes: new Uint8Array(Buffer.from(b64, 'base64')), mediaType: asString(row.mime_type) ?? 'image/jpeg' }]
    })
    if (outputs.length === 0) throw new AdapterError('moderation', 'Grok made no picture for this prompt. Its rules may forbid it; try other words.')
    return { kind: 'done', outputs, ...this.cost(json) }
  }

  // ------------------------------------------------------------------------------------------------ video
  private async film(request: OperationRequest, model: ModelDescriptor, context: AdapterContext, token: string): Promise<SubmitResult> {
    const p = request.params
    const body: Record<string, unknown> = { model: model.remoteId, ...((request.prompt ?? '').trim() === '' ? {} : { prompt: request.prompt }) }
    let path = '/videos/generations'
    if (model.capabilities.includes('t2v')) {
      const first = firstOf(request); const last = request.inputs.lastFrame; const refs = request.inputs.references ?? []
      if (first !== undefined) body.image = { url: await dataUrl(context, first) }
      if (last !== undefined) body.last_frame = { url: await dataUrl(context, last) }
      if (refs.length > 0) body.reference_images = await Promise.all(refs.map(async ref => ({ url: await dataUrl(context, ref) })))
      if (typeof p.duration === 'number') body.duration = p.duration
      if (typeof p.resolution === 'string') body.resolution = p.resolution
      // A clip from one picture has that picture's shape.
      if (typeof p.aspect_ratio === 'string' && (first === undefined || last !== undefined || refs.length > 0)) body.aspect_ratio = p.aspect_ratio
    } else {
      const clip = await context.readInput(clipOf(request)!)
      if (clip.mediaType !== 'video/mp4') throw new AdapterError('invalid', 'Grok changes MP4 clips only')
      if (clip.bytes.byteLength > CLIP_MAX) throw new AdapterError('invalid', 'The clip is larger than 48 MB; use a shorter or smaller one')
      body.video = { url: toDataUrl(clip.bytes, clip.mediaType) }
      path = request.op === 'extend' ? '/videos/extensions' : '/videos/edits'
      if (request.op === 'extend' && typeof p.duration === 'number') body.duration = p.duration
    }
    const id = asString(asRecord(await this.ask(context, token, path, body)).request_id)
    if (id === undefined) throw new AdapterError('invalid', 'Grok did not return a video job id')
    return { kind: 'remote', remote: { id }, pollAfterMs: 5000 }
  }

  async poll(remote: Readonly<Record<string, unknown>>, _model: ModelDescriptor, context: AdapterContext): Promise<PollResult> {
    const id = String(remote.id ?? '')
    if (!/^[\w-]{1,100}$/.test(id)) throw new AdapterError('invalid', 'Invalid Grok video job id')
    const token = await this.token()
    const root = asRecord(await this.ask(context, token, `/videos/${id}`))
    const video = asRecord(root.video); const status = asString(root.status)
    if (status === 'done') {
      const url = asString(video.url)
      if (url === undefined) return { state: 'failed', error: new AdapterError('moderation', 'Grok withheld this video: it breaks its rules. Try other words.') }
      // The file's host is another one: the token stays home.
      return { state: 'done', outputs: [{ url, mediaType: 'video/mp4' }], ...this.cost(root) }
    }
    if (status === 'failed' || status === 'expired') {
      const error = asRecord(root.error); const message = asString(error.message) ?? asString(root.error) ?? `the video ${status}`
      return { state: 'failed', error: new AdapterError(/moderat|safety|policy|permission_denied/i.test(`${String(error.code ?? '')} ${message}`) ? 'moderation' : 'unknown', `Grok: ${message}`.slice(0, 300)) }
    }
    const progress = asNumber(root.progress)
    return { state: 'running', message: 'Rendering', pollAfterMs: 5000, ...(progress === undefined ? {} : { progress: Math.min(1, Math.max(0, progress / 100)) }) }
  }

  // ------------------------------------------------------------------------------------------------ speech
  private async speak(request: OperationRequest, context: AdapterContext, token: string): Promise<SubmitResult> {
    const p = request.params; const codec = p.format === 'wav' ? 'wav' : 'mp3'
    const body = {
      text: request.prompt ?? '', voice_id: typeof p.voice === 'string' ? p.voice : 'eve', language: typeof p.language === 'string' ? p.language : 'auto',
      output_format: { codec, sample_rate: 44_100, ...(codec === 'mp3' ? { bit_rate: 128_000 } : {}) },
      ...(typeof p.speed === 'number' && p.speed !== 1 ? { speed: p.speed } : {}),
    }
    let response: Response
    try { response = await context.fetch(`${this.base}/tts`, { method: 'POST', redirect: 'error', headers: headersOf(token), body: JSON.stringify(body), signal: context.signal }) } catch (error) {
      if (context.signal.aborted) throw error
      throw new AdapterError('unavailable', 'Network error calling Grok', { cause: error })
    }
    if (!response.ok) throw this.refused(classifyHttp(response.status, await response.text(), [token]))
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength === 0) throw new AdapterError('invalid', 'Grok returned an empty recording')
    const usd = this.estimate(request, { capabilities: ['tts'] } as unknown as ModelDescriptor)?.usd
    return { kind: 'done', outputs: [{ bytes, mediaType: codec === 'wav' ? 'audio/wav' : 'audio/mpeg' }], ...(usd === undefined ? {} : { cost: { usd, source: 'estimate' as const } }) }
  }

  // ------------------------------------------------------------------------------------------------ calls
  private async ask(context: AdapterContext, token: string, path: string, body?: unknown): Promise<unknown> {
    try {
      return (await jsonRequest(context.fetch, `${this.base}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: headersOf(token), signal: context.signal, secrets: [token], ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json
    } catch (error) { throw error instanceof AdapterError ? this.refused(error) : error }
  }

  /** The service's refusal in words a person can act on: a used-up plan is not a wrong key, and a plan's sign-in has no key at all. */
  private refused(error: AdapterError): AdapterError {
    const used = /credit|spending|usage limit|allowance|quota|exhausted|billing/i.test(error.message)
    const again = { ...(error.status === undefined ? {} : { status: error.status }), cause: error }
    if (error.kind === 'auth' && used) error = new AdapterError('quota', error.message, again)
    if (this.id !== 'grok-sub') return error
    if (error.kind === 'quota' && !used && error.status === 429) return new AdapterError('quota', 'Grok is asked too often just now. Wait a minute, then retry.', { ...again, retryable: true })
    if (error.kind === 'quota') return new AdapterError('quota', `Your Grok plan's allowance is used up. Nothing was charged. Retry when it starts again, or pick another model. (${error.message})`, again)
    if (error.kind === 'auth') return new AdapterError('auth', `Grok refused your sign-in. Your plan may not cover this, or you need to sign in again in the Studio settings. (${error.message})`, again)
    return error
  }

  /** What a key was charged; a plan's request costs nothing by itself. */
  private cost(json: unknown): { cost?: { usd: number; source: 'provider' } } {
    const ticks = asNumber(asRecord(asRecord(json).usage).cost_in_usd_ticks)
    return this.id === 'grok-sub' || ticks === undefined ? {} : { cost: { usd: Math.round((ticks / TICKS) * 10_000) / 10_000, source: 'provider' } }
  }
}

const headersOf = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, audio/*' })
const firstOf = (request: OperationRequest): AssetRef | undefined => request.inputs.firstFrame ?? (request.op === 'animate' ? request.inputs.source : undefined)
const clipOf = (request: OperationRequest): AssetRef | undefined => request.inputs.video ?? request.inputs.source
async function dataUrl(context: AdapterContext, ref: AssetRef): Promise<string> { const file = await context.readInput(ref); return toDataUrl(file.bytes, file.mediaType) }
