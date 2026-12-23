// Button and IconButton: Pi's own (Elanor), by the names this page has for their looks.
import type { ReactNode } from 'react'
import { Button as PiButton, IconButton as PiIconButton, type ButtonProps as PiButtonProps, type IconButtonProps as PiIconButtonProps } from '@earendil-works/elanor-react'
import { cx } from './cx.ts'

export type ButtonVariant = 'primary' | 'ghost' | 'outline' | 'danger'
const LOOK = { primary: { hierarchy: 'primary' }, ghost: { hierarchy: 'tertiary' }, outline: { hierarchy: 'secondary' }, danger: { hierarchy: 'primary', semantic: 'negative' } } as const satisfies Record<ButtonVariant, Pick<PiButtonProps, 'hierarchy' | 'semantic'>>

export type ButtonProps = Omit<PiButtonProps, 'hierarchy' | 'semantic' | 'density' | 'iconStart' | 'iconEnd'> & { variant?: ButtonVariant; size?: 'md' | 'sm'; icon?: ReactNode }
export function Button({ variant = 'ghost', size = 'md', icon, ...rest }: ButtonProps) {
  return <PiButton {...LOOK[variant]} density={size === 'sm' && variant === 'ghost' ? 'compact' : 'default'} iconStart={icon} {...rest} />
}

export type IconButtonProps = Omit<PiIconButtonProps, 'density' | 'aria-label' | 'children' | 'className'> & {
  className?: string
  /** Required accessible name: an icon-only control must never ship without one. */
  label: string
  icon: ReactNode
  size?: 'md' | 'sm'
}
/** Icon-only button; pass `aria-pressed` for a toggle. */
export function IconButton({ label, icon, size = 'sm', title, className, ...rest }: IconButtonProps) {
  return <PiIconButton aria-label={label} title={title ?? label} className={cx('stk-on', className)} density={size === 'md' ? 'default' : 'compact'} {...rest}>{icon}</PiIconButton>
}
