/** Workspace archive and directory UI capability. */

import { Service, type Context } from '@deepseek-ai/cordis'
import type { AccessEffect, RemoteEndpoint } from '@alakai-harness/alakai-api-remote-access/client'
import type { ClientRemote, DirectoryListing, RemoteFailure } from '@alakai-harness/alakai-api-remotes/client'
import type {
  ISessions,
  SessionCreateError,
  SessionBinding,
  SessionReference,
  SessionTarget,
  SessionListState,
  SessionExecutionMode,
} from '@alakai-harness/alakai-api-session-controller/client'
// Type-only: pulls the `agentPreset` Session projection value into this program.
import type {} from '@alakai-harness/alakai-agent-preset-registry/types'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import type { SubagentAddress } from '@alakai-harness/alakai-subagent/client'
import type {
  IWorkspaces, WorkspaceId, WorkspaceScopeView, WorkspaceSnapshot, WorkspaceView,
} from '@alakai-harness/alakai-api-workspace-controller/client'
import type { SessionId } from '@alakai-harness/alakai-session/types'
import type {} from '@alakai-harness/alakai-client-ui-layout/client'
import type {} from '@alakai-harness/alakai-client-ui-renderer/client'
import type {} from '@alakai-harness/alakai-client-ui-session/client'
import type { HostObservable } from '@alakai-harness/alakai-client-ui-slots'
import type { DraftInitializationOptions, WebStartupState } from '@alakai-harness/alakai-client-ui-conversation/client'
import type { RowToast } from './contract/slots.ts'
import { pinOrderAccounts, pinOrderSource } from './pin-order.ts'
import type { WorkspaceViewStoreActions } from './stores.ts'

interface MainSelection {
  readonly sessionId?: SessionId
  readonly subagentAddress?: SubagentAddress
}

const WORKSPACE_CHOICE_KEY = 'alakai.workspace.current.v1'

function readWorkspaceChoice(): WorkspaceId | undefined {
  try {
    const raw = globalThis.localStorage?.getItem(WORKSPACE_CHOICE_KEY)
      ?? globalThis.localStorage?.getItem('alakai.workspace.current')
    if (raw === undefined || raw === null) return undefined
    const choice: unknown = JSON.parse(raw)
    if (typeof choice === 'object' && choice !== null && 'workspaceId' in choice
      && typeof choice.workspaceId === 'string' && choice.workspaceId !== '') return choice.workspaceId as WorkspaceId
  } catch (reason: unknown) {
    console.warn('could not read the saved Workspace selection:', reason)
  }
  return undefined
}

/** Content preparation and Agent preset for the Session a Workspace flow opens. */
export interface StartSessionOptions extends DraftInitializationOptions {
  /** Agent preset the Session runs; the Host default when omitted. */
  readonly agentPreset?: string
}

type WorkspaceDraftOptions = Pick<StartSessionOptions, 'agentPreset'> & {
  readonly placement?: WorkspaceScopeView
  readonly executionMode?: SessionExecutionMode
}

