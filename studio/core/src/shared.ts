/** Values shared by the Host and browser Bundle faces. */
import type { ImageAttachmentRef, ImageMediaType } from './host-types.ts'

/** Supported providers. */
export const IMAGE_PROVIDERS = ['google', 'openai', 'openai-compat', 'xai', 'comfyui', 'grok-sub', 'chatgpt-sub'] as const
export type ImageProvider = typeof IMAGE_PROVIDERS[number]

/**
 * Providers that generate through a logged-in subscription account instead
 * of an API key. They use no credential reference and never join the
 * cloud/BYOK sets.
 */
export const SUBSCRIPTION_PROVIDERS = ['grok-sub', 'chatgpt-sub'] as const
export type SubscriptionProvider = typeof SUBSCRIPTION_PROVIDERS[number]

/** True when the provider generates through a logged-in subscription account. */
export function isSubscriptionProvider(provider: ImageProvider): provider is SubscriptionProvider {
  return (SUBSCRIPTION_PROVIDERS as readonly string[]).includes(provider)
}

/** Providers supported by the first browser workbench release. */
export const CLOUD_IMAGE_PROVIDERS = ['google', 'openai', 'openai-compat', 'xai'] as const
export type CloudImageProvider = typeof CLOUD_IMAGE_PROVIDERS[number]

/** Normalize the relay model list while keeping the legacy default model selectable. */
export function resolveOpenAICompatModels(config: {
  openaiCompatModel?: string
  openaiCompatModels?: readonly string[]
}): string[] {
  const defaultModel = config.openaiCompatModel?.trim() ?? ''
  const models = [...new Set((config.openaiCompatModels ?? []).map(model => model.trim()).filter(Boolean))]
  if (defaultModel.length > 0 && !models.includes(defaultModel)) models.unshift(defaultModel)
  return models
}

export const DEFAULT_OPENAI_COMPAT_CHANNEL_ID = 'default'

export interface OpenAICompatChannel {
  id: string
  label: string
  keyRef: string
  baseURL: string
  model: string
  models?: string[]
  editModel?: string
  quality?: string
  qualityOptions?: string[]
  extraBody?: Record<string, unknown>
  editSizeMode?: 'auto' | 'selected'
  editFormat?: 'multipart' | 'jsonImageUrlArray' | 'formReferenceImages' | 'siliconflowJson'
  editExtra?: Record<string, unknown>
  sizes?: Record<string, Record<string, string>>
}

export interface OpenAICompatChannelSource {
  openaiCompatLabel?: string
  openaiCompatBaseURL?: string
  openaiCompatModel?: string
  openaiCompatModels?: readonly string[]
  openaiCompatEditModel?: string
  openaiCompatQuality?: string
  openaiCompatQualityOptions?: readonly string[]
  openaiCompatExtraBody?: Record<string, unknown>
  openaiCompatEditSizeMode?: 'auto' | 'selected'
  openaiCompatEditFormat?: 'multipart' | 'jsonImageUrlArray' | 'formReferenceImages' | 'siliconflowJson'
  openaiCompatEditExtra?: Record<string, unknown>
  openaiCompatSizes?: Record<string, Record<string, string>>
  openaiCompatChannels?: readonly OpenAICompatChannel[]
  openaiCompatActiveChannel?: string
}

export function openAICompatKeyRef(channelId: string): string {
  return channelId === DEFAULT_OPENAI_COMPAT_CHANNEL_ID
    ? OPENAI_COMPAT_API_KEY_ENV
    : `${OPENAI_COMPAT_API_KEY_ENV}_${channelId.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`
}

