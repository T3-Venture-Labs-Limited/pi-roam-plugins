// Popover for one input slot: Upload, Paste, and a grid of recent assets ("From Gallery", this chat's first).
import { Button, Popover } from '../../kit/index.ts'
import { thumbUrl, posterUrl } from '../workbench/api.ts'
import type { AssetRecord } from '../workbench/types.ts'
import { gridKeyDown } from './grid-nav.ts'
import { useRecentAssets } from './hooks.ts'
import { prt } from './i18n.ts'
import { IconCheck, IconClipboard, IconUpload } from './icons.tsx'
import { DRAG_MIME } from './AttachmentTiles.tsx'
import { slotAssetIds, type SlotSpec } from './logic.ts'
import type { ModeDraft } from '../page/studio-store.ts'

export interface SlotPickerProps {
  slot: SlotSpec
  anchor: HTMLElement
  draft: ModeDraft
  sessionId: string | undefined
  onClose: () => void
  onUpload: () => void
  onPaste: () => void
  onPick: (asset: AssetRecord) => void
}

export function SlotPicker({ slot, anchor, draft, sessionId, onClose, onUpload, onPaste, onPick }: SlotPickerProps) {
  const recent = useRecentAssets(slot.accepts, sessionId, true)
  const chosen = new Set(slotAssetIds(slot, draft))
  return (
    <Popover open anchor={anchor} onOpenChange={(open) => { if (!open) onClose() }} side="top" align="start" label={prt('addTile', { slot: prt(slot.label) })} style={{ width: 340 }}>
      <div className="svp-pop">
        <div className="svp-opts" style={{ padding: '2px 4px 4px' }}>
          <Button size="sm" variant="outline" data-autofocus="" onClick={onUpload} icon={<IconUpload size={16} />}>{prt('pickUpload')}</Button>
          <Button size="sm" variant="outline" onClick={onPaste} icon={<IconClipboard size={16} />}>{prt('pickPaste')}</Button>
        </div>
        <div className="svp-pop-head">{prt('pickGallery')} · {recent.scoped ? prt('pickRecentSession') : prt('pickRecent')}</div>
        <div className="svp-pickgrid" role="listbox" aria-label={prt('pickGallery')} aria-multiselectable={slot.multiple} onKeyDown={(e) => { gridKeyDown(e, 5) }}>
          {recent.items.map((a) => (
            <button key={a.id} type="button" role="option" aria-selected={chosen.has(a.id)} data-nav="" className="svp-pick" title={a.title ?? a.prompt ?? a.id}
              draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG_MIME, a.id); e.dataTransfer.effectAllowed = 'copy' }}
              onClick={() => { onPick(a) }}>
              <img src={a.kind === 'video' ? posterUrl(a.id) : thumbUrl(a.id, 128)} alt="" draggable={false} />
              {chosen.has(a.id) && <span className="svp-pick-check"><IconCheck size={12} /></span>}
            </button>
          ))}
          {recent.items.length === 0 && <div className="svp-empty" style={{ gridColumn: '1 / -1' }}>{recent.loading ? prt('pickLoading') : prt('pickEmpty')}</div>}
        </div>
      </div>
    </Popover>
  )
}
