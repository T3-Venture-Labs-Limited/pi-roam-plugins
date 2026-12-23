// Full-size preview of a stage result (adapted from the workbench lightbox, which stays until the polish phase): arrows/←→ move through the
// batch, side panel with prompt, settings and lineage, and the same "send to" actions as the row (one Edit button; the old one had two Inpaint buttons).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Modal } from '@earendil-works/elanor-react'
import { Button, IconButton, SegmentedControl } from '../../kit/index.ts'
import { api, fileUrl, posterUrl, thumbUrl } from '../workbench/api.ts'
import { cacheAssets } from '../workbench/gallery-data.ts'
import { bytes, duration as durationText, usd, when } from '../workbench/format.ts'
import { labelOf } from '../workbench/live.ts'
import type { AssetEdge, AssetRecord } from '../workbench/types.ts'
import { studioBus } from '../studio-bus.ts'
import type { MakeMode } from '../page/studio-store.ts'
import { IconClose } from '../page/icons.tsx'
import { copyText, downloadAsset, sendAssetTo, sendLabel, sendTargets, toggleFav, type SendTarget } from './actions.ts'
import { useAssetRecords } from './data.ts'
import { useDeleteFlow } from './delete-flow.tsx'
import { ts } from './i18n.ts'
import { IconChevronLeft, IconChevronRight, IconCopy, IconDownload, IconHeart, IconImagePlus, IconTrash } from './icons.tsx'
import { useHostName } from '../page/names.ts'
import { toast } from './toast.tsx'

interface Detail { parents: AssetEdge[]; children: AssetEdge[]; nodes: AssetRecord[]; edges: AssetEdge[] }

export interface LightboxProps { mode: MakeMode; assetIds: readonly string[]; startId: string; onClose: () => void }

export function Lightbox({ mode, assetIds, startId, onClose }: LightboxProps) {
  const [currentId, setCurrentId] = useState(startId)
  const [pane, setPane] = useState<'details' | 'lineage'>('details')
  const [detail, setDetail] = useState<Detail | undefined>()
  const { assets } = useAssetRecords([currentId])
  const asset = assets[0]
  const sessionName = useHostName(asset?.sessionId)
  const { ask, dialog: confirm } = useDeleteFlow(mode, (ids) => {
    if (!ids.includes(currentId)) return
    const rest = assetIds.filter((id) => id !== currentId)
    const next = rest[Math.max(0, assetIds.indexOf(currentId) - 1)] ?? rest[0]
    if (next === undefined) onClose(); else setCurrentId(next)
  })

  useEffect(() => {
    let live = true
    setDetail(undefined)
    void Promise.all([api.asset(currentId), api.lineage(currentId)]).then(([one, graph]) => {
      if (!live) return
      cacheAssets([one.asset, ...graph.nodes])
      setDetail({ parents: one.parents, children: one.children, nodes: graph.nodes, edges: graph.edges })
    }, () => undefined)
    return () => { live = false }
  }, [currentId])

  const index = assetIds.indexOf(currentId)
  const go = useCallback((step: number) => { const next = assetIds[index + step]; if (next !== undefined) setCurrentId(next) }, [assetIds, index])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [go])

  const params = useMemo(() => (asset?.params === undefined ? [] : Object.entries(asset.params)), [asset])
  const video = asset?.kind === 'video'
  const label = asset === undefined ? ts('lightbox') : asset.title ?? asset.prompt ?? asset.id
  const send = (target: SendTarget): void => { if (asset !== undefined) { onClose(); sendAssetTo(target, asset) } }
  const targets: SendTarget[] = asset === undefined ? [] : [...sendTargets(asset.kind), ...(asset.kind === 'image' ? ['reference' as const] : [])]

  return (
    <Modal.Root open onOpenChange={(next: boolean) => { if (!next) onClose() }}>
      <Modal.Portal>
      <Modal.Backdrop />
      <Modal.Viewport>
      <Modal.Popup className="svs-lb" aria-modal="true" aria-label={label}>
        <div className="svs-lb-stage">
          {asset === undefined ? <div className="svs-lb-loading" role="status">{ts('loadingResult')}</div>
            : video ? <video key={asset.id} src={fileUrl(asset.id)} poster={posterUrl(asset.id)} controls autoPlay loop playsInline />
              : <img key={asset.id} src={fileUrl(asset.id)} alt={label} />}
          {index > 0 && <IconButton className="svs-lb-nav is-prev" label={ts('previous')} onClick={() => { go(-1) }} size="md" hierarchy="secondary" icon={<IconChevronLeft size={20} />} />}
          {index >= 0 && index < assetIds.length - 1 && <IconButton className="svs-lb-nav is-next" label={ts('next')} onClick={() => { go(1) }} size="md" hierarchy="secondary" icon={<IconChevronRight size={20} />} />}
        </div>
        <aside className="svs-lb-side">
          <div className="svs-lb-head">
            <SegmentedControl<'details' | 'lineage'> id="svs-lb-pane" label={ts('lightbox')} value={pane} onChange={setPane} options={[{ value: 'details', label: ts('details') }, { value: 'lineage', label: ts('lineage') }]} />
            <span className="svs-grow" />
            {asset !== undefined && <IconButton label={asset.favorite ? ts('unfavourite') : ts('favourite')} aria-pressed={asset.favorite} icon={<IconHeart size={15} filled={asset.favorite} />} onClick={() => { void toggleFav(asset) }} />}
            <IconButton label={ts('close')} icon={<IconClose size={14} />} onClick={onClose} />
          </div>
          {asset !== undefined && pane === 'details' && (
            <>
              {asset.prompt !== undefined && (
                <div className="svs-lb-block">
                  <div className="svs-lb-row"><h3>{ts('prompt')}</h3><IconButton label={ts('copyPrompt')} icon={<IconCopy size={14} />} onClick={() => { void copyText(asset.prompt ?? '').then((ok) => { toast(ok ? ts('promptCopied') : ts('copyFailed'), ok ? 'ok' : 'error') }) }} /></div>
                  <p className="svs-lb-prompt">{asset.prompt}</p>
                  {asset.negativePrompt !== undefined && asset.negativePrompt !== '' && <><h3>{ts('negativePrompt')}</h3><p className="svs-lb-prompt">{asset.negativePrompt}</p></>}
                </div>
              )}
              <dl className="svs-kv">
                <dt>{ts('model')}</dt><dd>{asset.modelId !== undefined ? labelOf(asset.modelId) : asset.origin?.model ?? ts('unknownModel')}</dd>
                <dt>{ts('size')}</dt><dd>{asset.width !== undefined ? `${String(asset.width)}×${String(asset.height ?? '')} · ` : ''}{video && asset.durationMs !== undefined ? `${durationText(asset.durationMs)} · ` : ''}{bytes(asset.bytes)}</dd>
                {asset.sessionId !== undefined && (
                  <><dt>{ts('fromChat')}</dt><dd>
                    <span>{sessionName === undefined ? '…' : sessionName ?? ts('sessionUnknown')}</span>
                    {typeof sessionName === 'string' && studioBus.canOpenChat() && <> <Button size="sm" onClick={() => { onClose(); studioBus.openChat(asset.sessionId!) }}>{ts('openChat')}</Button></>}
                  </dd></>
                )}
                <dt>{ts('created')}</dt><dd>{when(asset.createdAt)}</dd>
                {asset.costUsd !== undefined && <><dt>{ts('cost')}</dt><dd>{usd(asset.costUsd)}</dd></>}
                {asset.seed !== undefined && <><dt>{ts('seed')}</dt><dd>{asset.seed}</dd></>}
                {params.length > 0 && <><dt>{ts('params')}</dt><dd>{params.map(([k, v]) => `${k}: ${String(v)}`).join(' · ')}</dd></>}
              </dl>
            </>
          )}
          {pane === 'lineage' && <Lineage detail={detail} current={currentId} onOpen={setCurrentId} />}
          {asset !== undefined && (
            <div className="svs-lb-block">
              <h3>{ts('actionsHead')}</h3>
              <div className="svs-lb-actions">
                {targets.map((t) => <Button size="sm" variant="outline" key={t} data-send={t} onClick={() => { send(t) }} icon={t === 'reference' ? <IconImagePlus size={15} /> : null}>{sendLabel(t)}</Button>)}
                <Button size="sm" onClick={() => { downloadAsset(asset) }} icon={<IconDownload size={15} />}>{ts('download')}</Button>
                <Button size="sm" onClick={() => { ask([asset]) }} icon={<IconTrash size={15} />}>{ts('delete')}</Button>
              </div>
            </div>
          )}
        </aside>
        {confirm}
      </Modal.Popup>
      </Modal.Viewport>
      </Modal.Portal>
    </Modal.Root>
  )
}

