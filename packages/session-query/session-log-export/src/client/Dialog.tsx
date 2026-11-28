/** Root overlay showing one Session export at a time in initiation order. */
import type { ObservableSnapshot } from '@alakai-harness/alakai-client-store'
import type { SessionId } from '@alakai-harness/alakai-session/types'
import { Button, Modal, StateDot } from '@alakai-harness/alakai-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import type {} from '@alakai-harness/alakai-client-ui-layout/client'
import type { SessionLogDownloadState } from './controller.ts'
import { NS } from './locales.ts'

/** Download state and preparation, retry, and dismissal actions for the root overlay. */
export interface SessionLogDownloadDialogInjected {
  hooks: { sessionLogDownload: ObservableSnapshot<SessionLogDownloadState> }
  dismiss: (sessionId: SessionId) => void
  cancel: (sessionId: SessionId) => void
  retry: (sessionId: SessionId) => void
}

/** Root runtime, localized copy, and injected download state and actions. */
export type SessionLogDownloadDialogProps =
  PropsRuntime<'shell.overlay'>
  & PropsLocale<typeof NS>
  & InjectFace<SessionLogDownloadDialogInjected>

/**
 * Show the earliest open export independently of the displayed conversation.
 * @param props - root runtime, bound controller state, export actions, and localized copy.
 * @returns one modal, or null when all exports are dismissed.
 */
export function SessionLogDownloadDialog({
  useSessionLogDownload, dismiss, cancel, retry, t,
}: SessionLogDownloadDialogProps) {
  const bySession = useSessionLogDownload(state => state.bySession)
  const pending = Object.entries(bySession)
    .filter((pair): pair is [string, NonNullable<typeof pair[1]>] => pair[1]?.open === true)
    .sort((a, b) => a[1].order - b[1].order)[0]
  if (pending === undefined) return null
  const [id, entry] = pending
  const sessionId = id as SessionId
  const { status } = entry
  const title = status === 'downloading'
    ? t('dialog.preparingTitle')
    : status === 'success' ? t('dialog.successTitle') : t('dialog.errorTitle')
  const description = status === 'downloading'
    ? t('dialog.preparingDescription')
    : status === 'success' ? t('dialog.successDescription') : t('dialog.commandFailed')

  return (
    <Modal
      open
      onClose={() => { dismiss(sessionId) }}
      title={title}
      description={t('dialog.session', { sessionId })}
      closeLabel={t('dialog.close')}
      footer={(
        <>
          {status === 'downloading' && <Button variant="outline" onClick={() => { cancel(sessionId) }}>{t('dialog.cancel')}</Button>}
          <Button variant={status === 'error' ? 'outline' : 'primary'} onClick={() => { dismiss(sessionId) }}>{t('dialog.close')}</Button>
          {status === 'error' && <Button variant="primary" onClick={() => { retry(sessionId) }}>{t('dialog.retry')}</Button>}
        </>
      )}
    >
      <div role={status === 'error' ? 'alert' : 'status'} aria-live="polite" aria-atomic="true" aria-busy={status === 'downloading'}>
        {status === 'downloading' && <><StateDot state="ongoing" />{' '}</>}
        {description}
      </div>
    </Modal>
  )
}