/** The legacy flat fields remain the first channel; additional entries are fully independent. */
export function resolveOpenAICompatChannels(source: OpenAICompatChannelSource): OpenAICompatChannel[] {
  const legacy: OpenAICompatChannel = {
    id: DEFAULT_OPENAI_COMPAT_CHANNEL_ID,
    label: source.openaiCompatLabel?.trim() || 'OpenAI-compatible',
    keyRef: OPENAI_COMPAT_API_KEY_ENV,
    baseURL: source.openaiCompatBaseURL ?? '',
    model: source.openaiCompatModel ?? '',
    models: [...source.openaiCompatModels ?? []],
    editModel: source.openaiCompatEditModel ?? '',
    quality: source.openaiCompatQuality ?? '',
    qualityOptions: [...source.openaiCompatQualityOptions ?? []],
    extraBody: source.openaiCompatExtraBody ?? {},
    editSizeMode: source.openaiCompatEditSizeMode ?? 'auto',
    editFormat: source.openaiCompatEditFormat ?? 'multipart',
    editExtra: source.openaiCompatEditExtra ?? {},
    sizes: source.openaiCompatSizes ?? {},
  }
  const channels = [legacy]
  const seen = new Set([legacy.id])
  for (const [index, entry] of (source.openaiCompatChannels ?? []).entries()) {
    const id = typeof entry?.id === 'string' ? entry.id.trim() : ''
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) || seen.has(id)) continue
    seen.add(id)
    const storedKeyRef = typeof entry.keyRef === 'string' ? entry.keyRef.trim() : ''
    channels.push({
      id,
      label: typeof entry.label === 'string' && entry.label.trim().length > 0 ? entry.label.trim() : `OpenAI-compatible ${index + 2}`,
      keyRef: /^STUDIO_OPENAI_COMPAT_KEY_[A-Z0-9_]+$/.test(storedKeyRef) ? storedKeyRef : openAICompatKeyRef(id),
      baseURL: typeof entry.baseURL === 'string' ? entry.baseURL : '',
      model: typeof entry.model === 'string' ? entry.model : '',
      models: Array.isArray(entry.models) ? entry.models.filter((model): model is string => typeof model === 'string') : [],
      editModel: typeof entry.editModel === 'string' ? entry.editModel : '',
      quality: typeof entry.quality === 'string' ? entry.quality : '',
      qualityOptions: Array.isArray(entry.qualityOptions) ? entry.qualityOptions.filter((quality): quality is string => typeof quality === 'string') : [],
      extraBody: entry.extraBody ?? {},
      editSizeMode: entry.editSizeMode === 'selected' ? 'selected' : 'auto',
      editFormat: entry.editFormat ?? 'multipart',
      editExtra: entry.editExtra ?? {},
      sizes: entry.sizes ?? {},
    })
  }
  return channels
}

export function resolveOpenAICompatChannel(source: OpenAICompatChannelSource, channelId?: string): OpenAICompatChannel {
  const channels = resolveOpenAICompatChannels(source)
  const explicit = channelId?.trim() ?? ''
  if (explicit.length > 0) {
    const selected = channels.find(channel => channel.id === explicit)
    if (selected === undefined) throw new Error(`Unknown OpenAI-compatible channel "${explicit}". Available channels: ${channels.map(channel => channel.id).join(', ')}.`)
    return selected
  }
  const active = source.openaiCompatActiveChannel?.trim() ?? ''
  return channels.find(channel => channel.id === active) ?? channels[0]!
}

/**
 * Providers the browser workbench can drive: the BYOK cloud set plus the
 * logged-in subscription channels. ComfyUI stays out; it has its own workflow
 * pipeline and no shared request shape.
 */
export const STUDIO_PROVIDERS = [...CLOUD_IMAGE_PROVIDERS, ...SUBSCRIPTION_PROVIDERS] as const
export type StudioProvider = CloudImageProvider | SubscriptionProvider

export function studioTargetKey(provider: StudioProvider, channel?: string): string {
  return channel === undefined ? provider : `${provider}:${channel}`
}

/** True when the provider is selectable in the browser workbench. */
export function isStudioProvider(provider: ImageProvider): provider is StudioProvider {
  return (STUDIO_PROVIDERS as readonly string[]).includes(provider)
}

/** Default timeout for API-key cloud generation in the browser workbench. */
export const DEFAULT_CLOUD_TIMEOUT_MS = 150_000

/** Timeout for one subscription image call, shared by the tool path and the
 * studio route so neither drifts from the other. */
export const SUBSCRIPTION_TIMEOUT_MS = 300_000

/** The cloud timeout for a request: the configured value, else the default. */
export function cloudTimeoutFor(configuredMs: number | undefined): number {
  return configuredMs ?? DEFAULT_CLOUD_TIMEOUT_MS
}

/**
 * Credential references resolved through the DSH Credentials service (BYOK).
 * These are POSIX-style reference names, not environment variables: the host
 * layers the process environment and its managed store behind them, so a name
 * like OPENAI_API_KEY is shared with any other plugin resolving the same ref.
 */
export const GOOGLE_API_KEY_ENV = 'GEMINI_API_KEY'
/** OpenAI Platform credential reference. */
export const OPENAI_API_KEY_ENV = 'OPENAI_API_KEY'
/**
 * OpenAI-compatible relay credential reference. Deliberately distinct from
 * OPENAI_API_KEY so an official key and a relay key can coexist without
 * overwriting each other.
 */
