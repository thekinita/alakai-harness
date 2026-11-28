/** Shared indeterminate loading feedback for document reads and rendering. */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import { StateDot } from '@alakai-harness/alakai-client-ui-primitives'
import css from './LoadingIndicator.module.css'

/**
 * @param props - localized accessible name and compact inline placement for additional pages.
 * @returns a bare centered spinner or compact inline loading feedback.
 */
export function LoadingIndicator({ label, inline = false }: {
  label: string
  inline?: boolean
}): ReactNode {
  return <span className={clsx(css.loading, inline && css.inline)} role="status" aria-label={label} data-document-loading>
    <StateDot state="ongoing" size={inline ? 14 : 28} />
  </span>
}
