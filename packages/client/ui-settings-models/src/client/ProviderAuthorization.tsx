/** Provider sign-in presentation over one cancellation-owned Remote stream. */

import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Modal, StateDot } from '@alakai-harness/alakai-client-ui-primitives'
import { assertNever } from '@alakai-harness/alakai-util-values'
import type { AuthorizationUpdate, AuthorizationView } from '@alakai-harness/alakai-api-remotes/client'
import type { ModelsOperations, ProviderAuthorizationStream } from './operations.ts'
import type { ModelsKey } from './locales.ts'
import styles from './ModelsSection.module.css'

type Question = Extract<AuthorizationUpdate, { kind: 'prompt' }>

/** Props supplied by the Models row that owns this sign-in control. */
export interface ProviderAuthorizationProps {
  /** Adapter-owned record scope. */
  scope: string
  /** Provider record identity. */
  provider: string
  /** Redacted flow state from the shared Models snapshot. */
  authorization: AuthorizationView
  /** Host operations bound by the plugin entry. */
  operations: ModelsOperations
  /** Refresh the shared snapshot after completion or cancellation. */
  onChanged: () => void
  /** Locale-owned page copy. */
  t: (key: ModelsKey) => string
}

/**
 * Present provider notices and answer prompts without retaining credentials.
 * @param props - flow identity, callbacks, current status and localized copy.
 * @returns the row action and its dismissible sign-in dialog.
 */
export function ProviderAuthorization({ scope, provider, authorization, operations, onChanged, t }: ProviderAuthorizationProps): ReactNode {
  const formId = useId()
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<'waiting' | 'failed' | 'succeeded'>('waiting')
  const [notice, setNotice] = useState<Extract<AuthorizationUpdate, { kind: 'notice' }>['notice']>()
  const [question, setQuestion] = useState<Question>()
  const [answer, setAnswer] = useState('')
  const dismiss = useRef<HTMLButtonElement>(null)
  const prompt = useRef<HTMLFormElement>(null)
  const active = useRef<{ controller: AbortController; send: (sequence: number, value: string) => void; dispose: () => void }>()
  useEffect(() => () => {
    active.current?.controller.abort()
    active.current?.dispose()
  }, [])

  const close = (): void => {
    active.current?.controller.abort()
    active.current?.dispose()
    active.current = undefined
    setAnswer('')
    setQuestion(undefined)
    setOpen(false)
  }

  const focusAfterPrompt = (): void => {
    if (prompt.current?.contains(prompt.current.ownerDocument.activeElement)) dismiss.current?.focus()
  }

  const start = async (): Promise<void> => {
    const method = authorization.methods.find(candidate => candidate.id === 'oauth')
    if (method === undefined || active.current !== undefined) return
    const controller = new AbortController()
    dismiss.current?.focus()
    setOpen(true)
    setPhase('waiting')
    setNotice(undefined)
    setQuestion(undefined)
    setAnswer('')
    let stream: ProviderAuthorizationStream | undefined
    let settled = false
    try {
      const channel = operations.authorize(scope, provider, method.id, controller.signal)
      stream = channel
      active.current = { controller, send: (sequence, value) => { channel.send({ sequence, value }) }, dispose: () => { channel.dispose() } }
      updates: for await (const update of stream) {
        if (controller.signal.aborted) break
        switch (update.kind) {
          case 'notice':
            setNotice(previous => update.notice.url === undefined ? { ...previous, ...update.notice } : update.notice)
            break
          case 'prompt':
            setAnswer(update.question.kind === 'select' ? update.question.options[0]?.id ?? '' : '')
            setQuestion(update)
            break
          case 'withdrawn':
            if (prompt.current?.dataset['sequence'] === String(update.sequence)) focusAfterPrompt()
            setQuestion(current => current?.sequence === update.sequence ? undefined : current)
            setAnswer('')
            break
          case 'settled':
            focusAfterPrompt()
            settled = true
            setQuestion(undefined)
            setAnswer('')
            if (update.status === 'authorized') setPhase('succeeded')
            else setOpen(false)
            break updates
          case 'failed':
            focusAfterPrompt()
            settled = true
            setQuestion(undefined)
            setAnswer('')
            setPhase('failed')
            break updates
          default:
            assertNever(update)
        }
      }
      if (!settled && !controller.signal.aborted) {
        focusAfterPrompt()
        setQuestion(undefined)
        setAnswer('')
        setPhase('failed')
      }
    } catch {
      // Transport and provider diagnostics never reflect typed codes or secret replies into the dialog.
      if (!controller.signal.aborted) { focusAfterPrompt(); setQuestion(undefined); setAnswer(''); setPhase('failed') }
    } finally {
      stream?.dispose()
      if (active.current?.controller === controller) active.current = undefined
      onChanged()
    }
  }

  const url = notice?.url !== undefined && /^https?:\/\//i.test(notice.url) ? notice.url : undefined
  const label = provider === 'openai-codex' ? t('signInChatGPT') : t('providerSignIn')
  return <>
    {authorization.configured ? null : <Button variant="outline" size="sm" aria-haspopup="dialog"
      disabled={authorization.inFlight && !open} onClick={() => { void start() }}>{label}</Button>}
    <Modal open={open} title={label} closeLabel={t('close')} onClose={close} footer={<div className={styles['authorizationFooter']}>
      <Button ref={dismiss} variant="outline" onClick={close}>{phase === 'waiting' ? t('cancel') : t('close')}</Button>
      {phase === 'failed' ? <Button variant="primary" onClick={() => { void start() }}>{t('retry')}</Button>
        : phase === 'waiting' && question !== undefined
          ? <Button variant="primary" type="submit" form={formId} disabled={answer.length === 0}>{t('authorizationContinue')}</Button>
          : null}
    </div>}>
      <div className={styles['authorizationBody']}>
        {phase === 'waiting' ? <>
          {notice !== undefined || question === undefined
            ? <p className={styles['advancedHint']}>{notice?.message ?? t('authorizationWaiting')}</p> : null}
          {url === undefined
            ? question === undefined ? <StateDot state="ongoing" /> : null
            : <p><a href={url} target="_blank" rel="noopener noreferrer">{t('authorizationOpenBrowser')}</a></p>}
          {notice?.code === undefined ? null : <p className={styles['authorizationCode']}><code>{notice.code}</code></p>}
          {question === undefined ? null : <form ref={prompt} id={formId} data-sequence={question.sequence} className={styles['authorizationForm']} onSubmit={(event) => {
            event.preventDefault()
            dismiss.current?.focus()
            try {
              if (active.current === undefined) throw new Error('Authorization stream ended')
              active.current.send(question.sequence, answer)
            } catch { active.current?.controller.abort(); setPhase('failed') }
            setAnswer('')
            setQuestion(undefined)
          }}>
            <label className={styles['field']}>
              <span className={styles['fieldLabel']}>{question.question.message}</span>
              {question.question.kind === 'select'
                ? <select className={`${styles['input']} ${styles['selectInput']}`} value={answer} onChange={(event) => { setAnswer(event.target.value) }}>
                  {question.question.options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
                : <input className={styles['input']} autoComplete="off"
                  type={question.question.kind === 'secret' ? 'password' : 'text'} value={answer}
                  placeholder={question.question.placeholder} onChange={(event) => { setAnswer(event.target.value) }} />}
            </label>
          </form>}
        </> : <p role={phase === 'failed' ? 'alert' : 'status'} className={phase === 'failed' ? styles['error'] : styles['savedNotice']}>
          {phase === 'failed' ? t('authorizationFailed') : t('authorizationSucceeded')}
        </p>}
      </div>
    </Modal>
  </>
}
