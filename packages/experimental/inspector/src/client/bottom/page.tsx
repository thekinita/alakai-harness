/** Window-local Inspector frontend in the layout's bottom slot. */
import type { Context } from '@deepseek-ai/cordis'
import { useCallback, useId, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import { Button, IconCloseOutlineRegular, StateDot, Tooltip } from '@alakai-harness/alakai-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import type { ShortcutCommandId } from '@alakai-harness/alakai-client-shortcuts/client'
import type {} from '@alakai-harness/alakai-client-ui-layout/client'
import type {} from '@alakai-harness/alakai-client-ui-renderer/client'
import type {} from '@alakai-harness/alakai-client-locale/client'
import type { InspectorSourceId } from '../../shared/bridge/ids.ts'
import { bindInspectorKeyboard } from './keyboard.ts'
import { InspectorResizeHandle } from './resize.tsx'
import { en, ru } from './locales.ts'
import css from './page.module.css'

const ID = 'inspector.toggle' as ShortcutCommandId
type PanelState = 'unopened' | 'visible' | 'hidden'
type FrameStatus = 'loading' | 'ready' | 'failed'

interface InspectorPanelInjected {
  readonly frontendUrl: string
  readonly close: () => void
  readonly bindFrame: (frame: HTMLIFrameElement) => () => void
  readonly hooks: { readonly panel: HostObservable<PanelState> }
}

function InspectorPage({ t, frontendUrl, close, bindFrame, usePanel }:
  PropsRuntime<'shell.bottom'> & PropsLocale<'inspectorPanel'> & InjectFace<InspectorPanelInjected>) {
  const state = usePanel(value => value)
  const [height, setHeight] = useState(45)
  const [navigation, setNavigation] = useState<{ attempt: number; status: FrameStatus }>({ attempt: 0, status: 'loading' })
  const panelId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const release = useRef<() => void>()
  const frameRef = useCallback((frame: HTMLIFrameElement | null) => {
    release.current?.()
    release.current = frame === null ? undefined : bindFrame(frame)
  }, [bindFrame])
  const settle = (status: FrameStatus): void => {
    setNavigation(current => current.attempt === navigation.attempt ? { attempt: current.attempt, status } : current)
  }
  const retry = (): void => {
    closeRef.current?.focus()
    setNavigation(current => ({ attempt: current.attempt + 1, status: 'loading' }))
  }
  const frameReady = navigation.status === 'ready'
  return <section id={panelId} className={css.panel} style={{ '--inspector-height': `${height}dvh` } as CSSProperties}
    hidden={state !== 'visible'} aria-label={t('title')} data-inspector-panel>
    {state === 'visible' && <InspectorResizeHandle height={height} onResize={setHeight} label={t('resize')} panelId={panelId} />}
    <header className={css.header}>
      <span className={css.title}>{t('title')}</span>
      <Tooltip label={t('collapsePanel')} side="top" portal>
        <Button ref={closeRef} variant="ghost" size="sm" className={css.close} aria-label={t('collapsePanel')} onClick={close}
          icon={<IconCloseOutlineRegular />} />
      </Tooltip>
    </header>
    {state !== 'unopened' && <div className={css.content}>
      <iframe key={navigation.attempt} ref={frameRef} className={css.page} src={frontendUrl} title={t('frameTitle')}
        name="alakai-nodejs-inspector" referrerPolicy="no-referrer" data-inspector-devtools
        aria-hidden={frameReady ? undefined : true} tabIndex={frameReady ? undefined : -1}
        onLoad={(event) => {
          // Browsers also dispatch iframe load for error responses. The packaged entry includes this bootstrap script.
          const bootstrap = event.currentTarget.contentDocument?.querySelector('script[type="module"][src="./connect.js"]')
          settle(bootstrap == null ? 'failed' : 'ready')
        }} />
      {navigation.status === 'loading' && <div className={css.feedback} role="status" aria-label={t('frameLoading')}>
        <StateDot state="ongoing" size={24} />
      </div>}
      {navigation.status === 'failed' && <div className={css.feedback}>
        <p className={css.error} role="alert">{t('frameLoadFailed')}</p>
        <Button variant="outline" size="sm" onClick={retry}>{t('retryFrame')}</Button>
      </div>}
    </div>}
  </section>
}

/**
 * Register bottom content and its window-local toggle command for one Client source.
 * @param ctx - Inspector context owning the registrations.
 * @param sourceId - Claimed identity of the embedding page's Client source.
 */
export function registerInspectorPage(ctx: Context, sourceId: InspectorSourceId): void {
  const query = new URLSearchParams({ disableLocaleInfoBar: 'true', clientSourceId: sourceId })
  const frontendUrl = `inspector/devtools/devtools_app.html?${query}`
  ctx.effect(() => ctx.locale.register('inspectorPanel', { en, ru }))
  const t = ctx.locale.bind('inspectorPanel')
  ctx.slots.inject('shell.bottom', function* () {
    const panel = createSnapshotStore<PanelState>('unopened')
    let opener: HTMLElement | undefined
    const close = (): void => {
      if (panel.getSnapshot() !== 'visible') return
      panel.set('hidden')
      if (opener?.isConnected) opener.focus()
    }
    yield ctx.shortcuts.register({
      id: ID, label: () => t('toggle'), aliases: ['inspector', 'nodejs', 'devtools'],
      defaults: {
        'desktop:macos': { code: 'Period', modifiers: ['primary', 'shift'] },
        'desktop:windows': { code: 'Period', modifiers: ['primary', 'shift'] },
        'desktop:linux': { code: 'Period', modifiers: ['primary', 'shift'] },
        'web:macos': { code: 'Period', modifiers: ['primary', 'shift'] },
        'web:windows': { code: 'Period', modifiers: ['primary', 'shift'] },
        'web:linux': { code: 'Period', modifiers: ['primary', 'shift'] },
      },
      regions: ['page', 'editable', 'terminal'], modals: [],
      resolve: ({ target }) => ({ status: 'handled', run: () => {
        if (panel.getSnapshot() === 'visible') close()
        else {
          opener = target instanceof HTMLElement ? target : undefined
          panel.set('visible')
        }
      } }),
    })
    yield ctx.slots.register({
      name: 'shell.bottom', locale: 'inspectorPanel',
      inject: (): InspectorPanelInjected => ({
        frontendUrl, close, hooks: { panel },
        bindFrame: frame => bindInspectorKeyboard(frame, () => ctx.shortcuts.catalog.getSnapshot().find(row => row.id === ID)?.binding),
      }),
    }, InspectorPage)
  })
}
