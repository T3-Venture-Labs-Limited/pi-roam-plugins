// Pi's tooltip around one element, for a control whose words don't fit.
import type { ReactElement } from 'react'
import { Tooltip as PiTooltip } from '@earendil-works/elanor-react'

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right'
export interface TooltipProps { label: string; side?: TooltipSide; disabled?: boolean; children: ReactElement }
export function Tooltip({ label, side = 'bottom', disabled = false, children }: TooltipProps) {
  return (
    <PiTooltip.Root disabled={disabled}>
      <PiTooltip.Trigger render={children} />
      <PiTooltip.Portal><PiTooltip.Positioner side={side}><PiTooltip.Popup>{label}</PiTooltip.Popup></PiTooltip.Positioner></PiTooltip.Portal>
    </PiTooltip.Root>
  )
}
