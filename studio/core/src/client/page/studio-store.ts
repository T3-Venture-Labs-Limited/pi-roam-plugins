// Shared client state of the Studio page (CONTRACT.md "Shared client state"). Owner: shell; others import, propose changes to the lead.
//
// Persistence: small parts only, kept by the host per person and device (`keepIn`): mode, drafts without inputs, stage, gallery
// filters. Where media are filed isn't kept: the place Studio is opened in says it (`openedIn`). Inputs are transient on purpose: a stale asset id must never survive a reload.
import type { MediaKind, Operation, ParamValue } from '../workbench/types.ts'
import type { AssetEdge, AssetRecord, JobView, OperationRequest } from '../workbench/types.ts'
import { api } from '../workbench/api.ts'
import { createStore, useStore, type Store } from '../workbench/store.ts'

export type Mode = 'image' | 'video' | 'edit' | 'enhance' | 'restyle' | 'voice' | 'gallery'
export type MakeMode = Exclude<Mode, 'gallery'>
export type InputRole = 'reference' | 'source' | 'startFrame' | 'endFrame' | 'video' | 'mask' | 'style'
export interface ModeDraft { modelId?: string; prompt: string; params: Record<string, ParamValue>; inputs: { role: InputRole; assetId: string }[]; op?: Operation }
/**
 * Where generations are filed.
 * - `bridge`: the chat Studio is open beside (titles are filled from the session list);
 * - `picked`: the session chosen in the menu, or none (`sessionId` is undefined): also where Studio starts when opened from the sidebar;
 * - `none`: nothing known yet.
 */
export interface Scope { sessionId?: string; sessionTitle?: string; workspaceRoot?: string; workspaceTitle?: string; source: 'bridge' | 'picked' | 'none' }
export interface GalleryFilters { scope: 'all' | 'workspace' | 'session'; kind?: MediaKind; favorite?: boolean; model?: string; q?: string; sort: 'newest' | 'oldest'; size: number }
export interface StudioState {
  mode: Mode
  drafts: Record<MakeMode, ModeDraft>
  /** Latest batch shown on each mode's stage. */
  stage: Record<MakeMode, { jobIds: string[]; assetIds: string[] }>
  scope: Scope
  gallery: GalleryFilters
  /** Gallery detail view open. */
  detail?: { assetId: string }
}

export const MODES: readonly Mode[] = ['image', 'video', 'edit', 'enhance', 'restyle', 'voice', 'gallery']
export const MAKE_MODES: readonly MakeMode[] = ['image', 'video', 'edit', 'enhance', 'restyle', 'voice']
export const isMode = (value: unknown): value is Mode => typeof value === 'string' && (MODES as readonly string[]).includes(value)
export const isMakeMode = (value: unknown): value is MakeMode => typeof value === 'string' && (MAKE_MODES as readonly string[]).includes(value)

/** The parts the host keeps, each a JSON value. */
export const KEPT = ['mode', 'drafts', 'stage', 'gallery', 'helpers'] as const
export type Kept = (typeof KEPT)[number]
/** Where the host keeps them. `subscribe` tells when a part has another value than before (its record was read late). */
export interface Keeper { read(part: Kept): unknown; write(part: Kept, value: unknown): void; subscribe(part: Kept, changed: () => void): () => void }
const STAGE_CAP = 12
export const GALLERY_SIZE = { min: 120, max: 360, default: 200 } as const

/* ---------------------------------- defaults + persistence ---------------------------------- */

const emptyDraft = (): ModeDraft => ({ prompt: '', params: {}, inputs: [] })
const forEachMake = <T>(make: () => T): Record<MakeMode, T> => ({ image: make(), video: make(), edit: make(), enhance: make(), restyle: make(), voice: make() })
export const defaultGallery = (): GalleryFilters => ({ scope: 'all', sort: 'newest', size: GALLERY_SIZE.default })
export function defaultState(): StudioState {
  return { mode: 'image', drafts: forEachMake(emptyDraft), stage: forEachMake(() => ({ jobIds: [], assetIds: [] })), scope: { source: 'none' }, gallery: defaultGallery() }
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, STAGE_CAP) : [])

