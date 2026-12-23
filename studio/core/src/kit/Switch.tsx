// Pi's switch. `label` has no default, so a render site cannot ship it without an accessible name.
import { Switch as PiSwitch } from '@earendil-works/elanor-react'

export interface SwitchProps { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; title?: string | undefined }
export function Switch({ checked, onChange, label, disabled = false, title }: SwitchProps) {
  return <PiSwitch.Root checked={checked} aria-label={label} title={title} disabled={disabled} onCheckedChange={(next: boolean) => { onChange(next) }}><PiSwitch.Thumb /></PiSwitch.Root>
}
