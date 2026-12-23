// A labelled line of text: Pi's field and input.
import { Field, Input } from '@earendil-works/elanor-react'

export interface TextFieldProps { label: string; value: string; onChange: (value: string) => void; onEnter?: () => void; placeholder?: string; error?: string | undefined; autoFocus?: boolean; maxLength?: number }
export function TextField({ label, value, onChange, onEnter, placeholder, error, autoFocus = false, maxLength }: TextFieldProps) {
  return (
    <Field.Root invalid={error !== undefined}>
      <Field.Label>{label}</Field.Label>
      <Input autoComplete="off" value={value} placeholder={placeholder} autoFocus={autoFocus} maxLength={maxLength} onValueChange={(next: string) => { onChange(next) }} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); onEnter?.() } }} />
      {error !== undefined && <Field.Description>{error}</Field.Description>}
    </Field.Root>
  )
}