export const OPENAI_COMPAT_API_KEY_ENV = 'STUDIO_OPENAI_COMPAT_KEY'
/** xAI credential reference; matches the official xAI SDK environment name. */
export const XAI_API_KEY_ENV = 'XAI_API_KEY'

/** The credential reference each cloud provider's API key is stored under. */
export const CLOUD_CREDENTIAL_REFS: Record<CloudImageProvider, string> = {
  google: GOOGLE_API_KEY_ENV,
  openai: OPENAI_API_KEY_ENV,
  'openai-compat': OPENAI_COMPAT_API_KEY_ENV,
  xai: XAI_API_KEY_ENV,
}

/** The credential reference storing this provider's API key, when it uses one. */
export function cloudCredentialRef(provider: ImageProvider): string | undefined {
  return (CLOUD_IMAGE_PROVIDERS as readonly string[]).includes(provider)
    ? CLOUD_CREDENTIAL_REFS[provider as CloudImageProvider]
    : undefined
}

/** Locale-neutral provider names for user-facing errors and status lines. */
export const PROVIDER_DISPLAY_NAMES: Record<ImageProvider, string> = {
  google: 'Google Gemini',
  openai: 'OpenAI',
  'openai-compat': 'OpenAI-compatible',
  xai: 'xAI Grok',
  comfyui: 'ComfyUI',
  'grok-sub': 'Grok subscription',
  'chatgpt-sub': 'ChatGPT subscription',
}

/** Display names for the subscription providers, separate from the BYOK table. */
export const SUBSCRIPTION_PROVIDER_DISPLAY_NAMES: Record<SubscriptionProvider, string> = {
  'grok-sub': 'Grok subscription',
  'chatgpt-sub': 'ChatGPT subscription',
}

/** One selectable output option exposed by a provider profile. */
export interface StudioOption {
  value: string
  label: string
}

export const STUDIO_WATERMARK_VALUES = ['default', 'off', 'on'] as const
export type StudioWatermark = typeof STUDIO_WATERMARK_VALUES[number]

export interface StudioWatermarkCapability {
  status: 'supported' | 'unknown' | 'unavailable'
  reason?: 'channel-unconfirmed' | 'model-unconfirmed' | 'account-unconfirmed' | 'edit-format' | 'no-api-control'
}

/** Browser-safe provider description. Credentials and endpoints never cross this boundary. */
export interface StudioProviderProfile {
  provider: StudioProvider
  /** OpenAI-compatible channel id; absent for every other provider. */
  channel?: string
  label: string
  model: string
  /** Separate configured edit model; absent preserves the generation model. */
  editModel?: string
  /** Selectable generation models; absent means the single default model. */
  modelOptions?: StudioOption[]
  configured: boolean
  supportsEditing: boolean
  ratioOptions: StudioOption[]
  qualityOptions: StudioOption[]
  defaultRatio: string
  defaultQuality: string
  /** Independent pixel tiers for OpenAI-shaped APIs, keyed by ratio. */
  resolutionOptions?: Record<string, StudioOption[]>
  defaultResolution?: string
  /** Additional quality picker for compatible channels whose legacy quality means resolution. */
  generationQualityOptions?: StudioOption[]
  defaultGenerationQuality?: string
  /** Generation options retained for clients predating operation-specific capabilities. */
  watermarkOptions?: StudioOption[]
  watermarkCapabilities?: Record<'generate' | 'edit', StudioWatermarkCapability>
}

/** A model picker/request must use the same operation-specific default. */
export function studioModelForMode(profile: StudioProviderProfile, mode: 'generate' | 'edit'): string {
  return mode === 'edit' ? profile.editModel ?? profile.model : profile.model
}

export function studioModelOptionsForMode(profile: StudioProviderProfile, mode: 'generate' | 'edit'): StudioOption[] {
  if (mode === 'edit' && profile.editModel !== undefined) {
    return [{ value: profile.editModel, label: profile.editModel }]
  }
  return profile.modelOptions ?? [{ value: profile.model, label: profile.model }]
}

export function studioWatermarkCapability(profile: StudioProviderProfile | undefined, mode: 'generate' | 'edit'): StudioWatermarkCapability {
  return profile?.watermarkCapabilities?.[mode]
    ?? (mode === 'generate' && profile?.watermarkOptions?.length
      ? { status: 'supported' } : { status: 'unknown', reason: 'channel-unconfirmed' })
}