/** Workspace archive and directory operations consumed by Client UI domains. */
export interface UiWorkspace {
  /** Sessionless startup presentation. Native Desktop publishes the empty state. */
  readonly webStartup: HostObservable<WebStartupState>
  /**
   * Select a Session and show its Conversation as one UI navigation action.
   * @param target - known Session identity or durable direct-parent subagent address to display.
   */
  openSession(target: SessionTarget): void
  /** Open a readable member of the currently confirmed Web Workspace.
   * @param workspaceId - Workspace captured by the initiating view.
   * @param sessionId - Session targeted in that view.
   * @param signal - cancellation from the initiating search or list.
   * @returns true for an open chat, false for unavailability, and undefined for cancellation.
   */
  openWorkspaceMember(workspaceId: WorkspaceId, sessionId: SessionId, signal?: AbortSignal): Promise<boolean | undefined>
  /** Check whether an ungrouped historical Session can be offered in recovery.
   * @param sessionId - listed Session identity.
   * @returns whether the current snapshot permits explicit read-only recovery.
   */
  canRecoverHistory(sessionId: SessionId): boolean
  /** Open authorized history without binding it to a Workspace or enabling the composer.
   * @param sessionId - historical Session explicitly selected by the Peer.
   * @param signal - recovery dialog cancellation.
   * @returns true for open history, false for unavailability, and undefined for cancellation.
   */
  recoverHistory(sessionId: SessionId, signal?: AbortSignal): Promise<boolean | undefined>
  /**
   * Confirm a Workspace and show its New chat. Desktop opens the reusable blank.
   * @param workspaceId - target Workspace.
   * @param signal - optional cancellation from the initiating picker.
   * @returns completion of the current request; rejects if the Workspace cannot be confirmed.
   */
  selectWorkspace(workspaceId: WorkspaceId, signal?: AbortSignal): Promise<void>
  /** Recheck the last saved Web Workspace after launch or access recovery fails. */
  retryWorkspaceSelection(): void
  /**
   * Connect a Workspace and open its Session unless a later navigation supersedes it.
   * @param workspaceId - target Workspace.
   * @param beforeOpen - optional synchronous preparation for the selected Session,
   * skipped after supersession; a throw aborts the open and releases the retained reference.
   * @param options - choices for the Session the connection creates or reuses.
   * @returns completion; a superseded request may create a Session but does not open it.
   * @throws on failure; a refused creation is also shown through the Workspace
   * notice unless a later navigation or disposal superseded the request.
   */
  openWorkspace(
    workspaceId: WorkspaceId,
    beforeOpen?: (sessionId: SessionId) => void,
    options?: WorkspaceDraftOptions,
  ): Promise<void>
  /**
   * Fork a Session without changing the current selection.
   * @param sessionId - source Session.
   * @param onCreated - observer before the optional child-title update.
   * @param options - optional permission to start source migration; omission preserves the Host default.
   * @returns the child SessionId after creation and inherited-title increment.
   */
  forkSession(
    sessionId: SessionId,
    onCreated?: (childId: SessionId) => void,
    options?: Pick<Parameters<ISessions['fork']>[0], 'allowMigration'>,
  ): Promise<SessionId>
  /**
   * Resolve the Session for a new conversation in a Workspace: navigation names the first reusable
   * blank member — listed in the Workspace, not archived, and listing no preset or the requested one —
   * and the Host reuses it under the requested preset or its default, creating another Session when it
   * reuses none. Concurrent calls for the same Workspace and preset share one attempt.
   * @param workspaceId - target Workspace.
   * @param options - choices for the created or reused Session.
   * @returns a Session already addressable through the Session Controller.
   */
  connectWorkspace(workspaceId: WorkspaceId, options?: Pick<StartSessionOptions, 'agentPreset'>): Promise<SessionId>
  /**
   * Open the Workspace blank `connectWorkspace` resolves, so New Session returns to that blank's
   * unsent draft. A creation the Host refuses is shown through the Workspace notice and leaves the
   * selection as it was.
   * @param workspaceId - explicit target; absent inherits the current or most recent Workspace.
   * @param options - initial content, the blank's preset, and `whenDraftExists`, which decides
   * whether existing text or attachments are kept, replaced, or followed by the prompt.
   */
  startSession(workspaceId?: WorkspaceId, options?: StartSessionOptions): void
  /**
   * Archive a Session and clear it when it is the current selection.
   * @param sessionId - Session to archive.
   * @param options - `stopActivity` asks the Host to stop the Session's running work instead of refusing.
   */
  archiveSession(sessionId: SessionId, options?: { readonly stopActivity?: boolean }): Promise<void>
  /**
   * Unarchive a Session, restoring it to its recorded Workspace position.
   * @param sessionId - Session to unarchive.
   */
  unarchiveSession(sessionId: SessionId): Promise<void>
  /**
   * Pin a Session on the Host, then lead it in its accounts' saved orders
   * (its Workspace group or Ungrouped, and the flat list). The order write
   * reads the memberships current at completion, so reorders that landed
   * while the Host call was pending keep their positions.
   * @param sessionId - Session to pin.
   */
  pinSession(sessionId: SessionId): Promise<void>
  /**
   * Unpin a Session on the Host; saved positions stay as they are.
   * @param sessionId - Session to unpin.
   */
  unpinSession(sessionId: SessionId): Promise<void>
  /**
   * Open the Host-native directory picker.
   * @returns the selected directory, or null when cancelled.
   */
  pickDirectory(): Promise<string | null>
  /**
   * List one Host directory level.
   * @param path - directory path; absent selects the Host home.
   * @param signal - cancellation for a superseded scan.
   * @returns directory entries and breadcrumb ancestry.
   */
  listDirectory(path?: string, signal?: AbortSignal): Promise<DirectoryListing>
  /**
   * Create a child directory.
   * @param path - existing parent directory.
   * @param name - child directory name.
   * @returns created absolute path.
   */
  createDirectory(path: string, name: string): Promise<string>
  /**
   * Keep `callback`'s effects installed while the current Peer may call
   * `action` on one Workspace resource, with the semantics of
   * `ctx.remoteAccess.whenAccess`: `useWorkspaceAccess` answers the same
   * question during render.
   * @param workspaceId - the Workspace resource the guarded effects depend on.
   * @param action - endpoint action the guarded effects depend on.
   * @param callback - creates one disposer or an iterable of disposers.
   * @returns idempotent disposer owned by the caller's Cordis fiber.
   */
  whenAccess(workspaceId: WorkspaceId, action: RemoteEndpoint, callback: () => AccessEffect): () => void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Cross-Controller Workspace navigation and directory UI capability. */
    uiWorkspace: UiWorkspace
  }
}

/** Structured directory failure exposed to directory UI consumers. */
export class DirectoryBrowseError extends Error {
  override readonly name = 'DirectoryBrowseError'

  /** @param rpcError - Host directory business failure. */
  constructor(readonly rpcError: RemoteFailure) {
    super(`directory browse failed: ${rpcError.code}: ${rpcError.message}`)
  }
}

/** Implements Workspace archive and directory UI operations. */
class UiWorkspaceService extends Service implements UiWorkspace {
  /** The latest creation per Workspace, shared by matching preset and placement requests. */
  private readonly connecting = new Map<WorkspaceId, {
    readonly agentPreset: string | undefined
    readonly executionMode?: SessionExecutionMode
    readonly scope: string | undefined
    readonly attempt: Promise<SessionId>
  }>()
  private readonly lifetime = new AbortController()
  private readonly selection = createSnapshotStore<MainSelection>(
    {}, { persist: { name: 'alakai.sessions.current' } },
  )
  private rememberedWorkspaceId: WorkspaceId | undefined
  readonly webStartup = createSnapshotStore<WebStartupState>({})
  private mainReference: SessionReference | undefined
  private restorationNavigation: AbortSignal | undefined