function parseDraft(raw: unknown): ModeDraft {
  const draft = emptyDraft()
  if (!isObject(raw)) return draft
  if (typeof raw['prompt'] === 'string') draft.prompt = raw['prompt']
  const modelId = str(raw['modelId']); if (modelId !== undefined) draft.modelId = modelId
  const op = str(raw['op']); if (op !== undefined) draft.op = op as Operation
  if (isObject(raw['params'])) for (const [k, v] of Object.entries(raw['params'])) if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') draft.params[k] = v
  return draft
}

/** Rebuild state from what was kept; anything malformed falls back to the default for that part. */
export function loadState(readJson: (part: Kept) => unknown): StudioState {
  const state = defaultState()
  const mode = readJson('mode')
  if (isMode(mode)) state.mode = mode
  const drafts = readJson('drafts')
  if (isObject(drafts)) for (const m of MAKE_MODES) state.drafts[m] = parseDraft(drafts[m])
  const stage = readJson('stage')
  if (isObject(stage)) for (const m of MAKE_MODES) { const s = stage[m]; if (isObject(s)) state.stage[m] = { jobIds: strings(s['jobIds']), assetIds: strings(s['assetIds']) } }
  const gallery = readJson('gallery')
  if (isObject(gallery)) {
    const g = state.gallery
    if (gallery['scope'] === 'all' || gallery['scope'] === 'workspace' || gallery['scope'] === 'session') g.scope = gallery['scope']
    if (gallery['kind'] === 'image' || gallery['kind'] === 'video' || gallery['kind'] === 'audio') g.kind = gallery['kind']
    if (gallery['favorite'] === true) g.favorite = true
    const model = str(gallery['model']); if (model !== undefined) g.model = model
    const q = str(gallery['q']); if (q !== undefined) g.q = q
    if (gallery['sort'] === 'oldest') g.sort = 'oldest'
    if (typeof gallery['size'] === 'number' && Number.isFinite(gallery['size'])) g.size = Math.min(GALLERY_SIZE.max, Math.max(GALLERY_SIZE.min, Math.round(gallery['size'])))
  }
  return state
}

/** What is kept of each part. */
const kept: Readonly<Record<Exclude<Kept, 'helpers'>, (s: StudioState) => unknown>> = {
  mode: (s) => s.mode,
  drafts: (s) => Object.fromEntries(MAKE_MODES.map((m) => { const { inputs: _inputs, ...rest } = s.drafts[m]; return [m, rest] })),
  stage: (s) => s.stage,
  gallery: (s) => s.gallery,
}
const PARTS = Object.keys(kept) as (keyof typeof kept)[]

/* ---------------------------------- the store ---------------------------------- */

export const studioStore: Store<StudioState> = createStore<StudioState>(defaultState())
/** The chat Studio is open beside (none: opened from the sidebar); separate from `scope`, which can be picked by hand. */
export const bridgeStore: Store<{ sessionId?: string }> = createStore<{ sessionId?: string }>({})
/** Whether the Gallery lists helper images (masks and grown canvases). */
export const helperStore = createStore<{ show: boolean }>({ show: false })

let keeper: Keeper | undefined
/** Whether two JSON values are the same, whatever order their keys came in. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (!isObject(a) || !isObject(b)) return false
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k]))
}

/** Take the state from `next` and keep it there from now on; the returned function stops. */
export function keepIn(next: Keeper): () => void {
  keeper = next
  const take = (part: Kept): void => {
    if (part === 'helpers') { helperStore.set({ show: next.read('helpers') === true }); return }
    const state = studioStore.get()
    const loaded = loadState((p) => (p === part ? next.read(part) : undefined))
    // Our own write comes back too: what is kept of a part leaves its inputs out, so it never replaces the live one.
    if (same(kept[part](loaded), kept[part](state))) return
    studioStore.set({ ...state, [part]: loaded[part] })
  }
  for (const part of KEPT) if (next.read(part) !== null) take(part)
  const ends = KEPT.map((part) => next.subscribe(part, () => { take(part) }))
  return () => { for (const end of ends) end(); if (keeper === next) keeper = undefined }
}

