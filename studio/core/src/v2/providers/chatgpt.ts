/**
 * ChatGPT subscription adapter (`chatgpt-sub`), through Pi's "ChatGPT Plus/Pro" sign-in: pictures and edits, nothing else. The address is the
 * one OpenAI's Codex uses for its own image tool; it is no documented API, so it is kept apart and can be taken out alone. Wire shape from
 * ohmydsh's subscription channel, which made pictures over it in November and December 2026; read again 2026-12-22, not called from here yet.
 * The Free plan has no pictures there: the server facet then reports the sign-in as not usable (sign-ins.ts), and nothing is offered.
 */
import { AdapterError, type AdapterContext, type ModelDescriptor, type OperationRequest, type ParamSpec, type ProducedFile, type ProviderAdapter, type SubmitResult, type ValidationIssue } from '../contracts.ts'
import { asArray, asRecord, asString, jsonRequest, toDataUrl } from './http.ts'

export const CHATGPT_BASE = 'https://chatgpt.com/backend-api/codex'
export const CHATGPT_IMAGE_MODEL = 'gpt-image-2.6-flare'

export interface ChatGptOptions {
  token(): Promise<{ token: string; account?: string }>
  isConfigured(): Promise<boolean>
  baseUrl?: string
}

/** Each ratio's size in pixels: the service takes sizes, both sides multiples of 16. */
const SIZES: Readonly<Record<string, string>> = { '1:1': '1024x1024', '3:2': '1536x1024', '2:3': '1024x1536', '4:3': '1344x1008', '3:4': '1008x1344', '16:9': '1536x864', '9:16': '864x1536' }
const PARAMS: readonly ParamSpec[] = [
  { key: 'aspect_ratio', label: 'Aspect ratio', type: 'enum', values: ['auto', ...Object.keys(SIZES)], default: '1:1' },
  { key: 'quality', label: 'Quality', type: 'enum', values: ['auto', 'low', 'medium', 'high'], default: 'auto' },
]

export class ChatGptAdapter implements ProviderAdapter {
  readonly id = 'chatgpt-sub' as const
  private readonly base: string
  constructor(private readonly options: ChatGptOptions) { this.base = options.baseUrl ?? CHATGPT_BASE }

  isConfigured(): Promise<boolean> { return this.options.isConfigured() }

  async listModels(): Promise<readonly ModelDescriptor[]> {
    return [{
      id: `${this.id}:${CHATGPT_IMAGE_MODEL}`, provider: this.id, remoteId: CHATGPT_IMAGE_MODEL, label: 'ChatGPT Images 2.6', tier: 'quality', verifiedAt: '2026-12-22', async: 'sync', curated: true,
      capabilities: ['t2i', 'i2i'], inputs: { images: { max: 5, roles: ['ref', 'source'] } }, params: PARAMS,
    }]
  }

  validate(request: OperationRequest): ValidationIssue[] {
    const refs = (request.inputs.source === undefined ? 0 : 1) + (request.inputs.references?.length ?? 0)
    return [...((request.prompt ?? '').trim() === '' ? [{ path: 'prompt', message: 'Describe the picture' }] : []), ...(refs > 5 ? [{ path: 'inputs', message: 'ChatGPT takes at most 5 pictures at once' }] : [])]
  }

  async submit(request: OperationRequest, model: ModelDescriptor, context: AdapterContext): Promise<SubmitResult> {
    const { token, account } = await this.options.token()
    const refs = [...(request.inputs.source === undefined ? [] : [request.inputs.source]), ...(request.inputs.references ?? [])]
    const images = await Promise.all(refs.map(async ref => { const file = await context.readInput(ref); return { image_url: toDataUrl(file.bytes, file.mediaType) } }))
    const ratio = typeof request.params.aspect_ratio === 'string' ? request.params.aspect_ratio : 'auto'
    const size = SIZES[ratio]; const quality = request.params.quality
    const body = {
      model: model.remoteId, prompt: request.prompt ?? '', ...(images.length === 0 ? {} : { images }),
      ...(size === undefined ? {} : { size }), ...(typeof quality === 'string' && quality !== 'auto' ? { quality } : {}),
    }
    let json: unknown
    try {
      ({ json } = await jsonRequest(context.fetch, `${this.base}/images/${images.length === 0 ? 'generations' : 'edits'}`, {
        method: 'POST', signal: context.signal, secrets: [token, ...(account === undefined ? [] : [account])], body: JSON.stringify(body),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json', originator: 'pi', ...(account === undefined ? {} : { 'chatgpt-account-id': account }) },
      }))
    } catch (error) { throw error instanceof AdapterError ? refused(error) : error }
    const outputs = asArray(asRecord(json).data).flatMap((item): ProducedFile[] => {
      const b64 = asString(asRecord(item).b64_json)
      return b64 === undefined ? [] : [{ bytes: new Uint8Array(Buffer.from(b64, 'base64')), mediaType: 'image/png' }]
    })
    if (outputs.length === 0) throw new AdapterError('moderation', 'ChatGPT made no picture for this prompt. Its rules may forbid it; try other words.')
    return { kind: 'done', outputs }
  }
}

function refused(error: AdapterError): AdapterError {
  const again = { ...(error.status === undefined ? {} : { status: error.status }), cause: error }
  if (error.status === 404 || error.status === 410 || error.status === 405) return new AdapterError('unsupported', `ChatGPT no longer takes pictures this way. Pick another model. (${error.message})`, again)
  if (error.kind === 'quota') return new AdapterError('quota', `Your ChatGPT plan's limit is reached. Nothing was charged. Retry when it starts again, or pick another model. (${error.message})`, again)
  if (error.kind === 'auth') return new AdapterError('auth', `ChatGPT refused your sign-in. Pictures need Plus or higher; else sign in again in the Studio settings. (${error.message})`, again)
  return error
}