  /**
   * @param ctx - Client root Context.
   * @param directoryPicker - the directory-picking Remote namespace.
   * @param workspaces - pure Workspace Controller.
   * @param sessions - pure Session Controller.
   * @param view - the browser's viewing-store write set (one instance shared with its registration).
   * @param notify - show one notice through the Workspace notice channel.
   * @param inspectWorkspace - verify the stored Workspace root on the Host.
   */
  constructor(
    ctx: Context,
    private readonly directoryPicker: ClientRemote['directoryPicker'],
    private readonly workspaces: IWorkspaces,
    private readonly sessions: ISessions,
    private readonly view: Pick<WorkspaceViewStoreActions, 'pinSessionOrder'>,
    private readonly notify: (toast: RowToast) => void,
    private readonly inspectWorkspace: (workspaceId: WorkspaceId) => Promise<boolean>,
  ) {
    super(ctx, 'uiWorkspace')
    ctx.effect(() => {
      const launch = ctx.get('webLaunch')
      const stop = launch === undefined ? this.watchNavigation() : this.watchWebNavigation(launch)
      return () => {
        stop()
        this.lifetime.abort()
        const reference = this.mainReference
        this.mainReference = undefined
        reference?.release()
      }
    }, 'ui-workspace: Workspace navigation policy')
  }

  connectWorkspace(workspaceId: WorkspaceId, options: Pick<StartSessionOptions, 'agentPreset'> = {}): Promise<SessionId> {
    return this.connectBlank(workspaceId, options)
  }

  /**
   * @param reuse - preset for the reused or created blank.
   */
  private async connectBlank(
    workspaceId: WorkspaceId,
    reuse: WorkspaceDraftOptions,
  ): Promise<SessionId> {
    const workspace = this.workspaces.list.getSnapshot().items
      .find(item => item.workspaceId === workspaceId)
    if (workspace === undefined) {
      throw new Error(`uiWorkspace.connectWorkspace: unknown workspace ${workspaceId}`)
    }
    const scope = reuse.placement?.kind === 'project' ? reuse.placement.projectId : reuse.placement?.kind
    const inflight = this.connecting.get(workspaceId)
    if (inflight !== undefined && inflight.agentPreset === reuse.agentPreset && inflight.scope === scope
      && inflight.executionMode === reuse.executionMode) return inflight.attempt

    const attempt = this.createInWorkspace(workspace, reuse).finally(() => {
      if (this.connecting.get(workspaceId)?.attempt === attempt) this.connecting.delete(workspaceId)
    })
    this.connecting.set(workspaceId, { agentPreset: reuse.agentPreset, scope, attempt,
      ...(reuse.executionMode === undefined ? {} : { executionMode: reuse.executionMode }) })
    return attempt
  }

  /** Name the first reusable member blank; a requested preset also skips blanks listing another preset. */
  private createInWorkspace(workspace: WorkspaceView, options: WorkspaceDraftOptions): Promise<SessionId> {
    const archived = this.workspaces.list.getSnapshot().archivedSessionIds
    const sessions = this.sessions.list.getSnapshot()
    const verified = options.placement
    const root = verified?.root ?? workspace.path
    const blank = options.executionMode === 'strict' ? undefined : sessions.ids.find((id) => {
      const summary = sessions.byId[id]
      const listed = summary?.projectionValues?.agentPreset
      return summary !== undefined && summary.blank && summary.cwd === root
        && summary.executionMode !== 'strict' && summary.executionMode !== 'unknown'
        && workspace.sessionIds.includes(id) && !archived.includes(id)
        && (options.agentPreset === undefined || typeof listed !== 'string' || listed === options.agentPreset)
    })
    const placement = verified === undefined ? { workspaceId: workspace.workspaceId } : {
      placement: verified.kind === 'workspace'
        ? { kind: 'workspace' as const, workspaceId: verified.workspaceId }
        : { kind: 'project' as const, workspaceId: verified.workspaceId, projectId: verified.projectId },
    }
    return this.createNamed({
      ...placement,
      ...(options.executionMode === undefined ? {} : { executionMode: options.executionMode }),
      ...(blank === undefined ? {} : { sessionId: blank }),
      ...(options.agentPreset === undefined ? {} : { agentPreset: options.agentPreset }),
    })
  }

  /**
   * Create through the Host. A named blank the Host declined may still read as
   * blank from stale cached list metadata, which hides it from the Session tree;
   * its projections are reloaded so the row reflects its log.
   */
  private async createNamed(request: NonNullable<Parameters<ISessions['create']>[0]>): Promise<SessionId> {
    const sessionId = await this.sessions.create(request)
    const named = request.sessionId
    if (named !== undefined && named !== sessionId) {
      void this.sessions.refreshProjections(named).catch((reason: unknown) => {
        console.warn('declined blank Session projection reload failed:', reason)
      })
    }
    return sessionId
  }

