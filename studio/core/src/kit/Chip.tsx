// Chip: a small button of Pi's that shows a value or is a filter, on while `aria-pressed`. ChipSelect pairs one with a menu (short lists) or a
// searchable list and shows the chosen value on it.
import type { ReactNode } from 'react'
import { Button as PiButton, type ButtonProps as PiButtonProps } from '@earendil-works/elanor-react'
import { Combobox } from './Combobox.tsx'
import type { ComboboxOption } from './Combobox.tsx'
import { cx } from './cx.ts'
import { IconChevronDown } from './icons.tsx'
import { Menu } from './Menu.tsx'
import type { PopoverAlign, PopoverSide } from './Popover.tsx'

export type ChipProps = Omit<PiButtonProps, 'hierarchy' | 'semantic' | 'density' | 'iconStart' | 'iconEnd' | 'className'> & {
  icon?: ReactNode
  /** Show the trailing chevron (a chip that opens a popup). */
  chevron?: boolean
  /** A value is set, or a filter is on. */
  selected?: boolean
  className?: string | undefined
}

export function Chip({ icon, chevron = false, selected = false, className, children, ...rest }: ChipProps) {
  return (
    <PiButton hierarchy="tertiary" density="compact" className={cx('stk-chip', className)} data-selected={selected ? '' : undefined} iconStart={icon} iconEnd={chevron ? <IconChevronDown size={14} /> : undefined} {...rest}>
      {children != null && <span className="stk-chip__label">{children}</span>}
    </PiButton>
  )
}

export interface ChipSelectOption<V extends string = string> extends ComboboxOption {
  value: V
  icon?: ReactNode
  description?: ReactNode
}

export interface ChipSelectProps<V extends string> {
  value: V | undefined
  onChange: (value: V) => void
  options: readonly ChipSelectOption<V>[]
  /** What the chip controls ("Aspect ratio"); becomes part of its accessible name and the popup's name. */
  label: string
  /** Leading icon of the chip. */
  icon?: ReactNode
  /** Shown when nothing is selected. */
  placeholder?: string
  /** Custom chip content for the selected option. */
  renderValue?: (option: ChipSelectOption<V>) => ReactNode
  /** Use a searchable list (Combobox) instead of a menu. */
  searchable?: boolean
  side?: PopoverSide
  align?: PopoverAlign
  disabled?: boolean
  /** Popup width for the searchable list (default 320). */
  width?: number | string
  className?: string | undefined
  /** Body of a searchable popup row; defaults to the label. */
  renderOption?: (option: ChipSelectOption<V>, state: { active: boolean; selected: boolean }) => ReactNode
  optionHeight?: number | ((option: ChipSelectOption<V>) => number)
  footer?: ReactNode
}

export function ChipSelect<V extends string>({
  value, onChange, options, label, icon, placeholder = 'Select', renderValue, searchable = false, side = 'top', align = 'start',
  disabled = false, width, className, renderOption, optionHeight, footer,
}: ChipSelectProps<V>) {
  const selected = options.find((option) => option.value === value)
  const shown = selected === undefined ? placeholder : renderValue?.(selected) ?? selected.label
  const name = `${label}: ${selected?.label ?? placeholder}`
  const chip = (
    <Chip icon={icon ?? selected?.icon} chevron selected={selected !== undefined} disabled={disabled} aria-label={name} className={className}>
      {shown}
    </Chip>
  )
  if (searchable) {
    return (
      <Combobox<ChipSelectOption<V>>
        options={options}
        value={value}
        label={label}
        side={side}
        align={align}
        {...(width === undefined ? {} : { width })}
        {...(renderOption === undefined ? {} : { renderOption })}
        {...(optionHeight === undefined ? {} : { optionHeight })}
        {...(footer === undefined ? {} : { footer })}
        onChange={(next) => onChange(next as V)}
      >
        {chip}
      </Combobox>
    )
  }
  return (
    <Menu
      label={label}
      side={side}
      align={align}
      items={options.map((option) => ({
        id: option.value,
        label: option.label,
        kind: 'radio' as const,
        checked: option.value === value,
        ...(option.icon === undefined ? {} : { icon: option.icon }),
        ...(option.description === undefined ? {} : { description: option.description }),
        ...(option.disabled === undefined ? {} : { disabled: option.disabled }),
      }))}
      onSelect={(id) => onChange(id as V)}
    >
      {chip}
    </Menu>
  )
}
