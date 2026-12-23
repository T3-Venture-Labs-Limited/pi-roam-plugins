// The arrow keys' walk over a list's enabled rows.
export interface NavItem {
  disabled?: boolean | undefined
  /** The row's words. */
  text: string
}

/** Next enabled index from `from` in `step` direction (wrapping), or -1 when nothing is enabled. `from` may be -1. */
export function stepIndex(items: readonly NavItem[], from: number, step: 1 | -1, wrap = true): number {
  const count = items.length
  if (count === 0) return -1
  let index = from
  for (let n = 0; n < count; n += 1) {
    index += step
    if (index < 0 || index >= count) {
      if (!wrap) return -1
      index = (index + count) % count
    }
    if (items[index]?.disabled !== true) return index
  }
  return -1
}

/** `index` if enabled, else the closest enabled row (searching backwards first, then forwards), or -1. */
export function nearestEnabled(items: readonly NavItem[], index: number): number {
  for (let d = 0; d < items.length; d += 1) {
    if (items[index - d] !== undefined && items[index - d]?.disabled !== true) return index - d
    if (items[index + d] !== undefined && items[index + d]?.disabled !== true) return index + d
  }
  return -1
}
