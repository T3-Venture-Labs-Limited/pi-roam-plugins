// Action row under a result: Reuse settings · Variations · Copy prompt · Download all · Delete, then "Send to" buttons.
// Exported for the modes team (edit / enhance / restyle reuse it with `variant` and `hide`).
import { Button } from '../../kit/index.ts'
import { useState, type ReactNode } from 'react'
import { reuse, type MakeMode } from '../page/studio-store.ts'
import type { AssetRecord, JobView } from '../workbench/types.ts'
import { IconEdit, IconEnhance, IconRestyle, IconRetry, IconVideo } from '../page/icons.tsx'
import { copyText, downloadAll, sendAssetTo, sendTargets, startVariation, type SendTarget } from './actions.ts'
import { useDeleteFlow } from './delete-flow.tsx'
import { ts } from './i18n.ts'
import { IconCopy, IconDownload, IconExtend, IconImagePlus, IconTrash, IconVariations } from './icons.tsx'
import { errorMessage, toast } from './toast.tsx'

export type ActionId = 'reuse' | 'variations' | 'copyPrompt' | 'download' | 'delete'

export interface ResultActionsProps {
  mode: MakeMode
  /** Finished records of the batch (not-yet-loaded ones omitted). */
  assets: readonly AssetRecord[]
  /** The job that made the batch, when known (Reuse settings / Variations use its stored request). */
  job?: JobView | undefined
  /** The asset "Send to" acts on when the batch has several (the one the user touched last); defaults to the first. */
  focusId?: string | undefined
  /** Hide some of the standard actions (e.g. Variations in a mode that has no meaning for it). */
  hide?: readonly ActionId[]
  /** Which "Send to" targets to show; default by the asset kind. */
  targets?: readonly SendTarget[]
  /** Extra buttons placed before "Send to". */
  extra?: ReactNode
  onDeleted?: ((ids: string[]) => void) | undefined
}

const TARGET_ICON: Record<SendTarget, ReactNode> = {
  video: <IconVideo size={15} />, edit: <IconEdit size={15} />, enhance: <IconEnhance size={15} />, restyle: <IconRestyle size={15} />, extend: <IconExtend size={15} />, reference: <IconImagePlus size={15} />,
}
const TARGET_LABEL: Record<SendTarget, 'toVideo' | 'toEdit' | 'toEnhance' | 'toRestyle' | 'extend' | 'useAsReference'> = {
  video: 'toVideo', edit: 'toEdit', enhance: 'toEnhance', restyle: 'toRestyle', extend: 'extend', reference: 'useAsReference',
}

export function ResultActions({ mode, assets, job, focusId, hide = [], targets, extra, onDeleted }: ResultActionsProps) {
  const [busy, setBusy] = useState<ActionId | undefined>()
  const { ask, dialog } = useDeleteFlow(mode, onDeleted)
  const first = assets[0]
  const target = assets.find((a) => a.id === focusId) ?? first
  const jobId = job?.id ?? first?.jobId
  const prompt = first?.prompt ?? job?.prompt
  if (first === undefined) return null
  const shown = (id: ActionId): boolean => !hide.includes(id)

  const guard = async (id: ActionId, fn: () => Promise<void>, failure: string): Promise<void> => {
    if (busy !== undefined) return
    setBusy(id)
    try { await fn() } catch (error) { toast(errorMessage(error, failure), 'error') } finally { setBusy(undefined) }
  }
  const doReuse = (): Promise<void> => guard('reuse', async () => { if ((await reuse(job ?? first)) === undefined) toast(ts('reuseFailed'), 'error') }, ts('reuseFailed'))
  const doVariations = (): Promise<void> => guard('variations', async () => {
    if ((await startVariation(mode, jobId)) === undefined) toast(ts('variationsFailed'), 'error'); else toast(ts('variationsStarted'))
  }, ts('variationsFailed'))
  const doCopy = (): Promise<void> => guard('copyPrompt', async () => { const ok = prompt !== undefined && (await copyText(prompt)); toast(ok ? ts('promptCopied') : ts('copyFailed'), ok ? 'ok' : 'error') }, ts('copyFailed'))
  const doDownload = (): Promise<void> => guard('download', () => downloadAll(assets), ts('downloadFailed'))
  const kinds = targets ?? sendTargets(first.kind)

  return (
    <div className="svs-actions" role="group" aria-label={ts('actions')} data-actions="">
      <div className="svs-act-l">
        {shown('reuse') && <Button size="sm" data-action="reuse" title={ts('reuse')} aria-label={ts('reuse')} disabled={busy !== undefined} onClick={() => { void doReuse() }} icon={<IconRetry size={15} />}>{ts('reuse')}</Button>}
        {shown('variations') && <Button size="sm" data-action="variations" title={ts('variations')} aria-label={ts('variations')} disabled={busy !== undefined || jobId === undefined} onClick={() => { void doVariations() }} icon={<IconVariations size={15} />}>{ts('variations')}</Button>}
        {shown('copyPrompt') && <Button size="sm" data-action="copy-prompt" title={ts('copyPrompt')} aria-label={ts('copyPrompt')} disabled={prompt === undefined || prompt === ''} onClick={() => { void doCopy() }} icon={<IconCopy size={15} />}>{ts('copyPrompt')}</Button>}
        {shown('download') && <Button size="sm" data-action="download" title={assets.length > 1 ? ts('downloadAll') : ts('download')} aria-label={assets.length > 1 ? ts('downloadAll') : ts('download')} disabled={busy !== undefined} onClick={() => { void doDownload() }} icon={<IconDownload size={15} />}>{assets.length > 1 ? ts('downloadAll') : ts('download')}</Button>}
        {shown('delete') && <Button size="sm" data-action="delete" title={ts('delete')} aria-label={ts('delete')} onClick={() => { ask(assets) }} icon={<IconTrash size={15} />}>{ts('delete')}</Button>}
        {extra}
      </div>
      {kinds.length > 0 && target !== undefined && (
        <div className="svs-sendto" role="group" aria-label={ts('sendTo')}>
          <span className="svs-sendto-l">{ts('sendTo')}</span>
          {kinds.map((kind) => (
            <Button size="sm" variant="outline" key={kind} data-send={kind} title={ts(TARGET_LABEL[kind])} aria-label={ts(TARGET_LABEL[kind])} onClick={() => { sendAssetTo(kind, target) }} icon={TARGET_ICON[kind]}>{ts(TARGET_LABEL[kind])}</Button>
          ))}
        </div>
      )}
      {dialog}
    </div>
  )
}
