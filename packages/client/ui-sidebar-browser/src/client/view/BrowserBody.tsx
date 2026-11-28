/** Common browser chrome; a presentation adapter attaches the page inside its content container. */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  Button,
  IconChevronLeftOutlineRegular,
  IconChevronRightOutlineRegular,
  IconGlobeOutlineRegular,
  IconLinkOutlineRegular,
  IconRefreshOutlineRegular,
  IconRightUpOutlineRegular,
  IconWarningOutlineRegular,
  IconWarningTriangleOutlineRegular,
  ICON_REGULAR_STROKE,
  Input,
  SHIELD_OUTLINE_PATH,
  StateDot,
  Tooltip,
} from '@alakai-harness/alakai-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@alakai-harness/alakai-client-ui-slots'
import type { BrowserInjected } from '../browser/BrowserController.ts'
import { emptyBrowserFrame } from '../browser/BrowserFrame.ts'
import { currentBrowserTarget } from '../browser/BrowserPersistence.ts'
import type { BrowserStore } from '../browser/store.ts'
import css from './Browser.module.css'

const EMPTY_FRAME = emptyBrowserFrame()

function SandboxPolicyIcon({ sandboxed }: { readonly sandboxed: boolean }): ReactNode {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path d={SHIELD_OUTLINE_PATH} stroke="currentColor" strokeWidth={ICON_REGULAR_STROKE} strokeLinejoin="round" />
      {sandboxed
        ? <path d="M12.1654 5.7552L8.9447 9.41475C8.73044 9.65816 8.53628 9.8804 8.35774 10.0423C8.1713 10.2114 7.94235 10.3717 7.64016 10.4254C7.48207 10.4535 7.32 10.4552 7.16151 10.4294C6.85843 10.3801 6.62728 10.2223 6.43836 10.0559C6.25752 9.89653 6.06037 9.67732 5.84264 9.43705L4.72925 8.20897L5.63557 7.38707L6.74897 8.61594C6.98603 8.87755 7.12974 9.03533 7.24673 9.13839C7.31033 9.19443 7.34485 9.21476 7.35823 9.22122C7.38068 9.22484 7.40352 9.22515 7.42593 9.22122C7.40522 9.22502 7.42893 9.23294 7.53583 9.136C7.65132 9.03126 7.79316 8.87139 8.02643 8.60638L11.2479 4.94763L12.1654 5.7552Z" fill="currentColor" />
        : <path d="M10.6074 4.40278L8.00975 6.99973L10.6074 9.59739L9.59736 10.6074L6.9997 8.00978L4.40274 10.6074L3.3927 9.59739L5.98966 6.99973L3.3927 4.40278L4.40274 3.39273L6.9997 5.98969L9.59736 3.39273L10.6074 4.40278Z" fill="currentColor" transform="translate(1.2 0.8)" />}
    </svg>
  )
}

/** Browser body props assembled by the tab seat. */
export type BrowserBodyProps = PropsRuntime<'sidebar.right.pane.tab'>
  & PropsStore<BrowserStore>
  & PropsLocale<'sidebarBrowser'>
  & InjectFace<BrowserInjected>

function useBrowserDraft(url: string | undefined, revision: number): readonly [string, (value: string) => void] {
  const [edit, setEdit] = useState<{ readonly revision: number; readonly value: string }>()
  return [edit?.revision === revision ? edit.value : url ?? '',
    (value) => { setEdit({ revision, value }) }]
}

/**
 * Render tab navigation and attach the page to a stable viewport.
 * @param props - tab occurrence, browser state and commands supplied by the Sidebar slot.
 * @returns tab chrome and the page carrier's mount point.
 */