  /**
   * Reopen a saved blank Session under the preset its log recorded, or under
   * the Host default once that preset no longer activates. Listed values are
   * cached hints that can lag the log after an unclean Host exit, so the
   * Session's projections are reloaded before the preset is read; a Session
   * that still awaits a format migration reloads only those cached hints.
   */
  private async restoreBlank(workspaceId: WorkspaceId, sessionId: SessionId): Promise<SessionId> {
    await this.sessions.refreshProjections(sessionId)
    const recorded = this.sessions.list.getSnapshot().byId[sessionId]?.projectionValues?.agentPreset
    const request = { workspaceId, sessionId }
    if (typeof recorded !== 'string') return this.createNamed(request)
    try {
      return await this.createNamed({ ...request, agentPreset: recorded })
    } catch (error: unknown) {
      const code = sessionCreateErrorOf(error)?.rpcError.code
      if (code !== 'agent-preset/not-found' && code !== 'agent-preset/invalid') throw error
      return this.createNamed(request)
    }
  }

  openSession(target: SessionTarget): void {
    this.replaceMain(target, this.lifetime.signal, 'reveal')
  }

  async openWorkspaceMember(workspaceId: WorkspaceId, sessionId: SessionId, signal?: AbortSignal): Promise<boolean | undefined> {
    const eligible = (): boolean => this.webStartup.getSnapshot().workspaceId === workspaceId
      && this.selectableWorkspace(workspaceId) !== undefined && this.canOpenLinkedSession(sessionId)
    return this.openVerifiedHistory(sessionId, eligible, false, signal)
  }

  /** Open a Session exposed to a Web Peer without Workspace inspection.
   * @param sessionId - Session selected from the Peer’s list.
   * @param mayBrowseGrantedSessions - whether the current grants still use the Session-only list.
   * @returns true for an open Session, false for unavailability, and undefined for cancellation.
   */
  openGrantedSession(sessionId: SessionId, mayBrowseGrantedSessions: () => boolean): Promise<boolean | undefined> {
    const eligible = () => mayBrowseGrantedSessions()
      && this.sessions.list.getSnapshot().ids.includes(sessionId)
      && !this.workspaces.list.getSnapshot().archivedSessionIds.includes(sessionId)
      && this.mayReadHistory(sessionId)
    return this.openVerifiedHistory(sessionId, eligible, false)
  }


  canRecoverHistory(sessionId: SessionId): boolean {
    const list = this.sessions.list.getSnapshot()
    const row = list.byId[sessionId]
    const registry = this.workspaces.list.getSnapshot()
    return this.ctx.get('webLaunch') !== undefined && list.phase === 'ready'
      && list.ids.includes(sessionId) && row !== undefined && !row.blank && row.origin === undefined
      && registry.phase === 'ready' && registry.state === 'idle' && !registry.archivedSessionIds.includes(sessionId)
      && !registry.items.some(workspace => workspace.sessionIds.includes(sessionId))
      && this.mayReadHistory(sessionId)
  }

  recoverHistory(sessionId: SessionId, signal?: AbortSignal): Promise<boolean | undefined> {
    return this.openVerifiedHistory(sessionId, () => this.canRecoverHistory(sessionId), true, signal)
  }

  private async openVerifiedHistory(sessionId: SessionId, eligible: () => boolean, recovery: boolean, signal?: AbortSignal): Promise<boolean | undefined> {
    if (signal?.aborted) return undefined
    if (!eligible()) return false
    const navigation = AbortSignal.any([
      this.ctx.layout.beginNavigation(), this.lifetime.signal, ...(signal === undefined ? [] : [signal]),
    ])
    const opening = this.sessions.retain(sessionId, { source: 'workspaceOperation', signal: navigation,
      ...(recovery ? { activateAgent: false } : {}) })
    try {
      const binding = await opening.ready
      if (navigation.aborted) return undefined
      const session = binding.session.getSnapshot()
      if (!eligible() || session.openState !== 'open' || session.removed) return false
      const { recoverySessionId: previous, ...current } = this.webStartup.getSnapshot()
      if (recovery) this.webStartup.set({ ...current, recoverySessionId: sessionId })
      else if (previous !== undefined) this.webStartup.set(current)
      return this.replaceMain(sessionId, navigation, 'reveal', undefined, !recovery)
    } catch (reason: unknown) {
      if (navigation.aborted) return undefined
      throw reason
    } finally {
      opening.release()
    }
  }

