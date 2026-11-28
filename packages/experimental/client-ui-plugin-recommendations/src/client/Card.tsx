/** Catalog text, Plugin Manager navigation, profile actions and outcomes for an `enable_official_plugin` card. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'
import { Button, Tag } from '@alakai-harness/alakai-client-ui-primitives'
import type { SnapshotStore } from '@alakai-harness/alakai-client-store'
import type { LocalizedText } from '@alakai-harness/alakai-package-manifest'
import type { SessionId } from '@alakai-harness/alakai-session/types'
import type { ToolCallId } from '@alakai-harness/alakai-llm/brand'
import type { ActionCardBodyProps } from '@alakai-harness/alakai-client-ui-action-cards/client'
import type { PluginDetails, RecommendationDetails } from '@alakai-harness/alakai-plugin-recommendations/types'
import type { RecommendationKey } from './locales.ts'
import css from './Card.module.css'

/** Catalog text cached separately from the Host's current selection. */
export type CatalogDetails = Pick<Extract<RecommendationDetails, { readonly status: 'available' }>, 'title' | 'description'>

/** Plugin-lifetime services the body uses besides the frame's props. */
export interface PluginCardServices {
  /** Catalog text by plugin name, kept for this plugin's lifetime so later cards of the same plugin render it at once. */
  readonly catalog: SnapshotStore<Readonly<Record<string, CatalogDetails>>>
  /**
   * Read the current catalog text and selection for a card's plugin.
   * @param sessionId - the displayed Session.
   * @param callId - the card's call id.
   * @returns the Host's answer, or undefined when the reply was lost.
   */
  readonly describe: (sessionId: SessionId, callId: ToolCallId) => Promise<RecommendationDetails | undefined>
  /** Open the plugin's details page without enabling it. */
  readonly openDetails: (packageName: string) => void
  /** Pick the interface language's text. */
  readonly resolveText: (text: LocalizedText) => string
}

/** Body props: the frame's card props plus the plugin-lifetime services. */
export type PluginCardProps = ActionCardBodyProps<'pluginRecommendations'> & PluginCardServices

type CardVerb = 'enable' | 'dismiss'

const detailsSchema = z.object({ name: z.string().refine(name => name.trim().length > 0) }) satisfies z.ZodType<PluginDetails>
/** Recorded decision data the body reads; see `PluginData` for its meaning. */
const dataSchema = z.object({ application: z.literal('restart-required').optional(), errorCode: z.string().optional() })
type CardData = z.infer<typeof dataSchema>

/** Phases that still offer Enable and Not now; any other recorded phase is settled. */
const OPEN_PHASES: readonly string[] = ['failed', 'unconfirmed']
/** Refusal reasons with their own copy; any other reason reads as unavailable. */
const REASON_KEYS: readonly RecommendationKey[] = ['unknown', 'unavailable', 'access-denied', 'not-live-root', 'closing']

function reasonKey(reason: string): RecommendationKey {
  return REASON_KEYS.find(key => key === reason) ?? 'unavailable'
}

/** Status copy of a recorded phase; `restart-required` refines enabled. */
function statusKey(phase: string, data: CardData): RecommendationKey | undefined {
  switch (phase) {
    case 'dismissed': case 'replaced': case 'already-enabled': return phase
    case 'enabled': return data.application === 'restart-required' ? 'restart-required' : 'enabled'
    default: return undefined
  }
}

/**
 * Display one plugin card: its current catalog title and description, the user's choice and its outcome.
 * Cached text can render immediately. Enable requires an available result from the card's own lookup.
 * @param props - card, state, actions and plugin-lifetime services.
 * @returns the card body.
 */