export function BrowserBody(props: BrowserBodyProps): ReactNode {
  const { mount, loadUrl, restore, goBack, goForward, reload, setSandbox, useBrowserState, useStore, useTabInfo, t } = props
  const { tab } = useTabInfo()
  useEffect(() => tab.actions.bindCommands({ refresh: () => { reload(tab.id) } }), [tab.actions, tab.id, reload])
  const saved = useStore(state => state.byTab[tab.id])
  const initial = useRef(saved)
  const initialUrl = useRef(tab.navigation.params?.url)
  const viewportId = useId()
  const [mountEpoch, setMountEpoch] = useState(0)
  const state = useBrowserState(tab.id)
  const frame = state?.frame ?? EMPTY_FRAME
  const restoreTarget = state === undefined ? currentBrowserTarget(initial.current) : state.restoreTarget
  const target = frame.target ?? restoreTarget
  const [draft, setDraft] = useBrowserDraft(target?.url ?? initialUrl.current, state?.addressRevision ?? 0)

  useLayoutEffect(() => {
    const hide = mount({
      tabId: tab.id, signal: tab.signal, viewportId, applicationOrigin: window.location.origin,
      initial: initial.current, initialUrl: initialUrl.current,
      openTab: (url) => { tab.actions.openTab('browser', { params: { url }, revealIfOpened: false }) },
    })
    setMountEpoch(value => value + 1)
    return hide
  }, [mount, tab.id, tab.signal, tab.actions, viewportId, props.actions])

  const unknown = frame.address === 'unknown'
  const externalUrl = unknown ? undefined : target?.url
  const sandboxed = frame.sandboxEnabled
  const web = sandboxed !== undefined
  const failure = state?.addressFailure
  const error = frame.error
  const failureId = failure === undefined ? undefined : `${viewportId}-address-error`
  const unknownId = unknown ? `${viewportId}-address-unknown` : undefined
  const addressDetails = [failureId, unknownId].filter(Boolean).join(' ')
  const sandboxLabel = t(sandboxed === false ? 'sandbox.enable' : 'sandbox.disable')
  const Tool = web ? Button : 'button'
  const AddressInput = web ? Input : 'input'
  const toolSize = web ? { size: 'sm' as const } : {}
  const submit = (event: FormEvent): void => { event.preventDefault(); loadUrl(tab.id, draft) }

  return (
    <div className={css.root} data-browser-web={web || undefined}>
      <form className={css.toolbar} onSubmit={submit}>
        <div className={css.navigation}>
          <Tooltip label={t('back')} side="bottom" delayMs={500} portal disabled={!web}>
            <Tool {...toolSize} type="button" className={css.tool} aria-label={t('back')} title={web ? undefined : t('back')} disabled={!frame.canGoBack} onClick={() => { goBack(tab.id) }}>
              <IconChevronLeftOutlineRegular size={web ? 16 : 14} />
            </Tool>
          </Tooltip>
          <Tooltip label={t('forward')} side="bottom" delayMs={500} portal disabled={!web}>
            <Tool {...toolSize} type="button" className={css.tool} aria-label={t('forward')} title={web ? undefined : t('forward')} disabled={!frame.canGoForward} onClick={() => { goForward(tab.id) }}>
              <IconChevronRightOutlineRegular size={web ? 16 : 14} />
            </Tool>
          </Tooltip>
          <Tooltip label={t('reload')} shortcutKeys={tab.refreshShortcut?.keys} side="bottom" delayMs={500} portal={web}>
            <Tool {...toolSize} type="button" className={css.tool} aria-label={t('reload')} aria-keyshortcuts={tab.refreshShortcut?.aria} disabled={target === undefined || mountEpoch === 0} onClick={() => { reload(tab.id) }}>
              <IconRefreshOutlineRegular size={16} />
            </Tool>
          </Tooltip>
        </div>
        <div className={css.addressControls}>
          <div className={css.addressBox}>
            <AddressInput
              className={css.address}
              value={draft}
              aria-label={t('address.placeholder')}
              aria-invalid={failure !== undefined || undefined}
              aria-describedby={addressDetails || undefined}
              placeholder={t('address.placeholder')}
              inputMode={web ? 'url' : undefined}
              autoCapitalize={web ? 'none' : undefined}
              enterKeyHint={web ? 'go' : undefined}
              spellCheck={false}
              onChange={(event) => { setDraft(event.currentTarget.value) }}
            />
            <Tooltip label={t('go')} side="bottom" delayMs={500} portal disabled={!web}>
              <Tool {...toolSize} type="submit" className={`${css.tool} ${css.addressGo}`} aria-label={t('go')} title={web ? undefined : t('go')}>
                <IconLinkOutlineRegular size={16} />
              </Tool>
            </Tooltip>
          </div>
          <Tooltip label={t('external')} side="bottom" delayMs={500} portal disabled={!web}>
            <Tool {...toolSize} type="button" className={css.tool} aria-label={t('external')} title={web ? undefined : t('external')} disabled={externalUrl === undefined}
              onClick={externalUrl === undefined ? undefined : () => { window.open(externalUrl, '_blank', 'noopener,noreferrer') }}
            ><IconRightUpOutlineRegular size={web ? 16 : 14} /></Tool>
          </Tooltip>
          {sandboxed !== undefined && <Tooltip label={sandboxLabel} side="bottom" delayMs={500} portal>
            <Button size="sm" className={css.tool} aria-label={sandboxLabel} aria-pressed={!sandboxed}
              aria-describedby={sandboxed ? undefined : `${viewportId}-sandbox-warning`}
              onClick={() => { setSandbox(tab.id, !sandboxed) }}
            ><SandboxPolicyIcon sandboxed={sandboxed} /></Button>
          </Tooltip>}
        </div>
      </form>
      {sandboxed === false && <div id={`${viewportId}-sandbox-warning`} className={css.sandboxWarning} role="status">
        <IconWarningTriangleOutlineRegular size={16} />
        <span>{t('sandbox.warning')}</span>
      </div>}
      {error !== undefined && <div className={css.failure} role="status">
        {web && <IconWarningOutlineRegular size={16} />}
        <span>{error.code !== undefined && error.description !== undefined
          ? t('load.failed.detail', { code: String(error.code), description: error.description })
          : t('load.failed')}</span>
      </div>}
      {failure !== undefined && <div id={failureId} className={css.failure} role="alert">
        {web && <IconWarningOutlineRegular size={16} />}
        <span>{t(`error.${failure}`)}</span>
      </div>}
      <div className={css.content} aria-busy={web ? undefined : frame.loading}>
        <div id={viewportId} className={css.viewport} aria-label={t('type.label')} aria-busy={web ? frame.loading : undefined} />
        {restoreTarget !== undefined && <section className={css.restore} aria-label={t('restore.previous')}>
          <p className={css.restoreLabel}>{t('restore.previous')}</p>
          <p className={css.restoreTitle}>{restoreTarget.title}</p>
          <p className={css.restoreUrl}>{restoreTarget.url}</p>
          <Button variant="primary" size="sm" disabled={mountEpoch === 0} onClick={() => { restore(tab.id) }}>
            {t('restore.action')}
          </Button>
        </section>}
        {restoreTarget === undefined && (target === undefined || frame.loading) && error === undefined && <div className={css.placeholder}>
          {web && target !== undefined
            ? <div className={css.start} role="status" aria-label={t('loading')}><StateDot state="ongoing" size={28} /></div>
            : <div className={css.start}>
              {web && <IconGlobeOutlineRegular size={28} />}
              <span>{t(target === undefined ? 'start' : 'loading')}</span>
            </div>}
        </div>}
      </div>
      {unknown && <div className={css.limit} role="status">
        <strong>{t('address.changed')}</strong>
        <span id={unknownId}>{t('address.unknown')}</span>
      </div>}
    </div>
  )
}
