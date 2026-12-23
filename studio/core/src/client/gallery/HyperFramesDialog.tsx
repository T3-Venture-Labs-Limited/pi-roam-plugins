// "Make a video edit (HyperFrames)": the existing hand-off, unchanged. The old HyperFramesPane (project list, "new project from these clips",
// embedded preview, import renders) runs inside a dialog; it needs the workbench context, provided here.
import { useMemo, type ReactElement } from 'react'
import { Modal } from '../../kit/index.ts'
import { WorkbenchContext, type WorkbenchApi } from '../workbench/ctx.tsx'
import { HyperFramesPane } from '../workbench/hyperframes.tsx'
import { gt } from './i18n.ts'

const noop = (): void => undefined

export function HyperFramesDialog({ clipIds, onClose, toast }: { clipIds: string[] | undefined; onClose: () => void; toast: (message: string, tone?: 'ok' | 'err') => void }): ReactElement | null {
  const open = clipIds !== undefined
  const api = useMemo<WorkbenchApi>(() => ({ go: () => undefined, openAsset: () => undefined, compose: () => undefined, hyperframes: () => undefined, toast, wide: true }), [toast])
  if (!open) return null
  return (
    <Modal open onClose={onClose} title={gt('videoEditTitle')} closeLabel={gt('close')} className="svgal-dialog svgal-dialog--xl">
      <WorkbenchContext.Provider value={api}>
        <div className="st-root svgal-hf"><HyperFramesPane clipIds={clipIds} onClipsConsumed={noop} /></div>
      </WorkbenchContext.Provider>
    </Modal>
  )
}
