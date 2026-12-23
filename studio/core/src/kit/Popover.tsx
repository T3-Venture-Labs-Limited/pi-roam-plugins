// Pi's popover against any element of the page, open as its owner says. The element counts as inside: pressing it is its own business.
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Popover as PiPopover } from '@earendil-works/elanor-react'
import { cx } from './cx.ts'
import { resolveAnchor, type AnchorLike } from './dom.ts'

export type { AnchorLike } from './dom.ts'
export type PopoverSide = 'top' | 'bottom' | 'left' | 'right'
export type PopoverAlign = 'start' | 'center' | 'end'

export interface PopoverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** What it is placed against. */
  anchor: AnchorLike
  children?: ReactNode
  side?: PopoverSide
  align?: PopoverAlign
  /** Accessible name. */
  label?: string | undefined
  /** Where the focus goes on opening: the marked (`data-autofocus`) or first control, or the card itself. */
  initialFocus?: 'first' | 'container'
  className?: string | undefined
  style?: CSSProperties | undefined
  onKeyDown?: ((event: KeyboardEvent<HTMLDivElement>) => void) | undefined
}

export function Popover({ open, onOpenChange, anchor, children, side = 'bottom', align = 'start', label, initialFocus = 'first', className, style, onKeyDown }: PopoverProps) {
  const id = useId()
  const card = useRef<HTMLDivElement>(null)
  // The anchor may be any element, so it is told here what a trigger of Pi's is told by itself.
  useEffect(() => {
    const trigger = resolveAnchor(anchor)
    if (!open || trigger === null) return
    trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-expanded', 'true'); trigger.setAttribute('aria-controls', id)
    return () => { trigger.setAttribute('aria-expanded', 'false'); if (trigger.getAttribute('aria-controls') === id) trigger.removeAttribute('aria-controls') }
  }, [open, anchor, id])
  return (
    <PiPopover.Root open={open} onOpenChange={(next: boolean, details) => {
      const target = details.event.target
      if (!next && details.reason === 'outside-press' && target instanceof Node && resolveAnchor(anchor)?.contains(target) === true) { details.cancel(); return }
      onOpenChange(next)
    }}>
      <PiPopover.Portal>
        <PiPopover.Positioner className="stk-popover-place" anchor={() => resolveAnchor(anchor)} side={side} align={align} sideOffset={8} collisionPadding={12}>
          <PiPopover.Popup ref={card} id={id} aria-label={label} className={cx('stk-popover', className)} style={style}
            initialFocus={() => (initialFocus === 'container' ? card.current : card.current?.querySelector<HTMLElement>('[data-autofocus]') ?? true)} finalFocus={() => resolveAnchor(anchor)}
            // React bubbles a portal's events through the React tree: keys and presses in here are not its owner's.
            onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => { onKeyDown?.(event); event.stopPropagation() }} onClick={(event) => { event.stopPropagation() }}>
            {children}
          </PiPopover.Popup>
        </PiPopover.Positioner>
      </PiPopover.Portal>
    </PiPopover.Root>
  )
}

/** Open state plus an anchor ref and a click toggle: `<button {...triggerProps}>` and `<Popover anchor={anchorRef} …>`. */
export function useDisclosure(initial = false) {
  const [open, setOpen] = useState(initial)
  const anchorRef = useRef<HTMLElement | null>(null)
  const toggle = useCallback(() => setOpen((value) => !value), [])
  const close = useCallback(() => setOpen(false), [])
  return { open, setOpen, anchorRef, toggle, close, triggerProps: { ref: anchorRef as RefObject<never>, onClick: toggle } }
}
