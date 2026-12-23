// Pi's window over the page: Escape, the close button and a press outside close it, focus stays in it and goes back after. Mark the control
// that takes the focus with `data-modal-autofocus`.
import { useRef, type ReactNode } from 'react'
import { Modal as PiModal } from '@earendil-works/elanor-react'
import { IconButton } from './Button.tsx'
import { cx } from './cx.ts'
import { IconClose } from './icons.tsx'

export interface ModalProps { open: boolean; onClose: () => void; title: string; closeLabel: string; description?: string; children?: ReactNode; /** Action row (Cancel / Save). */ footer?: ReactNode; className?: string }
export function Modal({ open, onClose, title, closeLabel, description, children, footer, className }: ModalProps) {
  const popup = useRef<HTMLDivElement>(null)
  return (
    <PiModal.Root open={open} onOpenChange={(next: boolean) => { if (!next) onClose() }}>
      <PiModal.Portal>
        <PiModal.Backdrop />
        <PiModal.Viewport>
          <PiModal.Popup ref={popup} aria-modal="true" className={cx('stk-modal', className)} initialFocus={() => popup.current?.querySelector<HTMLElement>('[data-modal-autofocus]') ?? true}>
            <div className="stk-modal__head"><PiModal.Title>{title}</PiModal.Title><IconButton label={closeLabel} icon={<IconClose size={16} />} onClick={onClose} /></div>
            {description !== undefined && description !== '' && <PiModal.Description>{description}</PiModal.Description>}
            {children !== undefined && <PiModal.Body>{children}</PiModal.Body>}
            {footer !== undefined && <PiModal.Actions>{footer}</PiModal.Actions>}
          </PiModal.Popup>
        </PiModal.Viewport>
      </PiModal.Portal>
    </PiModal.Root>
  )
}