export function PluginCardBody({
  proposal, decision, sessionId, summary, act, catalog, describe, openDetails, resolveText, t,
}: PluginCardProps) {
  const details = detailsSchema.safeParse(proposal.details)
  const name = details.success ? details.data.name : undefined
  const subscribe = useCallback((listener: () => void) => catalog.subscribe(listener), [catalog])
  const cached = useSyncExternalStore(subscribe, () => {
    const entries = catalog.getSnapshot()
    return name !== undefined && Object.hasOwn(entries, name) ? entries[name] : undefined
  })
  // This card's latest lookup: undefined while loading, null when the reply was lost.
  const [lookup, setLookup] = useState<RecommendationDetails | null>()
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState<CardVerb>()
  const [error, setError] = useState<RecommendationKey>()
  const descriptionId = useId()
  const detailsButton = useRef<HTMLButtonElement>(null)
  const focusedAction = useRef<HTMLElement | null>(null)
  const phase = decision?.phase
  useEffect(() => {
    if (name === undefined) return undefined
    let current = true
    describe(sessionId, proposal.callId).then(
      (value) => {
        if (!current) return
        if (value?.status === 'available') {
          const { title, description } = value
          catalog.set({ ...catalog.getSnapshot(), [name]: { title, description } })
        }
        setLookup(value ?? null)
      },
      () => { if (current) setLookup(null) },
    )
    return () => { current = false }
  }, [catalog, describe, sessionId, proposal.callId, name, phase, attempt])
  const loading = lookup === undefined
  const available = lookup?.status === 'available' ? lookup : undefined
  const text = lookup?.status === 'refused' && lookup.reason === 'unavailable' ? undefined : available ?? cached
  const parsed = dataSchema.safeParse(decision?.data ?? {})
  const data: CardData = parsed.success ? parsed.data : {}
  const settled = phase !== undefined && !OPEN_PHASES.includes(phase)
  const status = settled ? statusKey(phase, data) : available?.enabled ? 'already-enabled' : undefined
  // A settled card keeps its recorded outcome; a later catalog change does not reopen or relabel it.
  const offered = !settled && available?.enabled !== true
  const retrying = loading && attempt > 0
  const enable = offered && (available !== undefined || (loading && !retrying))
  const lookupProblem = settled || lookup === undefined || lookup?.status === 'available' ? undefined
    : lookup === null ? 'lookup-failed' : lookup.reason
  const retryLookup = offered && (lookupProblem !== undefined || retrying)
  useLayoutEffect(() => {
    const previous = focusedAction.current
    if (previous === null || previous.isConnected) return
    focusedAction.current = null
    if (previous.ownerDocument.activeElement === previous.ownerDocument.body) {
      detailsButton.current?.focus({ preventScroll: true })
    }
  }, [enable, offered, retryLookup])
  if (name === undefined) return <div className={css.body}>{summary}</div>

  let decisionProblem: RecommendationKey | undefined
  if (phase === 'unconfirmed') decisionProblem = phase
  if (phase === 'failed') {
    if (data.errorCode === undefined) decisionProblem = phase
    else decisionProblem = data.errorCode === 'incompatible-version' ? 'version-error' : 'management-error'
  }
  const problem = offered ? lookupProblem ?? error ?? decisionProblem : undefined
  const title = (text === undefined ? '' : resolveText(text.title).trim()) || proposal.title
  const description = text === undefined ? '' : resolveText(text.description).trim()
  const busy = pending !== undefined
  const run = async (verb: CardVerb) => {
    if (busy || loading) return
    setPending(verb)
    setError(undefined)
    try {
      const result = await act(verb)
      if (result === undefined) setError('transport')
      else if (result.status === 'unconfirmed') setError(verb === 'enable' ? 'unconfirmed' : 'transport')
      else if (result.status === 'refused') setError(reasonKey(result.reason))
    } catch {
      // The Host operation may have committed before a connection loss; retry is idempotent.
      setError('transport')
    } finally { setPending(undefined) }
  }
  return <>
    <header className={css.header}><span>{t('heading')}</span><Tag tone="neutral">{t('official')}</Tag></header>
    <div className={css.body}>
      <div className={css.metadata} aria-busy={loading || undefined}>
        <strong className={css.title}>{title}</strong>
        {description !== '' && <p id={descriptionId} className={css.description}>{description}</p>}
        {loading && text === undefined && <span className={css.placeholder} aria-hidden="true" />}
      </div>
      <Button ref={detailsButton} variant="outline" size="sm" className={css.details} onClick={() => { openDetails(name) }}
        aria-label={t('detailsFor', { title })} aria-describedby={description === '' ? undefined : descriptionId}>
        {t('details')}
      </Button>
      {status !== undefined && <p role="status" className={css.status}
        data-tone={status === 'enabled' || status === 'already-enabled' ? 'success' : undefined}>{t(status)}</p>}
      {problem !== undefined && <p role="alert" className={css.problem}>{t(problem)}</p>}
      {offered && <footer className={css.footer}>
        {enable && <span className={css.scope}>{t('scope')}</span>}
        <div className={css.actions}
          onFocus={event => { focusedAction.current = event.target }}
          onBlur={event => { if (event.relatedTarget !== null) focusedAction.current = null }}>
          {retryLookup && <Button variant="outline" size="sm" aria-disabled={busy || loading || undefined} onClick={() => {
            if (busy || loading) return
            setError(undefined)
            setLookup(undefined)
            setAttempt(value => value + 1)
          }}>{t(retrying ? 'working' : 'retryLookup')}</Button>}
          <Button variant="ghost" size="sm" disabled={loading} aria-disabled={busy || undefined} onClick={() => { void run('dismiss') }}>
            {t(pending === 'dismiss' ? 'working' : 'dismiss')}
          </Button>
          {enable && <Button variant="primary" size="sm" disabled={loading} aria-disabled={busy || undefined} onClick={() => { void run('enable') }}>
            {t(pending === 'enable' ? 'working' : phase === undefined ? 'enable' : 'retry')}
          </Button>}
        </div>
      </footer>}
    </div>
  </>
}
