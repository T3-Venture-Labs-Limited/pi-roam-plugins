// Live state: jobs (initial load, then frames the Pi pushes; a slow poll only while a job runs and the page shows) and the model catalog.
import { useEffect, useMemo } from 'react'
import { api } from './api.ts'
import { createStore, useStore } from './store.ts'
import { isActive, type AssetRecord, type JobView, type ModelDescriptor } from './types.ts'

interface LiveState { jobs: Record<string, JobView>; connected: boolean; loaded: boolean }
export const liveStore = createStore<LiveState>({ jobs: {}, connected: false, loaded: false })

const assetListeners = new Set<(asset: AssetRecord) => void>()
export function onAsset(listener: (asset: AssetRecord) => void): () => void {
  assetListeners.add(listener)
  return () => { assetListeners.delete(listener) }
}
function putJob(job: JobView): void {
  liveStore.set(state => ({ ...state, jobs: { ...state.jobs, [job.id]: job } }))
}
export function upsertJob(job: JobView): void { putJob(job) }
export function dismissJobs(ids: readonly string[]): void {
  liveStore.set(state => {
    const jobs = { ...state.jobs }
    for (const id of ids) delete jobs[id]
    return { ...state, jobs }
  })
}

/** How often the job list is read again while a job runs and the page shows: the pushed frames are the news, this is for one that got lost with a link. */
export const FALLBACK_POLL_MS = 15_000

let holders = 0
let poll: ReturnType<typeof setInterval> | undefined

function mergeJobs(jobs: readonly JobView[]): void {
  liveStore.set(state => {
    const merged = { ...state.jobs }
    for (const job of jobs) if (merged[job.id] === undefined || merged[job.id]!.updatedAt <= job.updatedAt) merged[job.id] = job
    return { ...state, jobs: merged, loaded: true }
  })
}
export const loadJobs = (): Promise<void> => api.jobs({ limit: 40 }).then(({ jobs }) => { mergeJobs(jobs) }).catch(() => { liveStore.set(state => ({ ...state, loaded: true })) })

/** A frame the Pi pushed (the studio thing's `frames` event): a job as it is now, or a new asset. */
export function takeFrame(frame: unknown): void {
  const f = frame as { event?: string; data?: unknown } | null
  if (f === null || typeof f !== 'object') return
  if (f.event === 'job') putJob(f.data as JobView)
  // A key or a sign-in came or went: what the page read of the models is no longer so.
  else if (f.event === 'models') { if (modelsStore.get().status !== 'idle') void loadModels(true, false) }
  else if (f.event === 'asset') for (const l of assetListeners) l(f.data as AssetRecord)
}
/** Whether frames reach the page now; coming back, the list is read again. */
export function setConnected(connected: boolean): void {
  if (liveStore.get().connected === connected) return
  liveStore.set(state => ({ ...state, connected }))
  if (connected && holders > 0) void loadJobs()
  // A key or a sign-in is added in the settings or in Secrets, where no frame reaches this page: what it read of the models may be old.
  if (connected && modelsStore.get().status !== 'idle') void loadModels(true, false)
}

function tick(): void {
  if (document.visibilityState === 'visible' && Object.values(liveStore.get().jobs).some(job => isActive(job.state))) void loadJobs()
}
const onVisible = (): void => { if (document.visibilityState === 'visible') void loadJobs() }

/** Hold the live channel open while a surface is mounted. */
export function retainLive(): () => void {
  if (holders++ === 0) {
    void loadJobs()
    poll = setInterval(tick, FALLBACK_POLL_MS)
    document.addEventListener('visibilitychange', onVisible)
  }
  return () => {
    if (--holders > 0) return
    clearInterval(poll)
    document.removeEventListener('visibilitychange', onVisible)
  }
}

export function useLive(): LiveState {
  useEffect(() => retainLive(), [])
  const jobs = useStore(liveStore, s => s.jobs)
  const connected = useStore(liveStore, s => s.connected)
  const loaded = useStore(liveStore, s => s.loaded)
  return useMemo(() => ({ jobs, connected, loaded }), [jobs, connected, loaded])
}

/* ---------------- models ---------------- */
interface ModelsState { status: 'idle' | 'loading' | 'ready' | 'error'; models: ModelDescriptor[]; configured: Record<string, boolean>; error?: string }
export const modelsStore = createStore<ModelsState>({ status: 'idle', models: [], configured: {} })

/** Something changed while the models were being read: they are read once more. */
let again = false

/** `refresh`: again, though they were read; `ask`: the providers' own lists too, not what the engine remembers of them. */
export async function loadModels(refresh = false, ask = refresh): Promise<void> {
  const state = modelsStore.get()
  if (state.status === 'loading') { if (refresh) again = true; return }
  if (state.status === 'ready' && !refresh) return
  modelsStore.set({ ...state, status: 'loading' })
  try {
    const [models, providers] = await Promise.all([api.models({ refresh: ask }), api.providers()])
    modelsStore.set({ status: 'ready', models: models.models, configured: Object.fromEntries(providers.providers.map(p => [p.id, p.configured])) })
  } catch (error) {
    modelsStore.set({ status: 'error', models: state.models, configured: state.configured, error: error instanceof Error ? error.message : String(error) })
  }
  if (again) { again = false; await loadModels(true, false) }
}

export function useModels(): ModelsState {
  useEffect(() => { void loadModels() }, [])
  const status = useStore(modelsStore, s => s.status)
  const models = useStore(modelsStore, s => s.models)
  const configured = useStore(modelsStore, s => s.configured)
  const error = useStore(modelsStore, s => s.error)
  return useMemo(() => ({ status, models, configured, ...(error === undefined ? {} : { error }) }), [status, models, configured, error])
}

/** Label lookup for any model id (falls back to the remote part of the id). */
export function labelOf(id: string): string {
  return modelsStore.get().models.find(m => m.id === id)?.label ?? (id.includes(':') ? id.slice(id.indexOf(':') + 1) : id)
}
