import { createPortal } from 'react-dom'
import { IconPaperclipOutlineRegular, IconWarningOutlineRegular } from '@alakai-harness/alakai-client-ui-primitives'
import css from './DropOverlay.module.css'

/** Drop-overlay strings the owner resolves from its own locale namespace. */
export interface DropOverlayLabels {
  /** Headline inviting the drop, or naming why it is unavailable. */
  title: string
  /** Limits line under the title; shown only while drops are accepted. */
  desc?: string | undefined
}

/**
 * Full-viewport invitation shown while a file drag is over the page.
 * Decoration only: `pointer-events: none` keeps
 * drag targeting on the page below, so the owner's document-level listeners
 * keep an accurate enter/leave count and own accept/reject. Rendered through
 * a body portal for the same transformed-ancestor reason as the lightbox.
 *
 * @param props.disabled - drops are currently refused; renders the blocked
 * warning icon and drops the desc line.
 * @param props.labels - resolved title and limits strings.
 * @returns the overlay layer.
 */
export function DropOverlay({ disabled, labels }: {
  disabled: boolean
  labels: DropOverlayLabels
}) {
  return createPortal(
    <div className={css.mask} role="status" aria-atomic="true" data-disabled={disabled ? '' : undefined}>
      <div className={css.wrap}>
        <div className={css.illustration} aria-hidden="true">
          {disabled ? <IconWarningOutlineRegular size={32} /> : <IconPaperclipOutlineRegular size={32} />}
        </div>
        <div className={css.title}>{labels.title}</div>
        {!disabled && labels.desc !== undefined && <div className={css.desc}>{labels.desc}</div>}
      </div>
    </div>,
    document.body,
  )
}
