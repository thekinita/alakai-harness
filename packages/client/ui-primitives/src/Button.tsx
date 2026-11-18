/** Native action button with Pajamas visual variants. */

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import clsx from 'clsx'
import css from './Button.module.css'

/** Pajamas action treatments for confirm, tertiary, outlined default, and toolbar actions. */
export type ButtonVariant = 'primary' | 'ghost' | 'outline' | 'toolbar'

type ButtonProps = {
  variant?: ButtonVariant
  size?: 'md' | 'sm'
  icon?: ReactNode
  className?: string | undefined
  children?: ReactNode
} & ButtonHTMLAttributes<HTMLButtonElement>

/**
 * Render a button.
 * @param props.variant - defaults to 'ghost'; outlined buttons use a DPR-aware inset stroke.
 * @param props.size - 'md' starts at 36px, 'sm' at 28px. Long labels may wrap.
 * @param props.icon - optional leading 16px icon node.
 * @param ref - native button for focus management and overlay anchors.
 * @returns the native button. The caller supplies the accessible name, pending indicator, and disabled state.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({
  variant = 'ghost', size = 'md', type = 'button', icon, className, children, ...rest
}, ref) {
  return (
    <button ref={ref} type={type} className={clsx(css.button, css[variant], css[size], className)} {...rest}>
      {icon != null && <span className={css.icon}>{icon}</span>}
      {children}
    </button>
  )
})