/** Lightweight workspace description exposed to the client for scoping. */
export interface StudioWorkspaceInfo {
  workspaceId: string
  path: string
  title: string
  sessionIds: string[]
}

/** Read model and capability state for the workbench without exposing secrets. */
export interface StudioConfigResponse {
  providers: StudioProviderProfile[]
  activeProvider: StudioProvider
  activeChannel?: string
  modelDiscoveryPending?: boolean
  workspaceRoot?: string | undefined
  workspaces?: StudioWorkspaceInfo[] | undefined
}

/** A browser-uploaded reference image used for one editing request. */
export interface StudioEncodedReference {
  mediaType: ImageMediaType
  data: string
  name?: string
}

/** A durable image reference selected from the existing gallery. */
export interface StudioAttachmentReference {
  attachment: ImageAttachmentRef
}

export type StudioReference = StudioEncodedReference | StudioAttachmentReference

/** One browser workbench generation or editing request. */
export interface StudioGenerateRequest {
  mode: 'generate' | 'edit'
  provider: StudioProvider
  channel?: string
  model: string
  prompt: string
  ratio: string
  quality: string
  /** Optional independent resolution; older clients continue using the legacy quality field. */
  resolution?: string
  generationQuality?: string
  watermark?: StudioWatermark
  reference?: StudioReference
  references?: StudioReference[]
  count?: number | undefined
  workspaceRoot?: string | undefined
}

/** One individual generated image item in a workbench batch. */
export interface StudioGeneratedItem {
  attachment: ImageAttachmentRef
  output: string
  savedTo?: string | undefined
  /** Raw bytes kept in the vault when the attachment layer normalized an animated result. */
  original?: { key: string; bytes: number; mediaType: ImageMediaType } | undefined
}

/** One completed workbench request. */
export interface StudioGenerateResponse extends StudioGeneratedItem {
  provider: StudioProvider
  channel?: string
  model: string
  prompt: string
  createdAt: number
  elapsedMs: number
  items?: StudioGeneratedItem[] | undefined
  requestedCount?: number | undefined
  failedCount?: number | undefined
  errors?: Array<{ index: number; message: string }> | undefined
}

/** Default endpoints and base URLs. */
export const DEFAULT_GOOGLE_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions'
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1'
export const DEFAULT_XAI_BASE_URL = 'https://api.x.ai/v1'
export const DEFAULT_COMFYUI_BASE_URL = 'http://127.0.0.1:8188'
export const DEFAULT_COMFYUI_TIMEOUT_MS = 300_000
export const DEFAULT_COMFYUI_WORKFLOW_LABEL = 'API workflow'
export const MAX_COMFYUI_WORKFLOW_BYTES = 5 * 1024 * 1024

/** Default model names. */
export const DEFAULT_GOOGLE_MODEL = 'gemini-3.1-flash-image'
export const DEFAULT_OPENAI_MODEL = 'gpt-image-2.6-flare'
export const DEFAULT_XAI_MODEL = 'grok-imagine-image-2.0'

/** One named ComfyUI API-format workflow imported through settings. */
export interface ComfyUIWorkflowEntry {
  /** Unique human-readable label; used as the result model and by tool calls. */
  name: string
  /** API-format workflow JSON with {{prompt}} / {{seed}} and optional {{image}} placeholders. */
  json: string
  /** Optional preset prepended to the user prompt on every call of this workflow. */
  presetPrompt?: string
}

/** Raw ComfyUI workflow fields as persisted through DSH Settings. */
export interface ComfyUIWorkflowSource {
  /** Named workflows managed by the Web settings page. */
  comfyuiWorkflows?: readonly ComfyUIWorkflowEntry[]
  /** Name of the entry ComfyUI calls use by default. */
  comfyuiActiveWorkflow?: string
  /** Legacy single-workflow storage; synced to the active entry for downgrades. */
  comfyuiWorkflowJson?: string
  comfyuiWorkflowName?: string
}

