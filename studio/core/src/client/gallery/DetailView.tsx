// One picture, video or recording: large and centred with what can be done with it right under it, ←/→ through the list, and beside it, or below
// it where there is little room, what is known of it (prompt, model, size, where it was made, lineage, rating, tags, collections).
import { ButtonLink } from '@earendil-works/elanor-react'
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react'
import { Button, Chip, IconButton, Menu, overlayOpen, type MenuEntry } from '../../kit/index.ts'
import { api, fileUrl, thumbUrl } from '../workbench/api.ts'
import { assetCache, cacheAssets, toggleFavorite } from '../workbench/gallery-data.ts'
import { bytes } from '../workbench/format.ts'
import { labelOf } from '../workbench/live.ts'
import { useStore } from '../workbench/store.ts'
import type { AssetEdge, AssetRecord } from '../workbench/types.ts'
import { IconChat, IconCheck, IconClose, IconEdit, IconEnhance, IconRestyle, IconRetry, IconVideo } from '../page/icons.tsx'
import { placeOf, useHostName, useRootTitle } from '../page/names.ts'
import { closeDetail, openDetail, reuse, setMode, type Scope } from '../page/studio-store.ts'
import { studioBus } from '../studio-bus.ts'
import { ConfirmDialog } from './Dialogs.tsx'
import type { GalleryList } from './data.ts'
import { gt } from './i18n.ts'
import { IconArrowLeft, IconChevronLeft, IconChevronRight, IconCopy, IconDownload, IconEllipsis, IconExternal, IconFolder, IconHeart, IconImageSmall, IconLayers, IconStar, IconTrash } from './icons.tsx'
import { buildLineage, createdLine, monogram, paramsLine, providerName, sizeLine } from './info.ts'
import { errorText } from './SpendDialog.tsx'
import { canSend, sendAssets, type SendTarget } from './send.ts'
import { Viewer } from './Viewer.tsx'

/* ---------------------------------- data ---------------------------------- */

interface Detail { parents: AssetEdge[]; children: AssetEdge[]; collections: string[]; nodes: AssetRecord[]; edges: AssetEdge[] }
const detailCache = new Map<string, Detail>()
export const clearDetailCache = (): void => { detailCache.clear() }

function useDetail(id: string): { detail: Detail | undefined; error: string | undefined; setCollections: (ids: string[]) => void } {
  const [detail, setDetail] = useState<Detail | undefined>(() => detailCache.get(id))
  const [error, setError] = useState<string | undefined>()
  useEffect(() => {
    let live = true
    setError(undefined)
    const hit = detailCache.get(id)
    setDetail(hit)
    // A cached entry is shown at once and refreshed in the background (tags and children can change).
    void Promise.all([api.asset(id), api.lineage(id).catch(() => ({ nodes: [] as AssetRecord[], edges: [] as AssetEdge[] }))]).then(([one, graph]) => {
      cacheAssets([one.asset, ...graph.nodes])
      const next: Detail = { parents: one.parents, children: one.children, collections: one.collections ?? [], nodes: graph.nodes, edges: graph.edges }
      detailCache.set(id, next)
      if (live) setDetail(next)
    }, (e: unknown) => { if (live) setError(errorText(e)) })
    return () => { live = false }
  }, [id])
  const setCollections = useCallback((collections: string[]) => {
    setDetail((d) => { if (d === undefined) return d; const next = { ...d, collections }; detailCache.set(id, next); return next })
  }, [id])
  return { detail, error, setCollections }
}

