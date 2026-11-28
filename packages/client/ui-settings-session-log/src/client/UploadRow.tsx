/** General settings row and persistent shell notice for API log uploads. */
import { useId } from 'react'
import { Switch, Toast } from '@alakai-harness/alakai-client-ui-primitives'
import type { ObservableSnapshot } from '@alakai-harness/alakai-client-store'
import type { ConfigFormSnapshot } from '@alakai-harness/alakai-client-ui-settings/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import type { UploadMutation, UploadSettings } from './upload-preference.ts'
import css from './UploadRow.module.css'

/** Accepted settings and mutation callbacks supplied by the plugin. */
export interface UploadInjected {
  hooks: {
    upload: ObservableSnapshot<ConfigFormSnapshot<UploadSettings>>
    mutation: ObservableSnapshot<UploadMutation>
  }
  setEnabled(enabled: boolean): Promise<void>
  dismiss(): void
}

type Face = InjectFace<UploadInjected> & PropsLocale<'settings.sessionLog'>

/**
 * Render the accepted API upload state with help and write feedback.
 * @param props - settings hooks, writer and localized copy.
 * @returns the bottom preference row.
 */
export function UploadRow({ useUpload, useMutation, setEnabled, t }: PropsRuntime<'settings.general.item'> & Face) {
  const id = useId()
  const upload = useUpload(value => value)
  const { busy, notice } = useMutation(value => value)
  const disabled = busy || upload.status !== 'ready' || !upload.writable
  const state = upload.status === 'loading' ? 'loading'
    : upload.status === 'unavailable' ? 'unavailable'
    : !upload.writable ? 'readOnly'
    : busy ? 'saving'
    : undefined
  const helpId = `${id}-help`
  const stateId = `${id}-state`
  const errorId = `${id}-error`
  const failed = notice === 'failed'
  const describedBy = [helpId, state && stateId, failed && errorId].filter(Boolean).join(' ')
  return <div className={css.row} role="group" aria-labelledby={id} aria-describedby={describedBy}>
    <div className={css.title} id={id}>{t('title')}</div>
    <Switch checked={upload.value?.enabled === true} label={t('title')}
      disabled={disabled} onChange={(enabled) => { void setEnabled(enabled) }} />
    <p className={css.help} id={helpId}>{t('description')}</p>
    {state === undefined ? null : <p className={css.help} id={stateId}>{t(state)}</p>}
    {failed ? <p className={css.error} id={errorId}>{t(disabled ? 'failed' : 'failedRetry')}</p> : null}
  </div>
}

/**
 * Keep the save outcome visible after settings closes.
 * @param props - mutation hook, dismissal and localized copy.
 * @returns the current toast, or nothing.
 */
export function UploadToast({ useMutation, dismiss, t }: PropsRuntime<'shell.overlay'> & Face) {
  const state = useMutation(value => value)
  if (state.notice === null) return null
  return <Toast key={state.sequence} text={t(state.notice)} onDone={dismiss}
    {...state.notice === 'saved' ? { tone: 'success' as const } : {}} />
}
