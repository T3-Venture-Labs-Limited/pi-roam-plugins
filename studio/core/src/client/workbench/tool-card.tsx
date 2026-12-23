// What an agent made with Studio, in the conversation: the picture or video large and centred, what can be done with it right under it.
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Button } from '../../kit/index.ts'
import { providerName } from '../gallery/info.ts'
import { IconEdit, IconEnhance, IconGallery, IconVideo } from '../page/icons.tsx'
import { downloadAsset } from '../stage/actions.ts'
import { IconDownload } from '../stage/icons.tsx'
import { api, fileUrl, posterUrl } from './api.ts'
import { IconLayers } from './icons.tsx'
import { assetCache, cacheAssets } from './gallery-data.ts'
import { usd } from './format.ts'
import { t } from './i18n.ts'
import { liveStore, retainLive, useLive } from './live.ts'
import { Recording } from '../stage/Recording.tsx'
import { useStore } from './store.ts'
import type { StudioIntent } from '../studio-bus.ts'
import { KindBadge, MediaThumb } from './ui.tsx'
import { isActive, type AssetRecord, type JobView } from './types.ts'

export interface ToolCardProps {
  jobId?: string | undefined
  assetIds: readonly string[]
  /** Reveals the workbench at an intent. */
  onOpen: (intent: StudioIntent) => void
}

/** Width by height; a square while a file's size isn't known. */
const shapeOf = (asset: AssetRecord): number => (asset.width !== undefined && asset.height !== undefined && asset.height > 0 ? asset.width / asset.height : 1)

/** One picture or video in its own shape. Alone it is large, and a video has its player; among others it opens in Studio. */
function Shot({ asset, alone, onOpen }: { asset: AssetRecord; alone: boolean; onOpen: ToolCardProps['onOpen'] }) {
  const shape = { '--ar': String(shapeOf(asset)) } as CSSProperties
  if (alone && asset.kind === 'video') return <video className="st-shot" style={shape} src={fileUrl(asset.id)} poster={posterUrl(asset.id)} controls loop playsInline preload="none" aria-label={asset.prompt ?? asset.id} />
  return (
    <button type="button" className="st-shot" style={shape} onClick={() => { onOpen({ tab: 'gallery', assetId: asset.id }) }} aria-label={`${t('openInStudio')}: ${asset.prompt ?? asset.id}`}>
      <MediaThumb asset={asset} w={alone ? 1024 : 640} hoverPlay />
      {asset.kind === 'video' && <KindBadge asset={asset} />}
    </button>
  )
}

/** What can be done with the one picture or video of a card, right under it. */
function Acts({ asset, onOpen }: { asset: AssetRecord; onOpen: ToolCardProps['onOpen'] }) {
  const image = asset.kind === 'image'
  return (
    <>
      {image && <Button size="sm" icon={<IconEdit size={16} />} onClick={() => { onOpen({ tab: 'create', prefill: { kind: 'image', op: 'edit', source: asset.id } }) }}>{t('edit')}</Button>}
      {image && <Button size="sm" icon={<IconEnhance size={16} />} onClick={() => { onOpen({ tab: 'create', prefill: { kind: 'image', op: 'upscale', source: asset.id } }) }}>{t('upscale')}</Button>}
      {image && <Button size="sm" icon={<IconVideo size={16} />} onClick={() => { onOpen({ tab: 'create', prefill: { kind: 'video', op: 'animate', firstFrame: asset.id, ...(asset.prompt === undefined ? {} : { prompt: asset.prompt }) } }) }}>{t('animate')}</Button>}
      {asset.kind === 'video' && <Button size="sm" icon={<IconLayers size={16} />} onClick={() => { onOpen({ tab: 'video', assetIds: [asset.id] }) }}>{t('openInHyperFrames')}</Button>}
      <Button size="sm" icon={<IconDownload size={16} />} onClick={() => { downloadAsset(asset) }}>{t('download')}</Button>
    </>
  )
}

export function StudioToolCard({ jobId, assetIds: given, onOpen }: ToolCardProps) {
  const jobs = useStore(liveStore, s => s.jobs)
  useLive()
  useEffect(() => retainLive(), [])
  const cache = useStore(assetCache, s => s)
  const [fetched, setFetched] = useState<Record<string, boolean>>({})
  const [job, setJob] = useState<JobView | undefined>()

  useEffect(() => {
    if (jobId === undefined || jobs[jobId] !== undefined) return
    void api.job(jobId).then(r => { setJob(r.job) }, () => undefined)
  }, [jobId, jobs])
  const liveJob = jobId === undefined ? undefined : jobs[jobId] ?? job
  const assetIds = useMemo(() => [...new Set([...(liveJob?.assetIds ?? []), ...given])].slice(0, 12), [liveJob, given])

  useEffect(() => {
    for (const id of assetIds) {
      if (cache[id] !== undefined || fetched[id]) continue
      setFetched(prev => ({ ...prev, [id]: true }))
      void api.asset(id).then(r => { cacheAssets([r.asset]) }, () => undefined)
    }
  }, [assetIds, cache, fetched])
  const assets = assetIds.map(id => cache[id]).filter((a): a is AssetRecord => a !== undefined && a.deletedAt === undefined)
  const active = liveJob !== undefined && isActive(liveJob.state)
  const pct = liveJob?.progress === undefined ? undefined : Math.round(liveJob.progress * 100)

  const shown = assets.filter(a => a.kind !== 'audio')
  const spoken = assets.filter(a => a.kind === 'audio')
  const only = assets.length === 1 ? assets[0] : undefined
  const cost = liveJob === undefined || active ? undefined : liveJob.provider.endsWith('-sub') ? t('included') : liveJob.costUsd === undefined ? undefined : `${usd(liveJob.costUsd)}${liveJob.costSource === 'provider' ? '' : ` (${t('costEstimate')})`}`

  return (
    <div className="st-tool">
      {active && liveJob !== undefined && (
        <div className="st-making" role="status">
          <span className="st-making__words">{t('making')}{pct === undefined ? '' : ` · ${String(pct)}%`}</span>
          <span className={`st-bar${pct === undefined ? ' st-bar--indeterminate' : ''}`}><span style={{ width: `${String(pct ?? 0)}%` }} /></span>
          <span className="st-small st-muted">{[providerName(liveJob.provider), liveJob.estimateUsd === undefined ? undefined : t('estShort', { usd: usd(liveJob.estimateUsd) })].filter(x => x !== undefined).join(' · ')}</span>
        </div>
      )}
      {!active && liveJob?.state === 'failed' && liveJob.error !== undefined && <p className="st-error">{liveJob.error.message}</p>}
      {shown.length === 1 && <Shot asset={shown[0]!} alone onOpen={onOpen} />}
      {shown.length > 1 && <div className="st-shots">{shown.map(a => <Shot key={a.id} asset={a} alone={false} onOpen={onOpen} />)}</div>}
      {spoken.map(a => <div key={a.id} className="st-spoken"><Recording asset={a} /></div>)}
      {!active && assets.length > 0 && (
        <div className="st-tool__acts">
          {only !== undefined && <Acts asset={only} onOpen={onOpen} />}
          <Button size="sm" icon={<IconGallery size={16} />} onClick={() => { onOpen({ tab: 'gallery', ...(only === undefined ? {} : { assetId: only.id }) }) }}>{t('openInStudio')}</Button>
        </div>
      )}
      {cost !== undefined && assets.length > 0 && <p className="st-tool__made">{providerName(liveJob!.provider)} · {cost}</p>}
    </div>
  )
}