/** Image / video counts of a session (two cheap limit=1 queries, cached for a minute). */
const countCache = new Map<string, { at: number; images: number; videos: number }>()
function useSessionCounts(sessionId: string | undefined): { images: number; videos: number } | undefined {
  const [counts, setCounts] = useState<{ images: number; videos: number } | undefined>(() => (sessionId === undefined ? undefined : countCache.get(sessionId)))
  useEffect(() => {
    if (sessionId === undefined) { setCounts(undefined); return }
    const hit = countCache.get(sessionId)
    setCounts(hit)
    if (hit !== undefined && Date.now() - hit.at < 60_000) return
    let live = true
    void Promise.all([api.assets({ session: sessionId, kind: 'image' }, { limit: 1 }), api.assets({ session: sessionId, kind: 'video' }, { limit: 1 })]).then(([i, v]) => {
      const next = { at: Date.now(), images: i.total, videos: v.total }
      countCache.set(sessionId, next)
      if (live) setCounts(next)
    }, () => undefined)
    return () => { live = false }
  }, [sessionId])
  return counts
}

/* ---------------------------------- bits ---------------------------------- */

function CopyButton({ text, label }: { text: string; label: string }): ReactElement {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => { if (timer.current !== undefined) clearTimeout(timer.current) }, [])
  const done = (): void => { setCopied(true); if (timer.current !== undefined) clearTimeout(timer.current); timer.current = setTimeout(() => { setCopied(false) }, 1400) }
  const copy = (): void => {
    if (navigator.clipboard !== undefined) { void navigator.clipboard.writeText(text).then(done, done); return }
    const area = document.createElement('textarea'); area.value = text; area.style.position = 'fixed'; area.style.opacity = '0'
    document.body.appendChild(area); area.select()
    try { document.execCommand('copy') } catch { /* ignore */ }
    area.remove(); done()
  }
  return <Button size="sm" onClick={copy} aria-label={copied ? gt('copied') : label} title={label} icon={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}>{copied ? gt('copied') : gt('copy')}</Button>
}

/** The file in a tab of its own, as a local copy: its address here is signed in as the person, and an address bar is for sharing. */
function openFile(id: string): void {
  const tab = window.open('about:blank', '_blank')
  if (tab === null) return
  void fetch(fileUrl(id)).then((r) => r.blob()).then((blob) => { tab.location.replace(URL.createObjectURL(blob)) }, () => { tab.close() })
}

const isTyping = (el: EventTarget | null): boolean => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable)

/* ---------------------------------- the view ---------------------------------- */

export interface DetailViewProps {
  assetId: string
  /** The current filtered list, in display order, and its total count on the server. */
  ids: readonly string[]
  total: number
  hasMore: boolean
  onMore: () => void
  list: Pick<GalleryList, 'update' | 'remove'>
  collections: readonly { id: string; name: string; count: number }[]
  onMeta: () => void
  scope: Scope
  onFilterWorkspace: (root: string, title: string) => void
  onHyperFrames: (ids: string[]) => void
  toast: (message: string, tone?: 'ok' | 'err') => void
}