  async selectWorkspace(workspaceId: WorkspaceId, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted === true) return
    if (this.ctx.get('webLaunch') === undefined) return this.openWorkspace(workspaceId)
    const navigation = AbortSignal.any([
      this.ctx.layout.beginNavigation(), this.lifetime.signal, ...(signal === undefined ? [] : [signal]),
    ])
    const candidate = this.selectableWorkspace(workspaceId)
    try {
      const verified = candidate !== undefined && await this.inspectWorkspace(workspaceId)
      if (navigation.aborted) return
      if (!verified || this.selectableWorkspace(workspaceId)?.path !== candidate?.path) {
        throw new Error(this.ctx.locale.bind('workspace')('switch.unavailable'))
      }
    } catch (reason: unknown) {
      if (navigation.aborted) return
      const message = this.ctx.locale.bind('workspace')('switch.unavailable')
      this.notify({ kind: 'navigationFailed', message })
      throw new Error(message, { cause: reason })
    }
    this.confirmWorkspace(workspaceId, true)
    this.clearMain()
  }

  private selectableWorkspace(workspaceId: WorkspaceId): WorkspaceView | undefined {
    const snapshot = this.workspaces.list.getSnapshot()
    if (snapshot.phase !== 'ready' || snapshot.state !== 'idle' || !this.mayInspectWorkspace(workspaceId)) return undefined
    return snapshot.items.find(workspace => workspace.workspaceId === workspaceId)
  }

  retryWorkspaceSelection(): void {
    const saved = this.rememberedWorkspaceId
    if (saved === undefined || this.webStartup.getSnapshot().problem !== 'workspaceUnavailable') return
    void this.selectWorkspace(saved).catch(() => { /* The Workspace notice reports a refusal. */ })
  }

  private mayInspectWorkspace(workspaceId: WorkspaceId): boolean {
    return this.ctx.get('remoteAccess')?.source('workspace', workspaceId, 'workspace/inspectScope').getSnapshot() !== false
  }

  openWorkspace(
    workspaceId: WorkspaceId,
    beforeOpen?: (sessionId: SessionId) => void,
    options: WorkspaceDraftOptions = {},
  ): Promise<void> {
    return this.openWorkspaceSession(workspaceId, beforeOpen, options)
  }

  private async openWorkspaceSession(
    workspaceId: WorkspaceId,
    beforeOpen: ((sessionId: SessionId) => void) | undefined,
    reuse: WorkspaceDraftOptions,
  ): Promise<void> {
    const navigation = AbortSignal.any([this.ctx.layout.beginNavigation(), this.lifetime.signal])
    let sessionId: SessionId
    try {
      if (reuse.placement !== undefined && (reuse.placement.workspaceId !== workspaceId
        || this.webStartup.getSnapshot().workspaceId !== workspaceId || this.selectableWorkspace(workspaceId) === undefined)) {
        throw new Error(this.ctx.locale.bind('workspace')('switch.unavailable'))
      }
      sessionId = await this.connectBlank(workspaceId, reuse)
    } catch (error: unknown) {
      // Reported here, not in connectWorkspace: startup restoration calls that
      // directly and stays console-only.
      if (!navigation.aborted) this.notify({ kind: 'createFailed', message: creationFailureMessage(error) })
      throw error
    }
    if (navigation.aborted) return
    if (this.replaceMain(sessionId, navigation, 'reveal', beforeOpen)) this.confirmWorkspace(workspaceId)
  }

  async forkSession(
    sessionId: SessionId,
    onCreated?: (childId: SessionId) => void,
    options?: Pick<Parameters<ISessions['fork']>[0], 'allowMigration'>,
  ): Promise<SessionId> {
    return this.sessions.fork({
      sessionId,
      increaseTitle: true,
      ...onCreated === undefined ? {} : { onCreated },
      ...options?.allowMigration === undefined ? {} : { allowMigration: options.allowMigration },
    })
  }

  startSession(workspaceId?: WorkspaceId, options?: StartSessionOptions): void {
    const { agentPreset, ...draft } = options ?? {}
    const draftOptions = options === undefined ? undefined : draft
    const initializeDraft = draftOptions !== undefined && (draftOptions.prompt !== undefined
      || (draftOptions.whenDraftExists ?? (draftOptions.clearPreviousDraft === true ? 'replace' : 'keep')) === 'replace')
    const workspace = this.workspaces.list.getSnapshot()
    const sessions = this.sessions.list.getSnapshot()
    const current = this.mainReference?.sessionId
    const currentWorkspaceId = current === undefined
      ? undefined
      : workspace.items.find(item => item.sessionIds.includes(current))?.workspaceId
    const web = this.ctx.get('webLaunch') !== undefined
    const fallback = !web
      ? workspace.phase === 'ready' && sessions.phase === 'ready' ? recentWorkspace(workspace.items, sessions.byId) : undefined
      : this.webStartup.getSnapshot().workspaceId
    const target = workspaceId ?? currentWorkspaceId ?? fallback
    if (web && agentPreset === undefined && !initializeDraft) {
      if (workspaceId !== undefined && workspaceId !== fallback) {
        void this.selectWorkspace(workspaceId).catch((reason: unknown) => { console.warn('workspace selection failed:', reason) })
      } else {
        this.showNewChat()
        this.clearMain()
      }
      return
    }
    if (target === undefined) {
      if (initializeDraft) {
        this.notify({ kind: 'createFailed', message: this.ctx.locale.bind('workspace')('draft.workspaceRequired') })
        return
      }
      this.clearMain()
      return
    }
    const opening = this.openWorkspace(target, initializeDraft ? (id) => {
      const binding = this.sessions.binding(id)
      if (binding === undefined) this.draftPreparationFailed()
      this.prepareDraft(binding, draftOptions)
    } : undefined, agentPreset === undefined ? {} : { agentPreset })
    void opening.catch(
      (reason: unknown) => { console.warn('new session failed:', reason) },
    )
  }

  private prepareDraft(binding: SessionBinding, options: DraftInitializationOptions): void {
    const conversation = this.ctx.get('conversation')
    if (conversation === undefined) this.draftPreparationFailed()
    if (conversation.input.requestDraftInitialization(binding, options) === 'blocked') this.draftPreparationFailed()
  }

  private draftPreparationFailed(): never {
    const message = this.ctx.locale.bind('workspace')('draft.initializationFailed')
    this.notify({ kind: 'createFailed', message })
    throw new Error(message)
  }

  async archiveSession(sessionId: SessionId, options: { readonly stopActivity?: boolean } = {}): Promise<void> {
    await this.workspaces.archiveSession(sessionId, options)
    if (this.mainReference?.sessionId === sessionId) this.clearMain()
  }

  async unarchiveSession(sessionId: SessionId): Promise<void> {
    await this.workspaces.unarchiveSession(sessionId)
  }

  async pinSession(sessionId: SessionId): Promise<void> {
    await this.workspaces.pinSession(sessionId)
    const { items, pinnedSessionIds, archivedSessionIds } = this.workspaces.list.getSnapshot()
    this.view.pinSessionOrder(
      sessionId,
      pinOrderAccounts(items, sessionId),
      pinOrderSource(items, this.sessions.list.getSnapshot(), { pinnedSessionIds, archivedSessionIds }),
    )
  }

  async unpinSession(sessionId: SessionId): Promise<void> {
    await this.workspaces.unpinSession(sessionId)
  }

  async pickDirectory(): Promise<string | null> {
    const result = await this.directoryPicker.pick()
    if (!result.ok) throw new Error(`directory picker failed: ${result.error.message}`)
    return result.value
  }

  async listDirectory(path?: string, signal?: AbortSignal): Promise<DirectoryListing> {
    const result = await this.directoryPicker.list(path, signal)
    if (!result.ok) throw new DirectoryBrowseError(result.error)
    return result.value
  }

  async createDirectory(path: string, name: string): Promise<string> {
    const result = await this.directoryPicker.createDirectory(path, name)
    if (!result.ok) throw new DirectoryBrowseError(result.error)
    return result.value
  }

  whenAccess(workspaceId: WorkspaceId, action: RemoteEndpoint, callback: () => AccessEffect): () => void {
    // `ctx.get` traces the service to the caller's Context, which then owns the controller.
    const access = this.ctx.get('remoteAccess')
    /* v8 ignore next -- this plugin injects remoteAccess, so the service is active while uiWorkspace is reachable. */
    if (access === undefined) throw new Error('ui-workspace: whenAccess requires the remoteAccess service')
    return access.whenResourceAccess('workspace', workspaceId, action, callback)
  }

  private confirmWorkspace(workspaceId: WorkspaceId, presentHero = false): void {
    if (this.ctx.get('webLaunch') === undefined) return
    this.rememberedWorkspaceId = workspaceId
    const previous = this.webStartup.getSnapshot().heroPresentation
    const heroPresentation = presentHero ? (previous ?? 0) + 1 : previous
    this.webStartup.set({ enabled: true, workspaceId, ...(heroPresentation === undefined ? {} : { heroPresentation }) })
    try {
      globalThis.localStorage?.setItem(WORKSPACE_CHOICE_KEY, JSON.stringify({ workspaceId }))
    } catch (reason: unknown) {
      console.warn('could not persist the confirmed Workspace:', reason)
      this.notify({ kind: 'navigationFailed', message: this.ctx.locale.bind('workspace')('switch.saveFailed') })
    }
  }

  private showNewChat(): void {
    const current = this.webStartup.getSnapshot()
    this.webStartup.set({ ...current, heroPresentation: (current.heroPresentation ?? 0) + 1 })
  }

  private watchWebNavigation(launch: Context['webLaunch']): () => void {
    this.rememberedWorkspaceId = readWorkspaceChoice()
    this.webStartup.set({ enabled: true })
    const link = launch.requestedSession
    const navigation = link === null
      ? this.lifetime.signal
      : AbortSignal.any([this.ctx.layout.beginNavigation(), this.lifetime.signal])
    let mounted = false
    let inspection: { readonly view: WorkspaceView; available?: boolean } | undefined
    let scheduled = false
    let cancelPaint: (() => void) | undefined
    const reconcile = (): void => {
      if (this.lifetime.signal.aborted) return
      this.clearArchivedCurrent()
      const workspaces = this.workspaces.list.getSnapshot()
      const sessions = this.sessions.list.getSnapshot()
      if (workspaces.phase !== 'ready' || sessions.phase !== 'ready') return
      const saved = this.rememberedWorkspaceId
      const current = this.webStartup.getSnapshot()
      if (current.recoverySessionId !== undefined && this.mainReference?.sessionId === current.recoverySessionId
        && (!this.mayReadHistory(current.recoverySessionId)
          || (workspaces.state === 'idle' && !this.canRecoverHistory(current.recoverySessionId)))) {
        this.clearMain()
        return
      }
      const view = saved !== undefined && this.mayInspectWorkspace(saved)
        ? workspaces.items.find(item => item.workspaceId === saved) : undefined
      let available = view !== undefined
      if (view === undefined) {
        inspection = undefined
      } else if (current.workspaceId !== saved
        || (inspection?.view.workspaceId === view.workspaceId && inspection.view.path !== view.path)) {
        if (inspection === undefined || inspection.view.workspaceId !== view.workspaceId || inspection.view.path !== view.path) {
          const request: NonNullable<typeof inspection> = { view }
          inspection = request
          void this.inspectWorkspace(view.workspaceId).then(
            (available) => {
              if (inspection !== request) return
              request.available = available
              reconcile()
            },
            (reason: unknown) => {
              if (inspection !== request || this.lifetime.signal.aborted) return
              console.warn('could not verify saved Workspace:', reason)
              request.available = false
              reconcile()
            },
          )
        }
        if (inspection.available === undefined) return
        available = inspection.available
      }
      if (saved !== undefined && !available) {
        if (current.problem !== 'workspaceUnavailable') {
          const { workspaceId: _workspaceId, ...presentation } = current
          this.webStartup.set({ ...presentation, problem: 'workspaceUnavailable' })
          if (current.workspaceId !== undefined) this.clearMain()
        }
      } else if (current.workspaceId !== saved || current.problem === 'workspaceUnavailable') {
        const { workspaceId: _workspaceId, problem: _problem, ...presentation } = current
        this.webStartup.set(saved === undefined ? presentation : { ...presentation, workspaceId: saved })
      }
      if (link === null || scheduled || !mounted || navigation.aborted) return
      scheduled = true
      cancelPaint = launch.afterPaint(() => { void this.openLinkedSession(link, navigation) })
    }
    const stopMounted = this.ctx.on('ui-renderer/mounted', () => { mounted = true; reconcile() })
    const stopWorkspaces = this.workspaces.list.subscribe(reconcile)
    const stopSessions = this.sessions.list.subscribe(reconcile)
    const stopAccess = this.ctx.get('remoteAccess')?.changes.subscribe(reconcile)
    reconcile()
    return () => {
      this.lifetime.abort()
      inspection = undefined
      cancelPaint?.()
      stopSessions()
      stopAccess?.()
      stopWorkspaces()
      stopMounted()
    }
  }

  private async openLinkedSession(rawId: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return
    const unavailable = (): void => {
      if (!signal.aborted && this.webStartup.getSnapshot().problem !== 'workspaceUnavailable') {
        this.webStartup.set({ ...this.webStartup.getSnapshot(), problem: 'sessionLinkUnavailable' })
      }
    }
    let reference: SessionReference | undefined
    const release = (): void => {
      const retained = reference
      reference = undefined
      retained?.release()
    }
    try {
      const id = this.sessions.list.getSnapshot().ids.find(sessionId => sessionId === rawId)
      if (id === undefined || !this.canOpenLinkedSession(id)) {
        unavailable()
        return
      }
      const opening = this.sessions.retain(id, { source: 'workspaceOperation', signal })
      reference = opening
      signal.throwIfAborted()
      signal.addEventListener('abort', release, { once: true })
      const binding = await opening.ready
      if (signal.aborted) return
      if (!this.canOpenLinkedSession(id) || binding.session.getSnapshot().openState !== 'open') {
        unavailable()
        return
      }
      this.replaceMain(id, signal, 'reveal')
    } catch (reason: unknown) {
      if (!signal.aborted) {
        console.warn('could not open linked Session:', reason)
        unavailable()
      }
    } finally {
      signal.removeEventListener('abort', release)
      release()
    }
  }

  private canOpenLinkedSession(id: SessionId): boolean {
    const workspaces = this.workspaces.list.getSnapshot()
    const sessions = this.sessions.list.getSnapshot()
    const selected = this.webStartup.getSnapshot().workspaceId
    const workspace = workspaces.items.find(item => item.workspaceId === selected)
    if (workspace === undefined || !workspace.sessionIds.includes(id) || !sessions.ids.includes(id)
      || workspaces.archivedSessionIds.includes(id)) return false
    return this.mayReadHistory(id)
  }

  private mayReadHistory(id: SessionId): boolean {
    let allowed = false
    this.ctx.get('uiSession')?.whenAccess(id, 'session/follow', () => {
      allowed = true
      return () => {}
    })()
    return allowed
  }

  private watchNavigation(): () => void {
    let initial: 'waiting' | 'connecting' | 'done' = 'waiting'
    const reconcile = (): void => {
      if (this.lifetime.signal.aborted) return
      if (this.clearArchivedCurrent()) return
      if (initial !== 'waiting' || this.restorationNavigation?.aborted === true) return
      const workspace = this.workspaces.list.getSnapshot()
      const sessions = this.sessions.list.getSnapshot()
      if (workspace.phase !== 'ready' || sessions.phase !== 'ready') return
      if (this.mainReference !== undefined) {
        initial = 'done'
        return
      }
      initial = 'connecting'
      void this.restoreSelection(workspace, sessions).then(
        () => { initial = 'done' },
        (reason: unknown) => {
          if (this.lifetime.signal.aborted) return
          initial = 'waiting'
          console.warn('initial Session restoration failed:', reason)
        },
      )
    }

    const disposeWorkspaces = this.workspaces.list.subscribe(reconcile)
    const disposeSessions = this.sessions.list.subscribe(reconcile)
    reconcile()
    return () => {
      this.lifetime.abort()
      disposeSessions()
      disposeWorkspaces()
    }
  }

  private async restoreSelection(workspaces: WorkspaceSnapshot, sessions: SessionListState): Promise<void> {
    const saved = this.selection.getSnapshot()
    if (saved.subagentAddress !== undefined) {
      this.replaceMain(saved.subagentAddress, this.lifetime.signal, 'preserve')
      return
    }
    const summary = saved.sessionId === undefined ? undefined : sessions.byId[saved.sessionId]
    const workspace = summary === undefined ? undefined
      : workspaces.items.find(item => item.sessionIds.includes(summary.id))
    if (summary !== undefined && (!summary.blank || workspace === undefined)) {
      this.replaceMain(summary.id, this.lifetime.signal, 'preserve')
      return
    }
    const navigation = AbortSignal.any([this.ctx.layout.beginNavigation(), this.lifetime.signal])
    this.restorationNavigation = navigation
    let sessionId: SessionId | undefined
    if (summary !== undefined && workspace !== undefined && summary.cwd === workspace.path
      && !workspaces.archivedSessionIds.includes(summary.id)) {
      sessionId = await this.restoreBlank(workspace.workspaceId, summary.id)
    }
    let target = workspace?.workspaceId ?? recentWorkspace(workspaces.items, sessions.byId)
    if (target === undefined && workspaces.items.length === 0 && sessions.ids.length === 0) {
      const prepared = await this.initializeDefaultWorkspace(navigation)
      if (navigation.aborted) return
      target = prepared?.workspaceId
    }
    if (sessionId === undefined && target !== undefined) sessionId = await this.connectWorkspace(target)
    if (sessionId !== undefined && !navigation.aborted) {
      this.replaceMain(sessionId, navigation, 'preserve')
    }
  }

  private async initializeDefaultWorkspace(signal: AbortSignal): Promise<WorkspaceView | undefined> {
    try {
      return await this.workspaces.initializeDefault(signal)
    } catch (_error: unknown) {
      if (!signal.aborted) this.notify({ kind: 'defaultWorkspaceFailed' })
      return undefined
    }
  }

  /** @returns true when an archived current selection was cleared. */
  private clearArchivedCurrent(): boolean {
    const current = this.mainReference?.sessionId
    if (current === undefined
      || !this.workspaces.list.getSnapshot().archivedSessionIds.includes(current)) return false
    this.clearMain()
    return true
  }

  private clearMain(): void {
    const previous = this.mainReference
    this.mainReference = undefined
    this.selection.set({})
    const { recoverySessionId, ...startup } = this.webStartup.getSnapshot()
    if (recoverySessionId !== undefined) this.webStartup.set(startup)
    previous?.release()
    this.ctx.layout.selectPanel(null)
  }

  private replaceMain(
    target: SessionTarget,
    signal: AbortSignal,
    panel: 'reveal' | 'preserve',
    beforeOpen?: (sessionId: SessionId) => void,
    activateAgent = true,
  ): boolean {
    signal.throwIfAborted()
    const reference = this.sessions.retain(target, { source: 'mainView', ...(activateAgent ? {} : { activateAgent }) })
    try {
      signal.throwIfAborted()
      beforeOpen?.(reference.sessionId)
      if (signal.aborted) {
        reference.release()
        return false
      }
      const subagentAddress = typeof target === 'string'
        ? this.sessions.subagentAddress(reference.sessionId)
        : target
      this.selection.set({
        sessionId: reference.sessionId,
        ...(subagentAddress === undefined ? {} : { subagentAddress }),
      })
    } catch (error: unknown) {
      reference.release()
      throw error
    }
    const previous = this.mainReference
    this.mainReference = reference
    previous?.release()
    if (panel === 'reveal') this.ctx.layout.selectPanel(null)
    return true
  }

}

