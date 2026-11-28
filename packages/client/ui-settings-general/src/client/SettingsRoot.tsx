/** Settings page and persistent sidebar account, recovery, and onboarding seats. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  Button, ConnectionIndicator, focusWithoutRing, ModalVisibilityProvider,
  IconAgentPresetOutlineMedium, IconArchiveOutlineMedium, IconDataOutlineMedium,
  IconPersonalizationOutlineMedium, IconSettingsOutlineMedium, IconUserOutlineMedium,
} from '@alakai-harness/alakai-client-ui-primitives'
import type { ConnectionIndicatorState } from '@alakai-harness/alakai-client-ui-primitives'
import type { SettingsRootComponentProps, SettingsPageProps } from './shell-contract.ts'
import css from './SettingsRoot.module.css'
import { DesktopUpdateIndicator } from './DesktopUpdateIndicator.tsx'

const RECOVERY_CONFIRMATION_MS = 2_000

/** Minimum visible time for the connecting pill; shorter attempts read as flicker. */
const CONNECTING_MIN_VISIBLE_MS = 800

/** Nav glyph by section id; unknown ids fall back to the settings gear. */
function navIcon(id: string) {
  if (id === 'account') return <IconUserOutlineMedium size={16} />
  if (id === 'models') return <IconDataOutlineMedium size={16} />
  if (id === 'agent-presets') return <IconAgentPresetOutlineMedium size={16} />
  if (id === 'plugins') return <IconPersonalizationOutlineMedium size={16} />
  if (id === 'archived-sessions') return <IconArchiveOutlineMedium size={16} />
  return <IconSettingsOutlineMedium size={16} />
}

/** Render the main Settings page, retaining visited sections and their drafts.
 * @param props - composed page shares.
 * @returns the settings page.
 */
export function SettingsPage({ renderSlot, useSections, useStore, actions, navigateChat, t }: SettingsPageProps) {
  const rows = useSections(value => value)
  const activeId = useStore(state => state.activeId)
  const open = useStore(state => state.open)
  const panel = useRef<HTMLElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const focused = document.activeElement
    if (open) {
      if (focused instanceof HTMLElement && focused !== document.body && !panel.current?.contains(focused)) {
        previousFocus.current = focused
      }
      return
    }
    const target = previousFocus.current
    previousFocus.current = null
    if (target?.isConnected && (focused === document.body || panel.current?.contains(focused))
      && target.closest('[hidden], [inert], [aria-hidden="true"], :disabled') === null) focusWithoutRing(target)
  }, [open])
  const active = rows.find(row => row.id === activeId)?.id ?? rows[0]?.id
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    if (active !== undefined) setVisited(previous => previous.has(active) ? previous : new Set([...previous, active]))
  }, [active])
  const titleId = useId()
  return <section ref={panel} className={css.panel} aria-labelledby={titleId}>
    <h1 className={css.navTitle} id={titleId}>{renderSlot('settings.header', {})}</h1>
    <nav className={css.nav} aria-labelledby={titleId}>
      <div className={css.navList}>
        {rows.map(row => <button key={row.id} type="button"
          className={clsx(css.navCell, row.id === active && css.active)}
          aria-current={row.id === active ? 'page' : undefined}
          onFocus={event => { event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }}
          onClick={() => { actions.select(row.id) }}>
          <span className={css.navIcon} aria-hidden="true">
            {renderSlot('settings.section.icon', { size: 16, active: row.id === active }, { only: row.id, fallback: navIcon(row.id) })}
          </span>
          <span className={css.navLabel}>{row.label}</span>
        </button>)}
      </div>
    </nav>
    <div className={css.header}><div className={css.actions}>
      {renderSlot('settings.action', {})}
      <Button variant="toolbar" size="sm" onClick={navigateChat}>{t('backToChat')}</Button>
    </div></div>
    <div className={css.options}>
      {rows.filter(row => row.id === active || visited.has(row.id)).map(row =>
        <div key={row.id} hidden={row.id !== active}>
          <ModalVisibilityProvider visible={row.id === active}>
            {renderSlot('settings.section', { close: navigateChat }, { only: row.id })}
          </ModalVisibilityProvider>
        </div>)}
    </div>
  </section>
}

/**
 * Render the sidebar account, recovery, and onboarding seats.
 * @param props - composed slot props (contract/slots.ts).
 * @returns the settings shell element tree.
 */