let last = studioStore.get()
studioStore.subscribe(() => {
  const next = studioStore.get(); const previous = last
  last = next
  if (keeper !== undefined) for (const part of PARTS) if (previous[part] !== next[part] && !same(kept[part](next), keeper.read(part))) keeper.write(part, kept[part](next))
})
export function setShowHelpers(show: boolean): void { helperStore.set({ show }); keeper?.write('helpers', show) }

export function useStudio<S>(select: (state: StudioState) => S): S { return useStore(studioStore, select) }
export const getState = (): StudioState => studioStore.get()

/** Test seam: replace everything. */
export function resetStudioStore(state: StudioState = defaultState()): void { bridgeStore.set({}); studioStore.set(state) }

/* ---------------------------------- actions ---------------------------------- */

export function setMode(mode: Mode): void {
  if (!isMode(mode)) return
  studioStore.set((s) => (s.mode === mode ? s : { ...s, mode }))
}

export function updateDraft(mode: MakeMode, patch: Partial<ModeDraft>): void {
  studioStore.set((s) => ({ ...s, drafts: { ...s.drafts, [mode]: { ...s.drafts[mode], ...patch } } }))
}

/** Replace a mode's batch on the stage (the latest generation shown). */
export function setStage(mode: MakeMode, batch: { jobIds?: string[]; assetIds?: string[] }): void {
  studioStore.set((s) => ({ ...s, stage: { ...s.stage, [mode]: { jobIds: (batch.jobIds ?? s.stage[mode].jobIds).slice(0, STAGE_CAP), assetIds: (batch.assetIds ?? s.stage[mode].assetIds).slice(0, STAGE_CAP) } } }))
}

const dropDetail = (s: StudioState): StudioState => { if (!('detail' in s)) return s; const { detail: _detail, ...rest } = s; return rest }

const SINGLE_ROLES: readonly InputRole[] = ['source', 'startFrame', 'endFrame', 'video', 'mask']

/** The op a mode runs when an input of `role` lands in it and the draft has no compatible op yet. */
export function opForSend(mode: MakeMode, role: InputRole, current: Operation | undefined): Operation | undefined {
  switch (mode) {
    case 'edit': return current === 'edit' || current === 'inpaint' ? current : 'edit'
    case 'enhance': return 'upscale'
    case 'restyle': return 'restyle'
    case 'video':
      if (role === 'startFrame' || role === 'endFrame') return 'animate'
      if (role === 'video') return current === 'restyle' || current === 'extend' ? current : 'extend'
      return current
    default: return current
  }
}

/** Put assets into a mode's input slots and switch to that mode. Single-slot roles are replaced, `reference`/`style` accumulate. */
export function sendTo(mode: MakeMode, assetIds: readonly string[], role: InputRole): void {
  if (!isMakeMode(mode) || assetIds.length === 0) return
  studioStore.set((s) => {
    const draft = s.drafts[mode]
    const added = SINGLE_ROLES.includes(role) ? assetIds.slice(0, 1) : assetIds
    const kept = draft.inputs.filter((input) => (SINGLE_ROLES.includes(role) ? input.role !== role : !(input.role === role && added.includes(input.assetId))))
    const inputs = [...kept, ...added.map((assetId) => ({ role, assetId }))]
    const op = opForSend(mode, role, draft.op)
    const nextDraft: ModeDraft = { ...draft, inputs, ...(op === undefined ? {} : { op }) }
    return dropDetail({ ...s, mode, drafts: { ...s.drafts, [mode]: nextDraft } })
  })
}

export function removeInput(mode: MakeMode, role: InputRole, assetId?: string): void {
  studioStore.set((s) => ({ ...s, drafts: { ...s.drafts, [mode]: { ...s.drafts[mode], inputs: s.drafts[mode].inputs.filter((i) => !(i.role === role && (assetId === undefined || i.assetId === assetId))) } } }))
}

