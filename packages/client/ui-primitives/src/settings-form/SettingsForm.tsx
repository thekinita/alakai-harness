/**
 * One plugin's settings form as its page on the Plugins page shows it: the
 * read-only notice when the deployment stores settings read-only, the
 * plugin's controls, and the save that writes every staged edit. The page
 * draws the plugin's title and one-liner itself.
 *
 * Only a save writes. Leaving the page drops every staged edit, so the form
 * discards on unmount and offers no discard control. A form whose namespace
 * the Host stopped serving says so in place of its controls rather than
 * showing fields nothing would accept.
 */

import { useEffect, useRef, type ReactNode } from 'react'
import { Button } from '../Button.tsx'
import type { SettingsFormShell } from './form-model.ts'
import css from './SettingsForm.module.css'

/** The copy the form frame renders, from the owning plugin's dictionary. */
export interface SettingsFormLabels {
  /** Shown in place of the controls while the namespace is not served. */
  unavailable: string
  /** Shown over the controls while the document is read-only. */
  readOnly: string
  /** Shown beside the save after a save the Host did not accept. */
  saveFailed: string
  /** The save control. */
  save: string
  /** The save control while a save is crossing the wire. */
  saving: string
  /** The save control after a failed write. Falls back to the normal save label. */
  retry?: string
  /** Confirmation after every staged edit has been accepted. */
  saved?: string
  /** Explains how to recover from a conflicting newer override. */
  conflict?: string
}

/** Form chrome shared by every settings page. */
export interface SettingsFormProps {
  /** The frame's copy. */
  labels: SettingsFormLabels
  /** The form state: availability, writability, and what a save would do. */
  state: SettingsFormShell
  /** Write every staged edit. */
  onSave: () => void
  /** Drop every staged edit; the form calls it when it leaves the page. */
  onDiscard: () => void
  /** The plugin's controls. */
  children: ReactNode
}

/**
 * Render one plugin's settings form.
 * @param props - the form's copy and state, its controls, and the save and discard actions.
 * @returns the form, or the unavailable line while the namespace is not served.
 */
export function SettingsForm(props: SettingsFormProps) {
  const { state, labels } = props
  const discard = useRef(props.onDiscard)
  discard.current = props.onDiscard
  useEffect(() => () => { discard.current() }, [])
  if (!state.available) return <p className={css.unavailable} role="status">{labels.unavailable}</p>
  const conflicted = state.conflicted === true && labels.conflict !== undefined
  const blocked = !state.writable || !state.dirty || state.invalid || state.saving || conflicted
  const saved = state.saved === true && !state.dirty && !state.saving
  const feedback = conflicted ? labels.conflict : state.failed ? labels.saveFailed : saved ? labels.saved : undefined
  const saveLabel = state.saving ? labels.saving : state.failed && !conflicted ? labels.retry ?? labels.save : labels.save
  return (
    <div className={css.form}>
      {!state.writable ? <p className={css.readOnly} role="status">{labels.readOnly}</p> : null}
      {props.children}
      <div className={css.footer}>
        <Button
          variant="primary"
          className={css.save}
          disabled={blocked}
          aria-busy={state.saving || undefined}
          onClick={props.onSave}
        >
          <span>{saveLabel}</span>
          <span className={css.measure} aria-hidden="true">{labels.save}</span>
          <span className={css.measure} aria-hidden="true">{labels.saving}</span>
          {labels.retry === undefined ? null : <span className={css.measure} aria-hidden="true">{labels.retry}</span>}
        </Button>
        <p className={css.feedback} data-outcome={state.failed ? 'failed' : 'saved'} aria-live="polite"
          role={feedback ? 'status' : undefined}>{feedback}</p>
      </div>
    </div>
  )
}