/** Named workflows, falling back to the legacy single-workflow fields when the list is empty. */
export function resolveComfyUIWorkflows(source: ComfyUIWorkflowSource): ComfyUIWorkflowEntry[] {
  const named: ComfyUIWorkflowEntry[] = []
  for (const entry of source.comfyuiWorkflows ?? []) {
    const name = typeof entry?.name === 'string' ? entry.name.trim() : ''
    const json = typeof entry?.json === 'string' ? entry.json : ''
    if (name.length > 0 && json.trim().length > 0) {
      const presetPrompt = typeof entry.presetPrompt === 'string' ? entry.presetPrompt.trim() : ''
      named.push(presetPrompt.length > 0 ? { name, json, presetPrompt } : { name, json })
    }
  }
  if (named.length > 0) return named
  const legacyJson = typeof source.comfyuiWorkflowJson === 'string' ? source.comfyuiWorkflowJson : ''
  if (legacyJson.trim().length === 0) return []
  const legacyName = typeof source.comfyuiWorkflowName === 'string' ? source.comfyuiWorkflowName.trim() : ''
  return [{ name: legacyName.length > 0 ? legacyName : DEFAULT_COMFYUI_WORKFLOW_LABEL, json: legacyJson }]
}

/** The workflow ComfyUI calls use by default: the configured active name, else the first entry. */
export function activeComfyUIWorkflow(source: ComfyUIWorkflowSource): ComfyUIWorkflowEntry | undefined {
  const workflows = resolveComfyUIWorkflows(source)
  if (workflows.length === 0) return undefined
  const activeName = typeof source.comfyuiActiveWorkflow === 'string' ? source.comfyuiActiveWorkflow.trim() : ''
  return workflows.find(workflow => workflow.name === activeName) ?? workflows[0]
}

/** Derive a workflow label that does not collide with the given existing names. */
export function uniqueComfyUIWorkflowName(name: string, existing: readonly string[]): string {
  const base = name.trim().length > 0 ? name.trim() : DEFAULT_COMFYUI_WORKFLOW_LABEL
  if (!existing.includes(base)) return base
  for (let index = 2; ; index += 1) {
    const candidate = `${base} (${index})`
    if (!existing.includes(candidate)) return candidate
  }
}

/**
 * Combine a workflow's preset with the user prompt: preset first, user second,
 * joined by one comma — never doubled when the preset already ends in a
 * separator, and reduced to the non-empty side when the other is blank.
 */
export function mergeComfyUIPrompt(preset: string | undefined, user: string): string {
  const presetText = typeof preset === 'string' ? preset.trim().replace(/[,;\s]+$/, '') : ''
  const userText = user.trim()
  if (presetText.length === 0) return userText
  if (userText.length === 0) return presetText
  return `${presetText}, ${userText}`
}

/** Default models for the subscription channels; fixed by the bridge protocol. */
export const DEFAULT_SUBSCRIPTION_MODELS: Record<SubscriptionProvider, string> = {
  'grok-sub': 'grok-imagine-image-2.0',
  'chatgpt-sub': 'gpt-image-2.6-flare',
}

export const DEFAULT_MODELS: Record<ImageProvider, string> = {
  google: DEFAULT_GOOGLE_MODEL,
  openai: DEFAULT_OPENAI_MODEL,
  // Relays expose arbitrary model ids; there is no sensible default to offer.
  'openai-compat': '',
  xai: DEFAULT_XAI_MODEL,
  comfyui: DEFAULT_COMFYUI_WORKFLOW_LABEL,
  'grok-sub': DEFAULT_SUBSCRIPTION_MODELS['grok-sub'],
  'chatgpt-sub': DEFAULT_SUBSCRIPTION_MODELS['chatgpt-sub'],
}

/**
 * Official consoles where each API-key provider issues keys, linked next to
 * the key field (#109). Relays (openai-compat), ComfyUI and the subscription
 * channels have no single place to get one.
 */
export const API_KEY_CONSOLE_URLS: Partial<Record<ImageProvider, string>> = {
  google: 'https://aistudio.google.com/apikey',
  openai: 'https://platform.openai.com/api-keys',
  xai: 'https://console.x.ai/team/default/api-keys',
}

export const DEFAULT_BASE_URLS: Record<ImageProvider, string> = {
  google: DEFAULT_GOOGLE_ENDPOINT,
  openai: DEFAULT_OPENAI_BASE_URL,
  // Relay addresses are user-specific; empty until the compat row is filled in.
  'openai-compat': '',
  xai: DEFAULT_XAI_BASE_URL,
  comfyui: DEFAULT_COMFYUI_BASE_URL,
  // Subscription channels call an in-process service, never a URL.
  'grok-sub': '',
  'chatgpt-sub': '',
}