export function SettingsRoot(props: SettingsRootComponentProps) {
  const {
    wide, reconnect, useConnectionState, useOnboardingSteps, useSessions, renderSlot, t,
    useDesktopUpdate, openDesktopUpdate, useStore, actions, useShortcuts, navigateSettings, navigateChat,
  } = props
  const open = useStore(state => state.open)
  const shortcut = useShortcuts(rows => rows.find(row => row.id === 'settings.open'))
  const openSection = (id: string) => { actions.select(id); navigateSettings() }
  const [requestedOnboarding, setRequestedOnboarding] = useState<string | undefined>()
  const [completedOnboarding, setCompletedOnboarding] = useState<ReadonlySet<string>>(() => new Set())
  const [showRecovery, setShowRecovery] = useState(false)
  const [holdConnecting, setHoldConnecting] = useState(false)
  const connectingShownAt = useRef<number | undefined>(undefined)

  const desktopUpdate = useDesktopUpdate(state => state)
  const connectionState = useConnectionState(state => state)
  const previousConnectionState = useRef(connectionState)
  const onboardingSteps = useOnboardingSteps(s => s)
  const onboardingActive = useSessions((state) => {
    const main = Object.values(state.byId)
      .find(session => (session.retainedBy.mainView ?? 0) > 0)
    return state.phase === 'ready' && (main === undefined || main.blank)
  })
  const onboardingStep = requestedOnboarding !== undefined
    ? onboardingSteps.find(step => step.id === requestedOnboarding)
    : onboardingActive
      ? onboardingSteps.find(step => !completedOnboarding.has(step.id))
      : undefined

  useEffect(() => {
    if (onboardingActive) return
    setCompletedOnboarding(new Set())
  }, [onboardingActive])

  const onboardingStepSeen = useRef(onboardingStep)
  useEffect(() => {
    const appeared = onboardingStepSeen.current === undefined && onboardingStep !== undefined
    onboardingStepSeen.current = onboardingStep
    if (appeared && open) navigateChat()
  }, [onboardingStep, open, navigateChat])

  useLayoutEffect(() => {
    const previous = previousConnectionState.current
    previousConnectionState.current = connectionState
    if (connectionState !== 'connected') {
      setShowRecovery(false)
      return
    }
    if (previous !== 'disconnected' && previous !== 'connecting') return
    setShowRecovery(true)
  }, [connectionState])

  // The confirmation window starts when the recovered pill becomes visible,
  // which the connecting minimum-visible hold can delay past the transition.
  useLayoutEffect(() => {
    if (!showRecovery || holdConnecting) return
    const timeout = window.setTimeout(() => { setShowRecovery(false) }, RECOVERY_CONFIRMATION_MS)
    return () => { window.clearTimeout(timeout) }
  }, [showRecovery, holdConnecting])

  useLayoutEffect(() => {
    if (connectionState === 'connecting') {
      connectingShownAt.current = Date.now()
      return
    }
    const shownAt = connectingShownAt.current
    if (shownAt === undefined) return
    connectingShownAt.current = undefined
    const remaining = CONNECTING_MIN_VISIBLE_MS - (Date.now() - shownAt)
    if (remaining <= 0) return
    setHoldConnecting(true)
    const timeout = window.setTimeout(() => { setHoldConnecting(false) }, remaining)
    return () => {
      window.clearTimeout(timeout)
      setHoldConnecting(false)
    }
  }, [connectionState])

  const completeOnboardingStep = useCallback((id: string) => {
    setRequestedOnboarding(undefined)
    setCompletedOnboarding((previous) => {
      if (previous.has(id)) return previous
      return new Set([...previous, id])
    })
  }, [])

  let connectionIndicator: ConnectionIndicatorState | undefined
  if (connectionState === 'connecting' || holdConnecting) {
    connectionIndicator = 'connecting'
  } else if (connectionState === 'disconnected') {
    connectionIndicator = 'disconnected'
  } else if (showRecovery) {
    connectionIndicator = 'recovered'
  }

  return (
    <>
      <div className={clsx(css.triggerRow, !wide && css.railRow)}>
        {renderSlot('settings.launcher', {
          wide, settingsOpen: open, openSettings: navigateSettings,
          ...(shortcut?.keys.length ? { settingsShortcut: { keys: shortcut.keys, aria: shortcut.aria } } : {}),
          openOnboarding: (id) => { navigateChat(); setRequestedOnboarding(id) },
        })}
        <ConnectionIndicator
          state={wide && desktopUpdate.presentation?.phase !== 'installing' ? connectionIndicator : undefined}
          disconnectedLabel={t('connection.error')}
          connectingLabel={t('connection.connecting')}
          recoveredLabel={t('connection.connected')}
          reconnectActionLabel={t('connection.reconnect')}
          restartActionLabel={t('connection.restart')}
          onReconnect={reconnect}
        />
        <DesktopUpdateIndicator wide={wide} hidden={connectionIndicator !== undefined && desktopUpdate.presentation?.phase !== 'installing'}
          t={t} view={desktopUpdate} onOpen={openDesktopUpdate} />
      </div>
      {/* Dialog chrome and `#root` inert ownership live inside each step's
          visible branch. A step still deciding (private facts loading)
          renders null, so nothing paints or blocks while it decides. */}
      {onboardingStep !== undefined && renderSlot('settings.onboarding', {
        stepId: onboardingStep.id,
        explicit: requestedOnboarding !== undefined,
        complete: () => { completeOnboardingStep(onboardingStep.id) },
        openSection,
      }, { only: onboardingStep.id })}
    </>
  )
}
