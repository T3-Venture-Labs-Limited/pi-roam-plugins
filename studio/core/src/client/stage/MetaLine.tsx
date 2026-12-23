// The line under the stage: prompt (2 lines), then model · aspect · size · count · time · scope.
import { labelOf } from '../workbench/live.ts'
import type { AssetRecord, JobView, OperationRequest } from '../workbench/types.ts'
import { useHostName, useRootTitle } from '../page/names.ts'
import type { Scope } from '../page/studio-store.ts'
import { agoLabel, ratioLabel } from './batch.ts'
import { ts } from './i18n.ts'

/** "Session · project" of where an asset was filed: the scope's own names for the current one, else what the host calls them (nothing until it says). */
function useScopeLabel(item: { sessionId?: string | undefined; workspaceRoot?: string | undefined } | undefined, scope: Scope): string {
  const current = item?.sessionId !== undefined && item.sessionId === scope.sessionId && scope.sessionTitle !== undefined
  const session = useHostName(current ? undefined : item?.sessionId)
  const root = useRootTitle(current ? undefined : item?.workspaceRoot)
  if (item === undefined) return ''
  if (item.sessionId === undefined) return ts('scopeNoSession')
  if (current) return scope.workspaceTitle === undefined ? scope.sessionTitle! : ts('scopeSession', { session: scope.sessionTitle!, workspace: scope.workspaceTitle })
  if (session === undefined) return ''
  const name = session ?? ts('scopeOtherSession')
  return root === undefined ? name : ts('scopeSession', { session: name, workspace: root })
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : undefined)

export interface MetaLineProps {
  assets: readonly (AssetRecord | undefined)[]
  job?: JobView | undefined
  request?: OperationRequest | undefined
  scope: Scope
  now: number
  /** Number of results to count (finished plus coming); defaults to the finished ones. */
  total?: number
  /** Generating: show "Started 12 s ago" instead of the finished time. */
  generating?: boolean
}

export function MetaLine({ assets, job, request, scope, now, total, generating }: MetaLineProps) {
  const first = assets.find((a): a is AssetRecord => a !== undefined)
  const prompt = first?.prompt ?? job?.prompt ?? request?.prompt
  const modelId = first?.modelId ?? job?.modelId ?? request?.modelId
  const video = first?.kind === 'video' || job?.op === 'animate' || job?.op === 'extend'
  const bits: string[] = []
  if (modelId !== undefined) bits.push(labelOf(modelId))
  const params = request?.params ?? first?.params
  if (first?.width !== undefined && first.height !== undefined) {
    const size = `${ratioLabel(first.width, first.height)} · ${String(first.width)} × ${String(first.height)}`
    bits.push(video ? `${ratioLabel(first.width, first.height)} · ${text(params?.['resolution']) ?? `${String(first.height)}p`}` : size)
  } else {
    const aspect = text(params?.['aspect_ratio']) ?? text(params?.['aspect'])
    const size = text(params?.['size']) ?? text(params?.['resolution'])
    const label = [aspect, size].filter((x) => x !== undefined).join(' · ')
    if (label !== '') bits.push(label)
  }
  if (video) {
    const seconds = first?.durationMs !== undefined ? Math.round(first.durationMs / 1000) : text(params?.['duration'])
    if (seconds !== undefined) bits.push(ts('videoSeconds', { n: seconds }))
    if (first?.hasAudio !== undefined) bits.push(first.hasAudio ? ts('withAudio') : ts('noAudio'))
  } else {
    const n = total ?? assets.length
    if (n > 0) bits.push(ts(n === 1 ? 'imagesCount' : 'imagesCountPlural', { n }))
  }
  const at = generating === true ? (job?.startedAt ?? job?.createdAt) : (first?.createdAt ?? job?.finishedAt ?? job?.createdAt)
  if (at !== undefined) bits.push(generating === true ? ts('startedAgo', { ago: agoLabel(at, now).toLowerCase() }) : agoLabel(at, now))
  const where = useScopeLabel(first ?? job, scope)
  if (where !== '') bits.push(where)
  return (
    <div className="svs-meta">
      {prompt !== undefined && prompt !== '' && <p className="svs-prompt" title={prompt}>{prompt}</p>}
      <div className="svs-meta-bits">{bits.map((b, i) => <span key={i} className="svs-bit">{b}</span>)}</div>
    </div>
  )
}