export function DetailView({ assetId, ids, total, hasMore, onMore, list, collections, onMeta, scope, onFilterWorkspace, onHyperFrames, toast }: DetailViewProps): ReactElement {
  const root = useRef<HTMLDivElement>(null)
  const cached = useStore(assetCache, (s) => s[assetId])
  const { detail, error, setCollections } = useDetail(assetId)
  const asset = cached
  const index = ids.indexOf(assetId)
  const prevId = index > 0 ? ids[index - 1] : undefined
  const nextId = index >= 0 ? ids[index + 1] : undefined
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [tagText, setTagText] = useState('')
  const counts = useSessionCounts(asset?.sessionId)
  const sessionName = useHostName(asset?.sessionId)
  const rootTitle = useRootTitle(asset?.workspaceRoot)

  // Take focus on open and on every navigation, so the arrow keys / Esc work without a click first.
  useEffect(() => { root.current?.focus({ preventScroll: true }) }, [assetId])

  const go = useCallback((id: string | undefined) => { if (id !== undefined) openDetail(id) }, [])
  useEffect(() => { if (hasMore && index >= 0 && index >= ids.length - 4) onMore() }, [hasMore, index, ids.length, onMore])
  // Warm the neighbours so ←/→ feels instant.
  useEffect(() => {
    for (const id of [prevId, nextId]) {
      const a = id === undefined ? undefined : assetCache.get()[id]
      if (a !== undefined && a.kind === 'image') { const image = new Image(); image.src = fileUrl(a.id) }
    }
  }, [prevId, nextId])

  // Keys: ←/→ walk the list, Esc goes back. Listens on the document but ignores typing and open popovers/dialogs (they own their Esc).
  // The handler reads the neighbours from a ref, so it never goes stale between two quick key presses (key repeat).
  const nav = useRef({ prevId, nextId })
  nav.current = { prevId, nextId }
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (overlayOpen()) return
      if (event.key === 'Escape') {
        if (isTyping(event.target)) { (event.target as HTMLElement).blur(); return }
        event.preventDefault(); closeDetail(); return
      }
      if (isTyping(event.target)) return
      if (event.key === 'ArrowLeft') { event.preventDefault(); go(nav.current.prevId) }
      else if (event.key === 'ArrowRight') { event.preventDefault(); go(nav.current.nextId) }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey) }
  }, [go])

  const patch = (patchValue: Partial<AssetRecord>): void => { list.update(assetId, patchValue) }
  const remove = async (): Promise<void> => {
    if (asset === undefined) return
    setDeleting(true)
    try {
      await api.deleteAsset(asset.id)
      list.remove([asset.id]); detailCache.delete(asset.id); onMeta()
      toast(gt('deleted', { n: 1 }))
      setConfirmDelete(false)
      const next = nextId ?? prevId
      if (next !== undefined) openDetail(next); else closeDetail()
    } catch (e) { toast(errorText(e), 'err') } finally { setDeleting(false) }
  }
  const send = (target: SendTarget): void => { if (asset !== undefined) sendAssets(target, [asset]) }
  const doReuse = (): void => { if (asset !== undefined) void reuse(asset).then((mode) => { if (mode !== undefined) closeDetail(); else toast(gt('couldNotLoadDetail'), 'err') }) }
  const setTags = async (change: { add?: string[]; remove?: string[] }): Promise<void> => {
    try { const r = await api.tag(assetId, change); patch({ tags: r.tags }); onMeta() } catch (e) { toast(errorText(e), 'err') }
  }
  const toggleCollection = async (id: string, on: boolean): Promise<void> => {
    try {
      await api.toggleCollection(assetId, on ? { remove: id } : { add: id })
      setCollections(on ? (detail?.collections ?? []).filter((c) => c !== id) : [...(detail?.collections ?? []), id]); onMeta()
    } catch (e) { toast(errorText(e), 'err') }
  }
  const setRating = async (value: number): Promise<void> => {
    if (asset === undefined) return
    const next = asset.rating === value ? 0 : value
    patch({ rating: next })
    try { await api.patchAsset(assetId, { rating: next === 0 ? null : next }) } catch (e) { patch({ rating: asset.rating ?? 0 }); toast(errorText(e), 'err') }
  }

  const headerMenu: MenuEntry[] = [
    { id: 'hf', label: gt('makeVideoEdit'), icon: <IconLayers size={15} /> },
    { id: 'open', label: gt('openFile'), icon: <IconExternal size={15} /> },
  ]
  const onHeaderMenu = (id: string): void => {
    if (id === 'hf') onHyperFrames([assetId])
    else if (id === 'open') openFile(assetId)
  }

  if (asset === undefined) {
    return (
      <div ref={root} className="svgal-det" tabIndex={-1} data-gallery-detail="" role="region" aria-label={gt('details')}>
        <div className="svgal-det-view">
          <div className="svgal-det-top"><Button size="sm" onClick={closeDetail} icon={<IconArrowLeft size={16} />}>{gt('back')}</Button></div>
          <p className="svgal-muted svgal-viewer-msg">{error !== undefined ? `${gt('nothingToShow')} (${error})` : gt('loading')}</p>
        </div>
      </div>
    )
  }

  const video = asset.kind === 'video'
  const modelLabel = asset.modelId !== undefined ? labelOf(asset.modelId) : (asset.origin?.model ?? (asset.origin !== undefined ? (asset.origin.provider ?? gt('imported')) : gt('imported')))
  const provider = providerName(asset.provider ?? asset.origin?.provider)
  const params = paramsLine(asset.params)
  const lineage = detail === undefined ? undefined : buildLineage(asset.id, asset.kind, detail.nodes, detail.edges)
  const lineageCount = lineage === undefined ? 0 : lineage.parents.length + lineage.children.length
  const sessionTitle = asset.sessionId === undefined ? gt('noSession') : sessionName === undefined ? '…' : (sessionName ?? gt('sessionUnknown'))
  const countsText = counts === undefined ? undefined : [counts.images > 0 ? (counts.images === 1 ? gt('imageN') : gt('imagesN', { n: counts.images })) : undefined, counts.videos > 0 ? (counts.videos === 1 ? gt('videoN') : gt('videosN', { n: counts.videos })) : undefined].filter((x): x is string => x !== undefined).join(' · ')
  const canOpenChat = typeof sessionName === 'string' && studioBus.canOpenChat()
  const workspaceRoot = asset.workspaceRoot
  /** An imported asset's folder; a place has only its name. */
  const folder = workspaceRoot === undefined || placeOf(workspaceRoot) !== undefined ? undefined : workspaceRoot
  const wsActive = workspaceRoot !== undefined && scope.workspaceRoot === workspaceRoot

  return (
    <div ref={root} className="svgal-det" tabIndex={-1} data-gallery-detail="" data-asset-id={asset.id} role="region" aria-label={gt('details')}>
      <div className="svgal-det-view" style={asset.width !== undefined && asset.height !== undefined && asset.height > 0 ? ({ '--ar': String(asset.width / asset.height), '--most': `${String(asset.height * 2)}px` } as CSSProperties) : undefined}>
        <div className="svgal-det-top">
          <Button size="sm" onClick={closeDetail} aria-label={gt('backLabel')} data-gallery-back="" icon={<IconArrowLeft size={16} />}>{gt('back')}</Button>
          {index >= 0 && <span className="svgal-count" data-gallery-count="" aria-live="polite">{gt('positionOf', { n: index + 1, total: Math.max(total, ids.length) })}</span>}
        </div>
        <div className="svgal-pic">
        <Viewer key={asset.id} asset={asset} />
        {prevId !== undefined && <IconButton className="svgal-nav is-l" label={gt('previous')} onClick={() => { go(prevId) }} data-gallery-prev="" size="md" hierarchy="secondary" icon={<IconChevronLeft size={18} />} />}
        {nextId !== undefined && <IconButton className="svgal-nav is-r" label={gt('next')} onClick={() => { go(nextId) }} data-gallery-next="" size="md" hierarchy="secondary" icon={<IconChevronRight size={18} />} />}
        </div>
        <div className="svgal-acts" role="group" aria-label={gt('actions')} data-gallery-actions="">
          {asset.kind !== 'audio' && (<>
            {video
              ? <Button size="sm" onClick={() => { send('restyle') }} icon={<IconRestyle size={16} />}>{gt('qaRestyle')}</Button>
              : <Button size="sm" onClick={() => { send('edit') }} icon={<IconEdit size={16} />}>{gt('qaEdit')}</Button>}
            <Button size="sm" onClick={() => { send('enhance') }} icon={<IconEnhance size={16} />}>{gt('qaEnhance')}</Button>
            <Button size="sm" onClick={() => { send('video') }} icon={<IconVideo size={16} />}>{video ? gt('extend') : gt('animate')}</Button>
            {!video && <Button size="sm" disabled={!canSend('reference', asset)} onClick={() => { send('reference') }} icon={<IconImageSmall size={16} />}>{gt('useAsReference')}</Button>}
          </>)}
          <Button size="sm" onClick={doReuse} icon={<IconRetry size={16} />}>{gt('reuseSettings')}</Button>
          <ButtonLink hierarchy="tertiary" density="compact" href={fileUrl(asset.id)} download={`${asset.id}.${asset.ext}`} iconStart={<IconDownload size={16} />}>{gt('download')}</ButtonLink>
          <Button size="sm" onClick={() => { setConfirmDelete(true) }} icon={<IconTrash size={16} />}>{gt('delete')}</Button>
        </div>
      </div>

      <aside className="svgal-info" aria-label={gt('details')}>
        <div className="svgal-info-head">
          <h3>{gt('details')}</h3>
          <div className="svgal-info-tools">
            <IconButton label={asset.favorite ? gt('unfavourite') : gt('favourite')} aria-pressed={asset.favorite} icon={<IconHeart size={16} filled={asset.favorite} />} className={asset.favorite ? 'svgal-fav-on' : ''} onClick={() => { void toggleFavorite(asset, list.update) }} />
            <Menu label={gt('more')} items={headerMenu} onSelect={onHeaderMenu} side="bottom" align="end"><IconButton label={gt('more')} icon={<IconEllipsis size={16} />} /></Menu>
            <IconButton label={gt('closeDetail')} icon={<IconClose size={16} />} onClick={closeDetail} />
          </div>
        </div>

        <div className="svgal-info-body">
          {asset.kind !== 'audio' && asset.prompt !== undefined && asset.prompt !== '' && (
            <section className="svgal-sec">
              <h5><span>{gt('prompt')}</span><CopyButton text={asset.prompt} label={gt('copy')} /></h5>
              <p className="svgal-prompt" data-gallery-prompt="">{asset.prompt}</p>
              {asset.negativePrompt !== undefined && asset.negativePrompt !== '' && (<><h5 className="svgal-h5-sub"><span>{gt('negativePrompt')}</span></h5><p className="svgal-prompt svgal-prompt--dim">{asset.negativePrompt}</p></>)}
            </section>
          )}

          <dl className="svgal-kv" data-gallery-fields="">
            <dt>{gt('fieldModel')}</dt>
            <dd><span className="svgal-mono" aria-hidden="true">{monogram(modelLabel)}</span><span className="svgal-trunc">{modelLabel}</span>{provider !== undefined && <span className="svgal-dim">· {provider}</span>}</dd>
            {asset.origin !== undefined && <><dt>{gt('fieldSource')}</dt><dd>{gt('madeByTool', { tool: asset.origin.tool })}</dd></>}
            <dt>{gt('fieldSize')}</dt><dd>{sizeLine(asset)}{asset.bytes > 0 && <span className="svgal-dim"> · {bytes(asset.bytes)}</span>}</dd>
            {asset.seed !== undefined && <><dt>{gt('fieldSeed')}</dt><dd>{asset.seed}<IconButton label={gt('copySeed')} title={gt('copySeed')} onClick={() => { void navigator.clipboard?.writeText(String(asset.seed)) }} icon={<IconCopy size={13} />} /></dd></>}
            {params !== '' && <><dt>{gt('fieldParams')}</dt><dd>{params}</dd></>}
            <dt>{gt('fieldCreated')}</dt><dd>{createdLine(asset)}</dd>
          </dl>

          <section className="svgal-sec" data-gallery-session="">
            <h5><span>{gt('session')}</span></h5>
            <div className="svgal-card">
              <span className="svgal-card-ico"><IconChat size={18} /></span>
              <div className="svgal-card-t"><span className="svgal-trunc" data-session-title="">{sessionTitle}</span><small>{asset.sessionId === undefined ? gt('noSessionHint') : (countsText ?? '')}</small></div>
              {asset.sessionId !== undefined && <Button size="sm" variant="outline" icon={<IconExternal size={14} />} disabled={!canOpenChat} onClick={() => { studioBus.openChat(asset.sessionId!) }}>{gt('openChat')}</Button>}
            </div>
          </section>

          <section className="svgal-sec" data-gallery-workspace="">
            <h5><span>{gt('workspace')}</span></h5>
            <div className="svgal-card">
              <span className="svgal-card-ico"><IconFolder size={18} /></span>
              <div className="svgal-card-t"><span className="svgal-trunc">{workspaceRoot === undefined ? gt('noWorkspace') : rootTitle}</span><small title={folder}>{folder ?? ''}</small></div>
              {workspaceRoot !== undefined && <Button size="sm" variant="outline" title={gt('filterWorkspaceHint')} onClick={() => { onFilterWorkspace(workspaceRoot, rootTitle ?? '') }} aria-pressed={wsActive}>{gt('filter')}</Button>}
            </div>
          </section>

          {lineage !== undefined && lineageCount > 0 && (
            <section className="svgal-sec" data-gallery-lineage="">
              <h5><span>{gt('lineage')}</span></h5>
              <div className="svgal-lin">
                {[...lineage.parents.slice(0, 3), lineage.current, ...lineage.children.slice(0, 3)].map((item, i) => (
                  <span key={`${item.id}-${String(i)}`} className="svgal-lin-i">
                    {i > 0 && <span className="svgal-lin-arrow" aria-hidden="true">→</span>}
                    <button type="button" className={`svgal-lin-f${item.current === true ? ' is-cur' : ''}`} aria-current={item.current === true ? 'true' : undefined} onClick={() => { if (item.current !== true) openDetail(item.id) }} title={item.label}>
                      <img src={thumbUrl(item.id, 128)} alt="" draggable={false} /><span>{item.label}</span>
                    </button>
                  </span>
                ))}
                {lineage.parents.length > 3 && <span className="svgal-dim">{gt('moreN', { n: lineage.parents.length - 3 })}</span>}
                {lineage.children.length > 3 && <span className="svgal-dim">{gt('moreN', { n: lineage.children.length - 3 })}</span>}
              </div>
            </section>
          )}

          <section className="svgal-sec">
            <h5><span>{gt('fieldRating')}</span></h5>
            <div className="svgal-stars" role="group" aria-label={gt('fieldRating')}>
              {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" data-on={(asset.rating ?? 0) >= n ? '' : undefined} aria-label={`${String(n)} / 5`} aria-pressed={(asset.rating ?? 0) >= n} onClick={() => { void setRating(n) }}><IconStar size={16} filled={(asset.rating ?? 0) >= n} /></button>)}
            </div>
          </section>

          <section className="svgal-sec" data-gallery-tags="">
            <h5><span>{gt('tags')}</span></h5>
            <div className="svgal-tags">
              {asset.tags.map((tag) => <span key={tag} className="svgal-tag">{tag}<button type="button" className="svgal-untag" aria-label={gt('removeTag', { tag })} onClick={() => { void setTags({ remove: [tag] }) }}><IconClose size={11} /></button></span>)}
              <input className="svgal-tag-in" placeholder={gt('addTagPlaceholder')} aria-label={gt('addTag')} value={tagText} onChange={(event) => { setTagText(event.target.value) }}
                onKeyDown={(event) => { if (event.key === 'Enter' && tagText.trim() !== '') { void setTags({ add: [tagText.trim().toLowerCase()] }); setTagText('') } }} />
            </div>
          </section>

          {collections.length > 0 && (
            <section className="svgal-sec" data-gallery-collections="">
              <h5><span>{gt('collections')}</span></h5>
              <div className="svgal-tags">{collections.map((c) => { const on = detail?.collections.includes(c.id) ?? false; return <Chip key={c.id} aria-pressed={on} onClick={() => { void toggleCollection(c.id, on) }} icon={on && <IconCheck size={12} />}>{c.name}</Chip> })}</div>
            </section>
          )}
        </div>
      </aside>

      <ConfirmDialog open={confirmDelete} title={gt('deleteOne')} body={gt('confirmDeleteBody')} busy={deleting} onConfirm={() => { void remove() }} onClose={() => { setConfirmDelete(false) }} />
    </div>
  )
}

/** Open the Studio at the gallery detail of an asset (used by tests and by other modes through the store). */
export function showDetail(id: string): void { setMode('gallery'); openDetail(id) }