/**
 * `error` as the Session Controller's creation failure, or undefined when it
 * is not one. Client plugin bundles do not share error-class identity, so the
 * name decides.
 */
function sessionCreateErrorOf(error: unknown): SessionCreateError | undefined {
  return error instanceof Error && error.name === 'SessionCreateError' ? error as SessionCreateError : undefined
}

/**
 * The words a failed Session creation is reported in: a Host refusal keeps its
 * stable code and message; any other failure keeps its own message.
 */
function creationFailureMessage(error: unknown): string {
  const refused = sessionCreateErrorOf(error)
  if (refused !== undefined) return `${refused.rpcError.code}: ${refused.rpcError.message}`
  return error instanceof Error ? error.message : String(error)
}

/** Stable tie-breaking follows Host Workspace order. */
function recentWorkspace(
  workspaces: readonly WorkspaceView[],
  sessions: SessionListState['byId'],
): WorkspaceId | undefined {
  let selected: WorkspaceId | undefined
  let selectedTime = Number.NEGATIVE_INFINITY
  for (const workspace of workspaces) {
    let latest = Number.NEGATIVE_INFINITY
    for (const sessionId of workspace.sessionIds) {
      const session = sessions[sessionId]
      if (session !== undefined) latest = Math.max(latest, session.updatedAt)
    }
    if (latest === Number.NEGATIVE_INFINITY) latest = Date.parse(workspace.createdAt)
    if (selected === undefined || latest > selectedTime) {
      selected = workspace.workspaceId
      selectedTime = latest
    }
  }
  return selected
}

export { UiWorkspaceService }