/** The mode that runs an operation (for "reuse settings" and old bus intents). */
export function modeForOp(op: Operation | undefined, kind: MediaKind | undefined): MakeMode {
  switch (op) {
    case 'edit': case 'inpaint': return 'edit'
    case 'upscale': return 'enhance'
    case 'restyle': return kind === 'image' ? 'edit' : 'restyle'
    case 'animate': case 'extend': return 'video'
    case 'speak': return 'voice'
    default: return kind === 'audio' ? 'voice' : kind === 'video' ? 'video' : 'image'
  }
}

const EDGE_ROLE: Partial<Record<AssetEdge['role'], InputRole>> = { source: 'source', reference: 'reference', mask: 'mask', first_frame: 'startFrame', last_frame: 'endFrame', video: 'video' }

/** The draft that reproduces an asset: prompt, model, params and the inputs it was made from. Pure. */
export function draftFromAsset(asset: Pick<AssetRecord, 'kind' | 'op' | 'modelId' | 'prompt' | 'negativePrompt' | 'params'>, parents: readonly AssetEdge[] = []): { mode: MakeMode; draft: ModeDraft } {
  const mode = modeForOp(asset.op, asset.kind)
  const params: Record<string, ParamValue> = {}
  for (const [k, v] of Object.entries(asset.params ?? {})) if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') params[k] = v
  if (asset.negativePrompt !== undefined && asset.negativePrompt !== '') params['negative_prompt'] = asset.negativePrompt
  const inputs: ModeDraft['inputs'] = []
  for (const edge of [...parents].sort((a, b) => a.ord - b.ord)) { const role = EDGE_ROLE[edge.role]; if (role !== undefined) inputs.push({ role, assetId: edge.parentId }) }
  return { mode, draft: { prompt: asset.prompt ?? '', params, inputs, ...(asset.modelId === undefined ? {} : { modelId: asset.modelId }), ...(asset.op === undefined ? {} : { op: asset.op }) } }
}

/** The draft a stored job request describes. Pure. */
export function draftFromRequest(request: Pick<OperationRequest, 'op' | 'modelId' | 'prompt' | 'negativePrompt' | 'inputs' | 'params'>, kind?: MediaKind): { mode: MakeMode; draft: ModeDraft } {
  const params: Record<string, ParamValue> = { ...request.params }
  if (request.negativePrompt !== undefined && request.negativePrompt !== '') params['negative_prompt'] = request.negativePrompt
  const i = request.inputs
  const inputs: ModeDraft['inputs'] = []
  if (i.source !== undefined) inputs.push({ role: 'source', assetId: i.source.assetId })
  for (const ref of i.references ?? []) inputs.push({ role: 'reference', assetId: ref.assetId })
  if (i.mask !== undefined) inputs.push({ role: 'mask', assetId: i.mask.assetId })
  if (i.firstFrame !== undefined) inputs.push({ role: 'startFrame', assetId: i.firstFrame.assetId })
  if (i.lastFrame !== undefined) inputs.push({ role: 'endFrame', assetId: i.lastFrame.assetId })
  if (i.video !== undefined) inputs.push({ role: 'video', assetId: i.video.assetId })
  return { mode: modeForOp(request.op, kind ?? (request.op === 'animate' || request.op === 'extend' ? 'video' : undefined)), draft: { prompt: request.prompt ?? '', params, inputs, modelId: request.modelId, op: request.op } }
}

/** Apply a prepared draft to its mode and switch to it. */
export function applyDraft(mode: MakeMode, draft: ModeDraft): void {
  studioStore.set((s) => ({ ...s, mode, drafts: { ...s.drafts, [mode]: draft } }))
}

/**
 * "Reuse settings": load an asset's (or a job's) prompt, model, params and inputs into the matching mode.
 * Accepts an asset id, an asset record or a job; resolves to the mode it landed in, or undefined when the source cannot be read.
 */
export async function reuse(source: string | AssetRecord | JobView): Promise<MakeMode | undefined> {
  try {
    if (typeof source === 'string') source = (await api.asset(source)).asset
    if ('state' in source) {
      const { request } = await api.job(source.id)
      const { mode, draft } = draftFromRequest(request, source.op === 'animate' || source.op === 'extend' ? 'video' : undefined)
      applyDraft(mode, draft)
      return mode
    }
    const { parents } = await api.asset(source.id)
    const { mode, draft } = draftFromAsset(source, parents)
    applyDraft(mode, draft)
    return mode
  } catch { return undefined }
}

