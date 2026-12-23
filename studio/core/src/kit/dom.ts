// Small DOM helpers shared by the kit's controls.
import type { MutableRefObject, Ref, RefObject } from 'react'

/** Assign one node to several refs (callback or object). */
export function setRef<T>(ref: Ref<T> | undefined, node: T | null): void {
  if (typeof ref === 'function') ref(node)
  else if (ref != null) (ref as MutableRefObject<T | null>).current = node
}

/** Anchor accepted by overlay primitives: a ref, an element, or nothing yet. */
export type AnchorLike = RefObject<HTMLElement | null> | HTMLElement | null | undefined

export function resolveAnchor(anchor: AnchorLike): HTMLElement | null {
  if (anchor == null) return null
  return anchor instanceof HTMLElement ? anchor : anchor.current
}

/** Collapse to a single string for filtering: lower-case, trimmed. */
export function norm(text: string): string {
  return text.trim().toLocaleLowerCase()
}

/** Whether a popover, a menu or a window lies over the page: the page's own keys wait while one does. */
export function overlayOpen(): boolean {
  return document.querySelector('.stk-popover, .stk-menu, [role="dialog"][aria-modal="true"]') !== null
}
