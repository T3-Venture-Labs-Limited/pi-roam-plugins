// Pi's segmented control for one of a few choices, all in sight. Arrow keys walk, Enter and Space choose.
import type { ReactNode } from 'react'
import { SegmentedControl as PiSegmented } from '@earendil-works/elanor-react'

export interface SegmentedControlOption<Value extends string> { value: Value; label: string; disabled?: boolean; title?: string; icon?: ReactNode; /** After the label ("All sessions 148"); read as part of the name. */ count?: number | string }
export interface SegmentedControlProps<Value extends string> {
  /** Base id: each choice is `<id>-<value>`. */
  id: string
  value: Value
  options: readonly SegmentedControlOption<Value>[]
  onChange: (next: Value) => void
  label: string
  disabled?: boolean
  className?: string | undefined
}

/** `onChange` never fires with the value already chosen; there is always one. */
export function SegmentedControl<Value extends string>({ id, value, options, onChange, label, disabled = false, className }: SegmentedControlProps<Value>) {
  return (
    <PiSegmented.Root<Value> aria-label={label} className={className} density="compact" disabled={disabled} value={[value]} onValueChange={(next: Value[]) => { if (next[0] !== undefined && next[0] !== value) onChange(next[0]) }}>
      {options.map((option) => (
        <PiSegmented.Item key={option.value} id={`${id}-${option.value}`} value={option.value} disabled={option.disabled === true} title={option.title}>
          {option.icon}{option.label}{option.count != null && <span className="stk-count">{option.count}</span>}
        </PiSegmented.Item>
      ))}
    </PiSegmented.Root>
  )
}