function Lineage({ detail, current, onOpen }: { detail: Detail | undefined; current: string; onOpen: (id: string) => void }) {
  const nodes = useMemo(() => new Map((detail?.nodes ?? []).map((n) => [n.id, n])), [detail])
  if (detail === undefined) return <div className="svs-lb-loading" role="status">{ts('loadingResult')}</div>
  if (detail.edges.length === 0) return <p className="svs-muted">{ts('lineageEmpty')}</p>
  // Depth relative to the current asset: ancestors negative, descendants positive.
  const depth = new Map<string, number>([[current, 0]])
  const up = (id: string, d: number): void => { for (const e of detail.edges.filter((x) => x.childId === id)) if (!depth.has(e.parentId)) { depth.set(e.parentId, d - 1); up(e.parentId, d - 1) } }
  const down = (id: string, d: number): void => { for (const e of detail.edges.filter((x) => x.parentId === id)) if (!depth.has(e.childId)) { depth.set(e.childId, d + 1); down(e.childId, d + 1) } }
  up(current, 0); down(current, 0)
  const levels = new Map<number, string[]>()
  for (const [id, d] of depth) levels.set(d, [...(levels.get(d) ?? []), id])
  const ordered = [...levels.entries()].sort((a, b) => a[0] - b[0])
  const roleOf = (child: string): string => detail.edges.find((e) => e.childId === child)?.role ?? ''
  return (
    <div className="svs-lb-block">
      {ordered.map(([level, ids]) => (
        <div key={level} className="svs-lb-block">
          <h3>{level < 0 ? ts('parents') : level > 0 ? ts('children') : ts('thisAsset')}</h3>
          <div className="svs-lineage">
            {ids.map((id) => {
              const n = nodes.get(id)
              return (
                <button key={id} type="button" className="svs-lineage-item" aria-current={id === current} onClick={() => { onOpen(id) }} title={n?.prompt ?? id}>
                  <span>{n !== undefined ? <img src={thumbUrl(id, 128)} alt="" loading="lazy" /> : null}</span>
                  <span>{level > 0 ? roleOf(id).replace(/_/g, ' ') : n?.kind ?? ''}</span>
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
