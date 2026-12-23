/** The Grok (key and subscription) and ChatGPT adapters against made-up answers in the documented shapes: what is sent, and how a refusal reads. */
import { describe, expect, it } from 'vitest'
import type { AdapterContext, OperationRequest } from '../../src/v2/contracts.ts'
import { ChatGptAdapter } from '../../src/v2/providers/chatgpt.ts'
import { KNOWN_VOICES, XaiAdapter } from '../../src/v2/providers/xai.ts'

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgo=', 'base64'))
const TOKEN = 'tok-very-secret'
interface Call { url: string; body: any; headers: Record<string, string> }
function world(route: (call: Call) => Response, media = 'image/png') {
  const calls: Call[] = []
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => { const call = { url: String(url), body: init?.body === undefined ? undefined : JSON.parse(String(init.body)), headers: init?.headers as Record<string, string> }; calls.push(call); return route(call) }) as typeof fetch
  const context: AdapterContext = { signal: new AbortController().signal, fetch: fetchFn, readInput: async () => ({ bytes: PNG, mediaType: media }) }
  const xai = (id: 'xai' | 'grok-sub') => new XaiAdapter({ id, token: async () => TOKEN, isConfigured: async () => true, fetch: fetchFn })
  return { calls, context, xai, chatgpt: new ChatGptAdapter({ token: async () => ({ token: TOKEN, account: 'acc-1' }), isConfigured: async () => true }) }
}
const req = (patch: Partial<OperationRequest>): OperationRequest => ({ op: 'generate', modelId: '', inputs: {}, params: {}, prompt: 'a kite', ...patch })
const image = (usage?: object): Response => Response.json({ data: [{ b64_json: 'iVBORw0KGgo=', mime_type: 'image/png' }], ...(usage === undefined ? {} : { usage }) })
const refusal = (status: number, message: string) => (): Response => Response.json({ error: { message } }, { status })
const pick = async (a: XaiAdapter, end: string) => (await a.listModels()).find(m => m.id.endsWith(end))!

