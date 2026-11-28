import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import type { WorkspaceId } from '@alakai-harness/alakai-workspace/types'
import type { SessionExecutionMode } from '@alakai-harness/alakai-api-session-controller/client'
import type { WorkspaceScopeView } from '@alakai-harness/alakai-api-workspace-controller/client'
import { workspaceDisplayTitle } from '@alakai-harness/alakai-api-workspace-controller/default-workspace'
import type { ConversationContentProps, ConversationViewsProps, InputZone } from '../contract/slots.ts'
import { HeroShell, WorkspaceChip, workspaceLabel } from './EmptyHero.tsx'
import css from './ConversationRoot.module.css'

function ConversationSessionView({ renderSlot }: ConversationViewsProps) {
  return renderSlot('conversation.session', {})
}

function NoConversationWidthControls() {
  return null
}

/**
 * Render the shared Conversation body and its occurrence-selected local Components.
 * @param props - Factory input, standard Session sources, and Conversation seats.
 * @returns the Conversation view, Composer, and optional width controls.
 */
export function ConversationContent(props: ConversationContentProps) {
  const {
    sessionId, phase, hero, useSession, useSessions, useSessionStatus,
    useWorkspaces, useInput, useComposerBlock, useWebStartup, renderSlot, renderSlotChain,
    selectWorkspace, startWorkspaceDraft, t, useFactorySlot,
  } = props
  const session = useSession(snapshot => snapshot)
  const Views = useFactorySlot('views', ConversationSessionView)
  const WidthControls = useFactorySlot('widthControls', NoConversationWidthControls)
  const [body, setBody] = useState<HTMLDivElement | null>(null)
  const pendingInteraction = useSessionStatus(snapshot =>
    sessionId === undefined ? undefined : snapshot.get(sessionId)?.pendingInteraction)
  const inputState = useInput(s => s)
  const cwd = useSessions(s => sessionId === undefined ? undefined : s.byId[sessionId]?.cwd)
  const executionMode = useSessions(s => sessionId === undefined ? undefined : s.byId[sessionId]?.executionMode)
  const canChooseMode = useSessions(s => s.executionModeSelection === true)
  const workspaces = useWorkspaces(s => s)
  const webStartup = useWebStartup(state => state)
  // A plugin this package cannot import (ui-model-selection) says this session cannot
  // send; its reason is already localized by whoever raised it.
  const composerBlock = useComposerBlock(block => block)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [pendingWorkspaceId, setPendingWorkspaceId] = useState<WorkspaceId | undefined>()
  const [chosenScope, setChosenScope] = useState<{ presentation: string; scope: WorkspaceScopeView }>()
  const [pendingScope, setPendingScope] = useState<string>()
  const [modeChoice, setModeChoice] = useState<{ presentation: string | undefined; mode: SessionExecutionMode }>()
  const pickerAnchor = useRef<HTMLButtonElement>(null)
  const workspaceSelection = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => { workspaceSelection.current?.abort() }, [])

  // Publishes the two live measurements floating View chrome reads off the
  // scroll body: the seat's height as --alakai-composer-height, so controls clear
  // the composer as it grows, and the scrollport's own height as
  // --alakai-conversation-viewport-height, so a control can sit in the band the
  // seat leaves visible. Callback ref, not an effect; stable identity prevents
  // observer churn while the first blank session fills the resident body
  // outlet.
  const seatObserver = useRef<ResizeObserver | null>(null)
  const seatResizeRef = useCallback((seat: HTMLDivElement | null): void => {
    seatObserver.current?.disconnect()
    seatObserver.current = null
    const scroller = seat?.parentElement ?? null
    if (seat === null || scroller === null) return
    seatObserver.current = new ResizeObserver(() => {
      scroller.style.setProperty('--alakai-composer-height', `${seat.offsetHeight}px`)
      scroller.style.setProperty(
        '--alakai-conversation-viewport-height',
        `${scroller.clientHeight}px`,
      )
    })
    seatObserver.current.observe(seat)
    seatObserver.current.observe(scroller)
  }, [])

  const sessionWorkspace = sessionId === undefined
    ? undefined
    : workspaces.items.find(workspace => workspace.sessionIds.includes(sessionId))
  const pendingWorkspace = workspaces.items.find(
    workspace => workspace.workspaceId === pendingWorkspaceId,
  )
  const startupWorkspace = sessionId === undefined
    ? workspaces.items.find(workspace => workspace.workspaceId === webStartup.workspaceId)
    : undefined
  const presentation = startupWorkspace === undefined ? undefined
    : `${startupWorkspace.workspaceId}:${webStartup.heroPresentation ?? 0}`
  const scope: WorkspaceScopeView | undefined = startupWorkspace === undefined ? undefined
    : chosenScope !== undefined && chosenScope.presentation === presentation ? chosenScope.scope
    : { kind: 'workspace', workspaceId: startupWorkspace.workspaceId, root: startupWorkspace.path }
  const verifyingScope = pendingScope !== undefined && pendingScope === presentation
  const draftMode = modeChoice !== undefined && modeChoice.presentation === presentation ? modeChoice.mode : 'ordinary'
  const modeLabel = executionMode === undefined ? undefined : t(`executionMode.${executionMode}`)
  const modeBadge = modeLabel === undefined || !canChooseMode ? null : (
    <span className={css.fixedScope} data-session-execution-mode={executionMode}
      aria-label={t('executionMode.current', { mode: modeLabel })}>{modeLabel}</span>
  )

  // Clear the pending pick once the session lands in it, or when the picked
  // workspace disappears from a ready list (deleted from the sidebar).
  useEffect(() => {
    if (pendingWorkspaceId === undefined) return
    if (sessionWorkspace?.workspaceId === pendingWorkspaceId
      || (workspaces.phase === 'ready' && pendingWorkspace === undefined)) {
      setPendingWorkspaceId(undefined)
    }
  }, [pendingWorkspaceId, sessionWorkspace?.workspaceId, workspaces.phase, pendingWorkspace])

  const zone: InputZone | undefined =
    session === undefined || inputState === undefined ? undefined : { session, input: inputState }

  // The chip is a selector; label resolution walks the flow top-down:
  //   1. a just-picked workspace (pending) → its title;
  //   2. cold start, no session yet → placeholder ("Choose workspace");
  //   3. the blank session's workspace is in the list → its title;
  //   4. list still loading → cwd folder name bridges so the title does not
  //      flash on refresh (empty cwd → placeholder);
  //   5. list ready but no owning workspace (deleted from the sidebar) →
  //      placeholder, never the deleted folder's name via cwd.
  // A title still automatic reads in the reader's language, matching the
  // sidebar row the same Workspace has there.
  const storedChipTitle = (webStartup.enabled ? undefined : pendingWorkspace?.title) ?? startupWorkspace?.title
    ?? (sessionId === undefined
      ? undefined
      : sessionWorkspace?.title
        ?? (workspaces.phase === 'ready' || cwd === undefined || cwd === ''
          ? undefined
          : workspaceLabel(cwd)))
  const chipTitle = storedChipTitle === undefined
    ? undefined
    : workspaceDisplayTitle(storedChipTitle, t('workspace.defaultName'))

  const closeWorkspacePicker = (): void => {
    workspaceSelection.current?.abort()
    workspaceSelection.current = undefined
    setPendingWorkspaceId(undefined)
    setPickerOpen(false)
  }

  const openWorkspace = (workspaceId: WorkspaceId): void => {
    workspaceSelection.current?.abort()
    const selection = new AbortController()
    workspaceSelection.current = selection
    setPendingWorkspaceId(workspaceId)
    if (!webStartup.enabled) setPickerOpen(false)
    const opening = webStartup.enabled ? selectWorkspace(workspaceId, selection.signal) : selectWorkspace(workspaceId)
    void opening.then(
      () => { if (webStartup.enabled && !selection.signal.aborted) setPickerOpen(false) },
      () => { /* The Workspace notice reports a refusal. */ },
    ).finally(() => {
      if (workspaceSelection.current !== selection) return
      workspaceSelection.current = undefined
      setPendingWorkspaceId(undefined)
    })
  }

  const workspacePicker = (
    <>
      <WorkspaceChip
        buttonRef={pickerAnchor}
        label={chipTitle}
        menuOpen={pickerOpen}
        onClick={() => { if (pickerOpen) closeWorkspacePicker(); else setPickerOpen(true) }}
        t={t}
      />
      {renderSlot('conversation.hero.workspace', {
        open: pickerOpen,
        anchorRef: pickerAnchor,
        selectedId: (webStartup.enabled ? undefined : pendingWorkspaceId) ?? sessionWorkspace?.workspaceId ?? startupWorkspace?.workspaceId,
        isSelectionPending: webStartup.enabled === true && pendingWorkspaceId !== undefined,
        onPick: openWorkspace,
        onClose: closeWorkspacePicker,
      })}
    </>
  )
  const heroWorkspaceRow = (
    <div className={css.heroWorkspaceRow} data-draft-context="">
      {startupWorkspace !== undefined && scope !== undefined && presentation !== undefined
        ? <Fragment key={presentation}>{renderSlot('conversation.hero.scope', {
            workspace: startupWorkspace, scope,
            onConfirm: selection => { setChosenScope({ presentation, scope: selection }) },
            onPending: pending => { setPendingScope(pending ? presentation : undefined) },
          }, { fallback: workspacePicker })}</Fragment>
        : webStartup.enabled && sessionId !== undefined
          ? cwd && <span className={css.fixedScope} data-session-scope="" title={cwd} aria-label={t('hero.scopeFixed', { path: cwd })}>{workspaceLabel(cwd)}</span>
          : workspacePicker}
      {renderSlot('conversation.hero.agentPreset', {})}
      {sessionId === undefined && scope !== undefined && canChooseMode ? (
        <select
          className={css.executionMode}
          aria-label={t('executionMode.label')}
          value={draftMode}
          onChange={event => setModeChoice({ presentation, mode: event.target.value === 'strict' ? 'strict' : 'ordinary' })}
        >
          <option value="ordinary">{t('executionMode.ordinary')}</option>
          <option value="strict">{t('executionMode.strict')}</option>
        </select>
      ) : modeBadge}
      {sessionId === undefined ? null : <div className={css.heroOptions}>{renderSlot('conversation.hero.options', {})}</div>}
    </div>
  )

  // The placeholder chip ("Choose workspace") and the Workspace-trigger input travel
  // together: no workspace picked yet (cold start, no session at all), or a
  // blank session whose workspace vanished (deleted from the sidebar). The
  // bar is ONE session-maybe slot rendered unconditionally — inert is a prop,
  // not a different tree, so the textarea DOM survives the transition.
  const inert = sessionId === undefined || (hero && chipTitle === undefined)
  const recovering = sessionId !== undefined && sessionId === webStartup.recoverySessionId
  // A raised block is the same inert posture with the blocker's own reason:
  // one disabled textarea, never a second tree. The no-workspace state wins
  // when both hold — picking a workspace is the earlier prerequisite.
  const blocked = !inert && composerBlock !== undefined
  const composerBar = () => (
    <div className={clsx(css.composerStack, hero && css.composerHero)}>
      {hero && <HeroShell t={t} renderSlot={renderSlot} web={webStartup.enabled === true}
        presentation={webStartup.heroPresentation}
        problem={sessionId === undefined ? webStartup.problem : undefined} />}
      {hero && heroWorkspaceRow}
      {!hero && modeBadge !== null && <div className={css.heroWorkspaceRow}>{modeBadge}</div>}
      {zone !== undefined && renderSlot('conversation.input.dock', zone)}
      {renderSlot('conversation.composer.bar', {
        variant: hero ? 'hero' : 'composer',
        ...(inert
          ? scope === undefined ? {
            disabled: true,
            placeholder: t('placeholder.workspace'),
            workspacePickerOpen: pickerOpen,
            onRequestWorkspace: () => { setPickerOpen(true) },
          } : verifyingScope ? { disabled: true, placeholder: t('hero.scopePending') } : {
            disabled: true,
            placeholder: t('hero.startDraft'),
            onStartDraft: () => { void startWorkspaceDraft(scope.workspaceId, scope, canChooseMode ? draftMode : undefined)
              .catch(() => { /* Workspace notice owns failure. */ }) },
          }
          : blocked
            // Model selection stays available so it can clear a composer block.
            ? { blocked: composerBlock, placeholder: composerBlock.reason }
            : hero ? { placeholder: t('placeholder.hero') } : {}),
      })}
    </div>
  )

  const composer = recovering ? <p className={css.recoveryMessage} role="status">{t('hero.readOnlyRecovery')}</p> : renderSlotChain(
    'conversation.composer',
    { sessionId, session, pendingInteraction },
    { fallback: composerBar(), fallbackOnly: sessionId === undefined, overlay: true },
  )

  // Sticky wraps the whole chain output (fallback + elected overlay), not
  // only `.composerStack`: overlay:true renders those as siblings, and sticky
  // on the fallback alone would leave a business-owned takeover at the content
  // end off-screen when the user is not pinned to the floor.
  const composerSeat = (
    <div ref={seatResizeRef} className={css.composerSeat} data-composer-seat="" data-conversation-region="composer">
      {composer}
    </div>
  )

  return (
    <div
      ref={setBody}
      className={clsx(css.body, props.variant === 'embedded' && css.embeddedBody)}
      data-conversation-content=""
      data-conversation-session={sessionId}
      data-conversation-region="chat"
      data-content-phase={phase}
    >
      {/* The frame wraps the scroll body in every phase, so leaving the home keeps the composer mounted. */}
      {renderSlot('conversation.hero.frame', { hero: hero && props.variant !== 'embedded' }, {
        children: (
          <div className={css.scrollBody} data-conversation-scroll="">
            {sessionId === undefined ? null : <Views />}
            {composerSeat}
          </div>
        ),
      })}
      <WidthControls container={body} phase={phase} />
    </div>
  )
}
