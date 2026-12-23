// Pi's menu from a list of rows: items, checkable items, sections, headings and separators.
import type { ReactElement, ReactNode } from 'react'
import { Menu as PiMenu } from '@earendil-works/elanor-react'
import { IconCheck } from './icons.tsx'
import type { PopoverAlign, PopoverSide } from './Popover.tsx'
import { useControllable } from './use-controllable.ts'

export interface MenuItemSpec {
  id: string
  label: ReactNode
  /** Plain text for typing ahead; defaults to `label` when it is a string. */
  textValue?: string
  icon?: ReactNode
  /** Second line under the label. */
  description?: ReactNode
  /** Trailing hint such as a key. */
  shortcut?: ReactNode
  disabled?: boolean
  danger?: boolean
  /** `checkbox` and `radio` rows show a check while `checked`; the owner holds the state. A checkbox keeps the menu open. */
  kind?: 'item' | 'checkbox' | 'radio'
  checked?: boolean
}
export interface MenuSeparator { type: 'separator'; id: string }
/** A line of words among the rows. */
export interface MenuLabel { type: 'label'; id: string; text: string }
export interface MenuSection { type: 'section'; id: string; label: string; items: readonly MenuItemSpec[] }
export type MenuEntry = MenuItemSpec | MenuSeparator | MenuLabel | MenuSection

const ROLE = { item: 'menuitem', checkbox: 'menuitemcheckbox', radio: 'menuitemradio' } as const

export interface MenuProps {
  /** The trigger element. */
  children: ReactElement
  items: readonly MenuEntry[]
  onSelect: (id: string, item: MenuItemSpec) => void
  label: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  side?: PopoverSide
  align?: PopoverAlign
}

export function Menu({ children, items, onSelect, label, open: openProp, onOpenChange, side = 'bottom', align = 'start' }: MenuProps) {
  const [open, setOpen] = useControllable(openProp, false, onOpenChange)
  const row = (item: MenuItemSpec): ReactNode => {
    const kind = item.kind ?? 'item'
    const end = item.shortcut != null || item.checked === true ? <>{item.shortcut}{item.checked === true && <IconCheck size={16} />}</> : undefined
    return (
      <PiMenu.Item key={item.id} role={ROLE[kind]} aria-checked={kind === 'item' ? undefined : item.checked === true} disabled={item.disabled === true} label={item.textValue ?? (typeof item.label === 'string' ? item.label : '')} closeOnClick={kind !== 'checkbox'}
        className={item.danger === true ? 'stk-danger' : undefined} icon={item.icon} endAdornment={end} onClick={() => { onSelect(item.id, item) }}>
        {item.description == null ? item.label : <span className="stk-two">{item.label}<small>{item.description}</small></span>}
      </PiMenu.Item>
    )
  }
  return (
    <PiMenu.Root open={open} onOpenChange={(next: boolean) => { setOpen(next) }}>
      <PiMenu.Trigger render={children} />
      <PiMenu.Portal>
        <PiMenu.Positioner className="stk-popover-place" side={side} align={align} sideOffset={8} collisionPadding={12}>
          <PiMenu.Popup aria-label={label} className="stk-menu" data-studio-menu="" onClick={(event) => { event.stopPropagation() }}>
            {items.map((entry) => {
              if (!('type' in entry)) return row(entry)
              if (entry.type === 'separator') return <PiMenu.Separator key={entry.id} />
              if (entry.type === 'label') return <p key={entry.id} role="presentation" className="stk-note">{entry.text}</p>
              return <PiMenu.Group key={entry.id}><PiMenu.GroupLabel>{entry.label}</PiMenu.GroupLabel>{entry.items.map(row)}</PiMenu.Group>
            })}
          </PiMenu.Popup>
        </PiMenu.Positioner>
      </PiMenu.Portal>
    </PiMenu.Root>
  )
}