describe('Grok', () => {
  it('sends one source without a ratio, several with theirs, and books what a key was charged but nothing for a plan', async () => {
    const w = world(() => image({ cost_in_usd_ticks: 600_000_000 }))
    const key = w.xai('xai'); const model = await pick(key, 'grok-imagine-image-2.0')
    const one = await key.submit(req({ op: 'edit', inputs: { source: { assetId: 'a' } }, params: { aspect_ratio: '16:9', quality: 'low', n: 2 } }), model, w.context)
    expect(one).toMatchObject({ kind: 'done', cost: { usd: 0.06, source: 'provider' } })
    const [first] = w.calls.filter(c => c.url.endsWith('/images/edits'))
    expect(first!.body).toMatchObject({ image: { type: 'image_url' }, quality: 'low', n: 2 }); expect(first!.body.aspect_ratio).toBeUndefined()
    const plan = w.xai('grok-sub'); const included = await pick(plan, 'grok-imagine-image-2.0')
    expect(included.pricing).toBeUndefined()
    expect(await plan.submit(req({ inputs: { references: [{ assetId: 'a' }, { assetId: 'b' }] }, params: { aspect_ratio: '16:9' } }), included, w.context)).not.toHaveProperty('cost')
    expect(w.calls.at(-1)!.body).toMatchObject({ aspect_ratio: '16:9' }); expect(w.calls.at(-1)!.body.images).toHaveLength(2)
  })

  it.each([
    [403, 'Your team has used all available credits', 'quota', /plan's allowance is used up\. Nothing was charged/],
    [429, 'Too many requests', 'quota', /asked too often/],
    [401, `bad token ${TOKEN}`, 'auth', /refused your sign-in/],
    [400, 'Rejected by content moderation', 'moderation', /moderation/],
  ])('says what a refusal %i means for a plan, and never repeats the token', async (status, message, kind, words) => {
    const w = world(refusal(status, message)); const a = w.xai('grok-sub'); const model = await pick(a, 'grok-imagine-image-2.0')
    const error = await a.submit(req({}), model, w.context).then(() => undefined, (e: Error & { kind: string }) => e)
    expect(error!.kind).toBe(kind); expect(error!.message).toMatch(words); expect(error!.message).not.toContain(TOKEN)
  })

  it('reads a clip\'s end: running, done, withheld, failed', async () => {
    let answer: object = { status: 'pending', progress: 40 }
    const w = world(() => Response.json(answer)); const a = w.xai('grok-sub'); const model = await pick(a, 'video-1.5')
    expect(await a.poll({ id: 'r1' }, model, w.context)).toMatchObject({ state: 'running', progress: 0.4 })
    answer = { status: 'done', video: { url: 'https://vidgen.x.ai/a.mp4', duration: 6 } }
    expect(await a.poll({ id: 'r1' }, model, w.context)).toEqual({ state: 'done', outputs: [{ url: 'https://vidgen.x.ai/a.mp4', mediaType: 'video/mp4' }] })
    answer = { status: 'done', video: { duration: 6, respect_moderation: false } }
    expect(await a.poll({ id: 'r1' }, model, w.context)).toMatchObject({ state: 'failed', error: { kind: 'moderation' } })
    answer = { status: 'failed', error: { code: 'internal_error', message: 'it broke' } }
    expect(await a.poll({ id: 'r1' }, model, w.context)).toMatchObject({ state: 'failed', error: { kind: 'unknown', message: 'Grok: it broke' } })
    await expect(a.poll({ id: '../x' }, model, w.context)).rejects.toThrow('Invalid')
  })

  it('refuses before anything is sent: too many pictures, no words, a clip that is no MP4', async () => {
    const w = world(() => image(), 'video/webm'); const a = w.xai('grok-sub')
    const many = Array.from({ length: 6 }, (_, i) => ({ assetId: `asset${String(i)}` }))
    expect(a.validate(req({ inputs: { references: many } }), await pick(a, 'grok-imagine-image-2.0'))).toHaveLength(1)
    expect(a.validate(req({ inputs: { references: many } }), await pick(a, '-lite'))).toHaveLength(1)
    expect(a.validate(req({ op: 'speak', prompt: ' ' }), await pick(a, ':tts'))).toHaveLength(1)
    await expect(a.submit(req({ op: 'extend', inputs: { video: { assetId: 'a' } } }), await pick(a, '/extend'), w.context)).rejects.toThrow('MP4')
    expect(w.calls.filter(c => !c.url.endsWith('/tts/voices'))).toEqual([])
  })

  it('knows voices while the service doesn\'t answer, and prices speech for a key only', async () => {
    const w = world(refusal(500, 'down'))
    expect((await pick(w.xai('grok-sub'), ':tts')).params[0]).toMatchObject({ key: 'voice', values: KNOWN_VOICES, default: 'eve' })
    const model = await pick(w.xai('xai'), ':tts'); const speak = req({ op: 'speak', prompt: 'x'.repeat(2000) })
    expect(w.xai('xai').estimate(speak, model)).toEqual({ usd: 0.03 })
    expect(w.xai('grok-sub').estimate(speak, model)).toBeUndefined()
  })
})

describe('ChatGPT', () => {
  it('asks for a size by the ratio, names the account beside the token, and says who asks', async () => {
    const w = world(() => image()); const [model] = await w.chatgpt.listModels()
    await w.chatgpt.submit(req({ params: { aspect_ratio: '16:9', quality: 'auto' } }), model!, w.context)
    expect(w.calls[0]).toMatchObject({ url: 'https://chatgpt.com/backend-api/codex/images/generations', body: { model: 'gpt-image-2.6-flare', prompt: 'a kite', size: '1536x864' }, headers: { 'chatgpt-account-id': 'acc-1', originator: 'pi' } })
    expect(w.calls[0]!.body.quality).toBeUndefined()
  })

  it.each([[429, 'usage_limit_reached', /limit is reached\. Nothing was charged/], [403, 'forbidden', /need Plus or higher/], [404, 'Not Found', /no longer takes pictures/]])('says what a refusal %i means', async (status, message, words) => {
    const w = world(refusal(status, message)); const [model] = await w.chatgpt.listModels()
    await expect(w.chatgpt.submit(req({}), model!, w.context)).rejects.toThrow(words)
  })
})