export function setScope(next: Scope): void { studioStore.set((s) => ({ ...s, scope: next })) }

/** Cheap structural comparison so refreshing titles never churns subscribers. */
const sameScope = (a: Scope, b: Scope): boolean => a.source === b.source && a.sessionId === b.sessionId && a.sessionTitle === b.sessionTitle && a.workspaceRoot === b.workspaceRoot && a.workspaceTitle === b.workspaceTitle

/** Update titles/workspace of the current scope without changing which session it points at (no-op when nothing changed). */
export function refreshScope(next: Scope): void {
  studioStore.set((s) => (sameScope(s.scope, next) ? s : { ...s, scope: next }))
}

export function setGallery(patch: Partial<GalleryFilters>): void {
  studioStore.set((s) => {
    const merged: GalleryFilters = { ...s.gallery, ...patch }
    // Optional filters are removed by passing `undefined`; keep exactOptionalPropertyTypes happy and the persisted JSON clean.
    for (const key of ['kind', 'favorite', 'model', 'q'] as const) if (merged[key] === undefined || merged[key] === '' || merged[key] === false) delete merged[key]
    merged.size = Math.min(GALLERY_SIZE.max, Math.max(GALLERY_SIZE.min, Math.round(merged.size)))
    return { ...s, gallery: merged }
  })
}

export function openDetail(assetId: string): void { studioStore.set((s) => ({ ...s, mode: 'gallery', detail: { assetId } })) }
export function closeDetail(): void {
  studioStore.set(dropDetail)
}

/* ---------------------------------- the address ---------------------------------- */

/** The page's piece of the address; a bare one names no mode: wherever the person was. */
export interface StudioPlace { mode?: Mode; asset?: string }
export const samePlace = (a: StudioPlace, b: StudioPlace): boolean => a.mode === b.mode && a.asset === b.asset
export function placeNow(): StudioPlace { const { mode, detail } = getState(); return { mode, ...(mode === 'gallery' && detail !== undefined ? { asset: detail.assetId } : {}) } }
/** Show the place an address names. */
export function showPlace(place: StudioPlace): void {
  if (place.mode === undefined || samePlace(placeNow(), place)) return
  if (place.asset !== undefined) openDetail(place.asset)
  else studioStore.set((s) => dropDetail({ ...s, mode: place.mode! }))
}

/* ---------------------------------- scope: where Studio is open ---------------------------------- */

/**
 * Studio was opened beside chat `sessionId`, or from the sidebar (`undefined`): what is made is filed there, whatever was picked before. A pick
 * in the menu holds until it is opened again.
 */
export function openedIn(sessionId: string | undefined, meta: Omit<Scope, 'source' | 'sessionId'> = {}): void {
  if (bridgeStore.get().sessionId !== sessionId) bridgeStore.set(sessionId === undefined ? {} : { sessionId })
  refreshScope(sessionId === undefined ? { source: 'picked' } : { source: 'bridge', sessionId, ...meta })
}

/** The user picked a session (or `undefined` for "No session") in the scope pill. */
export function pickScope(pick: { sessionId?: string; sessionTitle?: string; workspaceRoot?: string; workspaceTitle?: string } | undefined): void {
  setScope({ source: 'picked', ...(pick ?? {}) })
}

/** Back to the chat Studio is open beside, after another pick. */
export function followChat(meta: (sessionId: string) => Omit<Scope, 'source' | 'sessionId'> = () => ({})): void {
  const sessionId = bridgeStore.get().sessionId
  setScope(sessionId === undefined ? { source: 'none' } : { source: 'bridge', sessionId, ...meta(sessionId) })
}

/** "This session" is usable only when a session is known. */
export const sessionScopeAvailable = (scope: Scope): boolean => scope.sessionId !== undefined
/** "This workspace" is usable only when the session's workspace is known. */
export const workspaceScopeAvailable = (scope: Scope): boolean => scope.workspaceRoot !== undefined
