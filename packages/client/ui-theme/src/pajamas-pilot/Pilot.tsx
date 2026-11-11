import { useId, useState, type FormEvent } from 'react'
import type { PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import { IconRefreshOutlineRegular } from '@alakai-harness/alakai-client-ui-primitives'
import type {} from '@alakai-harness/alakai-client-ui-settings/client'
import styles from './Pilot.module.css'

/** Render the opt-in integration scene in the settings General section.
 * @param props - Locale and slot properties.
 * @returns The pilot scene.
 */
export function PajamasPilot({ t }: PropsRuntime<'settings.general.item'> & PropsLocale<'settings.theme'>) {
  const fieldId = useId()
  const formId = useId()
  const [mode, setMode] = useState<'light' | 'dark'>('light')
  const [submitted, setSubmitted] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
  }
  return (
    <section data-pajamas-pilot data-pajamas-mode={mode} className={styles.scene}>
      <h2>{t('pilot.title')}</h2>
      <p>{t('pilot.description')}</p>
      <button type="button" onClick={() => { setMode(mode === 'light' ? 'dark' : 'light') }}>{t(mode === 'light' ? 'pilot.dark' : 'pilot.light')}</button>
      <form id={formId} className={styles.form} onSubmit={submit} onReset={() => { setSubmitted(false) }}>
        <label htmlFor={fieldId}>{t('pilot.field')}</label>
        <div className={styles.searchField}>
          <img className={styles.searchIcon} src={new URL('pajamas-pilot/search.svg', document.baseURI).href} alt="" />
          <input id={fieldId} type="search" required onChange={() => { setSubmitted(false) }} />
        </div>
        <button type="submit">{t('pilot.submit')}</button>
        <span role="status">{submitted ? t('pilot.submitted') : ''}</span>
      </form>
      <code className={styles.code}>{t('pilot.code')}</code>
      <div className={styles.actionDemo}>
        <div className={styles.actionSurface}>
          <button type="reset" form={formId}>
            <IconRefreshOutlineRegular className={styles.icon} size={16} />{t('pilot.action')}
          </button>
        </div>
      </div>
    </section>
  )
}
