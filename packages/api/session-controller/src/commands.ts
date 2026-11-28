/** Session commands whose activation policy is explicit at each Remote method. */

import type { ProjectionHandle } from '@alakai-harness/alakai-session-projection'
import { continuationProjectionDefinition, type ContinuationState } from './continuation.ts'

import { modelAvailable } from './catalog.ts'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@alakai-harness/alakai-brand'
import type { Agent, ModelSelection as AgentModelSelection, SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import { WorkspaceIsolationUnavailableError } from '@alakai-harness/alakai-agent'
import { readProjectImages } from './project-images.ts'
import { AttachmentError } from '@alakai-harness/alakai-attachment'
import type {
  AttachmentAdmissionPart,
} from '@alakai-harness/alakai-attachment'
import type { FileUploadReceiptId, StagedAttachment } from '@alakai-harness/alakai-client-file-upload/types'
import type {} from '@alakai-harness/alakai-client-file-upload'
import {
  ReasoningEffortId, createUserMessage, freezeMessage,
} from '@alakai-harness/alakai-llm'
import type { MessageId, MessageSource } from '@alakai-harness/alakai-llm'
import { buildForkSeed } from '@alakai-harness/alakai-session/fork'
import { SessionLogOffset, SessionSeq } from '@alakai-harness/alakai-session'
import type { Session, SessionEvent, SessionHeader, SessionId, UserMessage } from '@alakai-harness/alakai-session'
import { SessionQueryError, type SessionObservation } from '@alakai-harness/alakai-session-query'
import { SessionTitleInvalidError } from '@alakai-harness/alakai-session-title'
import { assertNever } from '@alakai-harness/alakai-util-values'
import { RemoteError, remoteErrorOf } from '@alakai-harness/alakai-typert-protocol'
import { SessionPlacementError, WorkspaceScopeError } from '@alakai-harness/alakai-workspace'
import type { VerifiedWorkspaceScope, Workspace, WorkspaceScopeRequest } from '@alakai-harness/alakai-workspace'
import {
  ApiSessionAgentController,
  ApiSessionCwdConflict,
  ApiSessionPresetConflict,
  ApiSessionSubagentOwnership,
  apiSessionPlacementError,
  apiSessionSubagentOwnershipError,
  hasApiSessionSubagentOwner,
  type ApiSessionCreated,
} from './agent.ts'
import type {
  SessionAttachmentRequest,
  SessionAttachmentValue,
  SessionCancelRequest,
  SessionCancelValue,
  SessionCreateRequest,
  SessionCreateValue,
  SessionForkRequest,
  SessionForkValue,
  SessionPromptRequest,
  SessionPromptValue,
  SessionRenameRequest,
  SessionRenameValue,
  SessionSelectModelRequest,
  SessionSelectModelValue,
  SessionUpdateQueueRequest,
  SessionUpdateQueueValue,
  SessionRequestId,
} from './types.ts'

type PromptContentCandidate =
  | SessionPromptRequest['content'][number]
  | Extract<SessionUpdateQueueRequest['action'], { readonly kind: 'edit' }>['content'][number]

/**
 * Whether prompt content carries non-whitespace text or an attachment.
 * @param content - submitted or edited prompt parts.
 * @returns whether any part supplies ordinary prompt content.
 */
export function hasPromptContent(content: readonly PromptContentCandidate[]): boolean {
  return content.some(part => part.type !== 'text' || part.text.trim().length > 0)
}

/**
 * Resolve the omitted-`atSeq` default to the latest completed-turn prefix,
 * including standalone events before the next turn begins.
 */
function latestCompletedPrefixBoundary(events: readonly SessionEvent[]): SessionSeq | undefined {
  const lastTurnEnd = events.findLast(event => event.type === 'turn/end')
  if (lastTurnEnd === undefined) return undefined
  let boundary = lastTurnEnd.seq
  for (const next of events.slice(boundary + 1)) {
    if (next.type === 'turn/start' || (next.type === 'user/message' && next.surfaceOp === 'append')
      || next.type === 'agent/inbox/spliced') break
    boundary = next.seq
  }
  return boundary
}

/** Implements Session business commands delegated by the Session Controller Remote service. */
export class SessionCommandController {
  /** First-insertion facts cached per exact Session; the log remains the recovery source. */
  private readonly promptReceipts = new WeakMap<Session, {
    offset: SessionLogOffset
    messages: Set<MessageId>
    requests: Set<SessionRequestId>
  }>()

  private continuation!: ProjectionHandle<ContinuationState>

  /** Register complete-history empty-prompt eligibility. @returns when command admission is ready. */
  async initialize(): Promise<void> {
    this.continuation = await this.ctx.sessionProjections.register(continuationProjectionDefinition)
  }

  /**
   * @param ctx - Host context carrying Agent, model, attachment, title, and Workspace services.
   * @param agents - sole owner of create, resume, and Agent composition.
   * @param defaultCwd - project directory used when create names neither a Workspace nor a cwd.
   */
  constructor(
    private readonly ctx: Context,
    private readonly agents: ApiSessionAgentController,
    private readonly defaultCwd: string,
  ) {}

  /**
   * Create one ordinary Session for a new conversation, reusing the named
   * blank Session while it is an unarchived member of the requested Workspace.
   * @param request - optional blank Session to reuse, location, and Agent preset.
   * @param signal - cancellation for creation and explicit placement.
   * @returns the created or reused Session identity and its preset when configured.
   */
  async create(request: SessionCreateRequest, signal?: AbortSignal): Promise<SessionCreateValue> {
    const mode = request.executionMode
    if (mode !== undefined && mode !== 'ordinary' && mode !== 'strict') {
      throw new RemoteError('gateway/bad-request', 'Unknown Session execution mode.', {})
    }
    if (mode === 'ordinary' && this.ctx.agents.strictWorkspaceIsolation) {
      throw new RemoteError('session/isolation-unavailable', 'This Host requires strict Workspace isolation.', {})
    }
    const refusal = this.agents.isolationRefusal(request.placement !== undefined || request.workspaceId !== undefined,
      mode === 'strict' || this.ctx.agents.strictWorkspaceIsolation)
    if (refusal !== undefined) throw refusal
    if (request.workspaceId !== undefined && request.cwd !== undefined) {
      throw new RemoteError('gateway/bad-request', 'session.create accepts workspaceId or cwd, not both', {})
    }
    if (request.placement !== undefined && (request.workspaceId !== undefined || request.cwd !== undefined)) {
      throw new RemoteError('gateway/bad-request', 'Session placement cannot be combined with a workspaceId or cwd.', {})
    }
    let workspace: Workspace | undefined
    if (request.workspaceId !== undefined) {
      workspace = this.ctx.workspaceRegistry.get(request.workspaceId)
      if (workspace === undefined) {
        throw new RemoteError('workspace/not-found', `workspace "${request.workspaceId}" not found`, {
          workspaceId: request.workspaceId,
        })
      }
    }
    const requestedPlacement: WorkspaceScopeRequest | undefined = request.placement
      ?? (workspace !== undefined && this.ctx.get('workspaceSessionPlacements')?.supportsSessionPlacement === true
        ? { kind: 'workspace', workspaceId: workspace.id }
        : undefined)
    let created: ApiSessionCreated
    try {
      signal?.throwIfAborted()
      const placement = requestedPlacement === undefined ? undefined : await this.ctx.workspaceRegistry.resolveScope(requestedPlacement)
      created = await this.agents.createSession({
        ...(mode === undefined ? {} : { executionMode: mode }),
        ...(request.sessionId === undefined ? {} : { sessionId: request.sessionId }),
        cwd: placement?.root ?? workspace?.path ?? request.cwd ?? this.defaultCwd,
        ...(placement === undefined ? {} : { placement }),
        ...(signal === undefined ? {} : { signal }),
        ...(request.agentPreset === undefined ? {} : { agentPreset: request.agentPreset }),
        reusable: sessionId => !this.ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)
          && (workspace === undefined || workspace.sessionIds.includes(sessionId)),
      })
    } catch (error) {
      if (signal?.aborted === true) throw error
      this.rejectCreation(error)
    }
    const sessionId = created.agent.id
    if (workspace !== undefined && requestedPlacement === undefined) {
      try {
        await workspace.attachSession(sessionId)
      } catch (error) {
        throw new RemoteError(
          'session/workspace-attach-failed',
          `session "${sessionId}" was created but could not attach to workspace "${workspace.id}": ${String(error)}`,
          { sessionId, workspaceId: workspace.id },
        )
      }
    }
    const executionMode = this.ctx.agents.isStrictSession(created.agent.session) ? 'strict' : mode
    return { sessionId, ...(executionMode === undefined ? {} : { executionMode }),
      ...(created.agentPreset === undefined ? {} : { agentPreset: created.agentPreset }) }
  }

  /**
   * Validate and record one Session model selection; save the default in the background.
   * @param request - Session identity and requested model selection.
   * @returns the normalized selection recorded for the Session, without waiting for default persistence.
   */
  async selectModel(request: SessionSelectModelRequest): Promise<SessionSelectModelValue> {
    const agent = await this.resolveAgent(request.sessionId)
    return this.agents.serializeImageAdmission(agent, async () => {
      try {
        await this.requireModel(request)
        const selected: AgentModelSelection = {
          provider: request.provider,
          model: request.model,
          ...(request.reasoningEffort === undefined
            ? {}
            : { reasoningEffort: ReasoningEffortId(request.reasoningEffort) }),
        }
        await this.ctx.llm.resolveCallConfig(selected)
        agent.model.select(selected)
        void this.ctx.agentDefaultModel.saveSelection(selected).catch((error: unknown) => {
          this.ctx.logger.warn(
            `session-controller: model selection changed for the Session but the default was not saved: ${String(error)}`,
          )
        })
        return { selected: { ...selected } }
      } catch (error) {
        if (remoteErrorOf(error) !== undefined) throw error
        throw new RemoteError(
          'session/model-unavailable',
          error instanceof Error ? error.message : String(error),
          { provider: request.provider, model: request.model },
        )
      }
    })
  }

  /**
   * Normalize and append a user-owned Session title.
   * @param request - Session identity and proposed title.
   * @returns the accepted title and durable event sequence.
   */
  async rename(request: SessionRenameRequest): Promise<SessionRenameValue> {
    const agent = await this.resolveAgent(request.sessionId)
    const titles = this.ctx.get('sessionTitle')
    if (titles === undefined) {
      throw new RemoteError('gateway/internal', 'renaming is unavailable: this deployment mounts no session-title service', {})
    }
    try {
      const accepted = titles.rename(agent.session, request.title)
      return { title: accepted.title, seq: accepted.eventSeq }
    } catch (error) {
      if (error instanceof SessionTitleInvalidError) {
        throw new RemoteError('session/title-invalid', error.message, { sessionId: request.sessionId })
      }
      throw new RemoteError(
        'gateway/internal',
        `failed to rename session "${request.sessionId}": ${String(error)}`,
        {},
      )
    }
  }

  /**
   * Create a new ordinary Session from an exact event prefix. An explicit
   * `atSeq` is the inclusive cut; an omitted value selects the latest
   * completed-turn prefix. An open cut receives synthetic fork closers.
   * @param request - source Session and optional exact event boundary.
   * @param signal - cancellation for activation of the fork.
   * @returns the new Session identity.
   */
  async fork(request: SessionForkRequest, signal?: AbortSignal): Promise<SessionForkValue> {
    const refusal = this.agents.isolationRefusal()
    if (refusal !== undefined) throw refusal
    signal?.throwIfAborted()
    let atSeq: ReturnType<typeof SessionSeq> | undefined
    try {
      atSeq = request.atSeq === undefined ? undefined : SessionSeq(request.atSeq)
    } catch {
      throw new RemoteError('gateway/bad-request', 'atSeq must be a non-negative safe integer', {})
    }
    let inheritedPlacement: VerifiedWorkspaceScope | undefined
    try {
      inheritedPlacement = await this.ctx.get('workspaceSessionPlacements')?.verifySessionPlacement(request.sessionId)
    } catch (error: unknown) {
      if (error instanceof SessionPlacementError) throw apiSessionPlacementError(error)
      throw error
    }
    let observed: SessionObservation
    try {
      observed = await this.ctx.sessionQuery.observeSession(request.sessionId)
    } catch (error) {
      if (error instanceof SessionQueryError
        && error.code === 'SESSION_QUERY_SESSION_NOT_FOUND') {
        throw new RemoteError('session/not-found', `session "${request.sessionId}" not found`, {
          sessionId: request.sessionId,
        })
      }
      throw new RemoteError(
        'gateway/internal',
        `fork source unavailable for session "${request.sessionId}": ${String(error)}`,
        {},
      )
    }
    using source = observed
    if (await this.agents.modeForObservation(source) !== 'ordinary') {
      throw new RemoteError('session/isolation-unavailable', 'Forking requires an ordinary Session with a verified execution mode.', {})
    }
    const boundary = atSeq ?? latestCompletedPrefixBoundary(source.events)
    if (boundary === undefined || source.events[boundary]?.seq !== boundary) {
      throw new RemoteError(
        'session/fork-unavailable',
        request.atSeq === undefined
          ? `session "${request.sessionId}" has no completed turn to fork from`
          : `event ${String(request.atSeq)} does not exist in session "${request.sessionId}" (last seq: ${String(source.events.at(-1)?.seq ?? 'none')})`,
        { sessionId: request.sessionId },
      )
    }
    const seed = buildForkSeed(source.events, boundary)
    let workspace: Workspace | undefined
    try {
      workspace = inheritedPlacement === undefined ? await this.forkWorkspace(source.header) : undefined
    } catch (error) {
      throw new RemoteError(
        'gateway/internal',
        `failed to resolve fork workspace for session "${request.sessionId}": ${String(error)}`,
        {},
      )
    }
    const childId = brandString<SessionId>(`session-${randomUUID()}`)
    const composition = await this.agents.composeAgent(this.agents.presetForObservation(source))
    try {
      const placement = inheritedPlacement === undefined
        ? undefined
        : await this.ctx.workspaceRegistry.prepareSessionPlacement(childId, inheritedPlacement, {
          ...signal === undefined ? {} : { signal },
          expected: inheritedPlacement,
          sourceSessionId: request.sessionId,
        })
      const { provider, model } = this.ctx.agentDefaultModel.currentSelection()
      await this.ctx.agents.create({
        sessionId: childId,
        seed,
        inheritedEventCount: SessionLogOffset(boundary + 1),
        meta: {
          ...(source.header.cwd === undefined ? {} : { cwd: source.header.cwd }),
          isSeeded: true,
          ...(composition.agentPreset === undefined
            ? {}
            : { agentPreset: composition.agentPreset }),
        },
        agentOptions: { provider, model },
        ...signal === undefined ? {} : { signal },
        setup: placement === undefined ? composition.setup : this.agents.setupPlacement(composition, placement, signal),
      })
    } catch (error) {
      if (error instanceof SessionPlacementError) throw apiSessionPlacementError(error)
      if (remoteErrorOf(error) !== undefined || signal?.aborted === true) throw error
      throw new RemoteError(
        'gateway/internal',
        `failed to fork session "${request.sessionId}": ${String(error)}`,
        {},
      )
    }
    if (workspace !== undefined) {
      try {
        await workspace.attachSession(childId)
      } catch (error) {
        throw new RemoteError(
          'session/workspace-attach-failed',
          `session "${childId}" was forked but could not attach to workspace "${workspace.id}": ${String(error)}`,
          { sessionId: childId, workspaceId: workspace.id },
        )
      }
    }
    return { sessionId: childId }
  }

  /**
   * Admit one prompt after Agent and attachment validation; the Remote method
   * has already validated the content and built the durable message source.
   * @param request - Session identity, prompt content, and delivery mode.
   * @param source - caller metadata recorded on the accepted ordinary or retry user message.
   * @param signal - cancellation during scoped attachment admission.
   * @returns acknowledgement that the Agent accepted the prompt.
   */
  async prompt(request: SessionPromptRequest, source: MessageSource, signal?: AbortSignal): Promise<SessionPromptValue> {
    const agent = await this.resolveAgent(request.sessionId)
    const strict = this.ctx.agents.isStrictSession(agent.session)
    const hasProjectImage = request.content.some(part => part.type === 'project-image')
    if (strict && request.content.some(part => part.type !== 'text' && part.type !== 'project-image')) {
      throw new RemoteError('session/attachment-invalid', 'Select an image in this Session directory.', { reason: 'STRICT_TEXT_ONLY' })
    }
    if (!strict && hasProjectImage) {
      throw new RemoteError('session/attachment-invalid', 'Project image paths require a verified Session filesystem.',
        { reason: 'STRICT_PROJECT_IMAGE_UNAVAILABLE' })
    }
    if (this.hasPromptRequest(agent.session, request.requestId)) return { accepted: true }
    if (request.content.length === 0) {
      try {
        return await agent.runMaintenance(() => {
          const inbox = agent.inbox
          if (request.mode !== 'queue' || this.continuation.stateOf(agent.session).ending === null
            || inbox.nextTurn.length > 0 || inbox.nextStep.some(message => message.source.kind === 'user')) {
            throw new RemoteError('session/agent-busy', 'generation continuation is unavailable', { reason: 'NO_CONTINUABLE_FAILURE_OR_PENDING_INPUT' })
          }
          agent.followup(createUserMessage({ content: [], source }))
          return Promise.resolve({ accepted: true as const })
        })
      } catch (error: unknown) {
        if (remoteErrorOf(error) !== undefined) throw error
        throw new RemoteError('session/agent-busy', 'generation continuation was not accepted', { reason: String(error) })
      }
    }
    const admission = hasProjectImage ? undefined : resolvePromptFileReceipts(
      request.content, receiptId => this.ctx.fileUploads.resolve(agent, receiptId),
    )
    const hasImage = hasProjectImage || admission?.content.some(part => part.type === 'image') === true
    let scoped: Awaited<ReturnType<SessionCommandController['projectAttachmentAccess']>> | undefined
    const admit = async (): Promise<SessionPromptValue> => {
      try {
        if (this.hasPromptRequest(agent.session, request.requestId)) return { accepted: true }
        if (hasImage) {
          const current = agent.model.current()
          if (current !== undefined) {
            const model = await this.ctx.llm.resolveModelInfo(current.provider, current.model)
            if (model.inputModalities !== undefined && !model.inputModalities.includes('image')) {
              throw new RemoteError(
                'session/attachment-invalid',
                `Model "${current.model}" does not support image input.`,
                { reason: 'MODEL_DOES_NOT_SUPPORT_IMAGES' },
              )
            }
          }
        }
        let input: readonly AttachmentAdmissionPart[]
        if (admission !== undefined) input = admission.content
        else {
          scoped = await this.projectAttachmentAccess(agent, signal)
          input = await readProjectImages(this.ctx, agent, scoped.authority, request.content, scoped.signal)
        }
        const content = await this.ctx.attachments.admitPromptContent(input)
        if (scoped !== undefined) await scoped.authority.verify(scoped.signal)
        if (this.hasPromptRequest(agent.session, request.requestId)) return { accepted: true }
        const message: UserMessage = createUserMessage({ content, source })
        if (this.ctx.agents.get(agent.id) !== agent) {
          throw new RemoteError(
            'session/not-found',
            `session "${agent.id}" was disposed during prompt admission`,
            { sessionId: agent.id },
          )
        }
        using binding = this.ctx.fileUploads.bindPrompt(agent, admission?.receiptIds ?? [], request.requestId)
        if (scoped !== undefined) this.ctx.agents.admitStrictAttachmentInput(agent, scoped.authority, message)
        if (request.mode === 'steer') agent.steer(message)
        else agent.followup(message)
        binding.commit()
      } catch (error) {
        if (this.hasPromptRequest(agent.session, request.requestId)) return { accepted: true }
        if (remoteErrorOf(error) !== undefined) throw error
        if (error instanceof WorkspaceIsolationUnavailableError || scoped?.authority.signal.aborted === true) {
          throw new RemoteError('session/isolation-unavailable', 'The Session placement is no longer verified.', {})
        }
        if (error instanceof AttachmentError) {
          throw new RemoteError('session/attachment-invalid', error.message, { reason: error.code })
        }
        throw new RemoteError('session/agent-busy', 'prompt rejected', { reason: String(error) })
      }
      return { accepted: true }
    }
    return hasImage ? this.agents.serializeImageAdmission(agent, admit) : admit()
  }

  /** Recover first input acceptance, including claimed or removed messages, from unseen log entries. */
  private hasPromptRequest(session: Session, requestId: SessionRequestId): boolean {
    let receipts = this.promptReceipts.get(session)
    if (receipts === undefined) {
      receipts = { offset: SessionLogOffset(0), messages: new Set(), requests: new Set() }
      this.promptReceipts.set(session, receipts)
    }
    if (receipts.offset !== session.seq) {
      // oxlint-disable-next-line typescript/no-deprecated -- Existing prompt retry history read, retained for acceptance recovery.
      for (const event of session.snapshotEvents(receipts.offset)) {
        if (event.type !== 'agent/inbox/spliced' && event.type !== 'user/message') continue
        const messages = event.type === 'agent/inbox/spliced' ? event.data.inserted : [event.data]
        for (const message of messages) {
          if (receipts.messages.has(message.id)) continue
          receipts.messages.add(message.id)
          // A copied input is not a new request in the child, even if later reinserted there.
          if (event.seq < session.inheritedEventCount) continue
          const source = message.source
          if ((source.kind === 'user' || source.kind === 'retry') && 'rpcId' in source) receipts.requests.add(source.rpcId)
        }
      }
      receipts.offset = session.seq
    }
    return receipts.requests.has(requestId)
  }

  private async requireModel(selection: Pick<AgentModelSelection, 'provider' | 'model'>): Promise<void> {
    if (!await modelAvailable(this.ctx, selection)) {
      throw new RemoteError('session/model-unavailable', 'Select an available model before sending a message.',
        { provider: selection.provider, model: selection.model })
    }
  }

  /**
   * Read one durable image. A strict Host requires a current grant and a reference committed in this Session.
   * @param request - image reference and gateway permission scope.
   * @param signal - caller cancellation.
   * @returns the durable attachment reference and base64-encoded bytes.
   */
  async attachment(request: SessionAttachmentRequest, signal?: AbortSignal): Promise<SessionAttachmentValue> {
    const mode = await this.agents.modeForSession(request.sessionId)
    const agent = mode === 'ordinary' ? undefined : await this.resolveAgent(request.sessionId)
    const scoped = agent === undefined ? undefined : await this.projectAttachmentAccess(agent, signal)
    try {
      // oxlint-disable-next-line typescript/no-deprecated -- Exact admitted user image references, independent of timeline compaction.
      if (agent !== undefined && !agent.session.snapshotEvents().some(event => event.type === 'user/message'
        && event.data.source.kind === 'user'
        && event.data.content.some(part => part.type === 'image' && part.attachment.attachmentId === request.attachment.attachmentId))) {
        throw new RemoteError('session/attachment-invalid', 'This image is unavailable in the Session.',
          { reason: 'STRICT_PROJECT_IMAGE_UNAVAILABLE' })
      }
      const stored = await this.ctx.attachments.readImage(request.attachment, scoped?.signal ?? signal)
      if (scoped !== undefined) await scoped.authority.verify(scoped.signal)
      return {
        attachment: stored.ref,
        data: Buffer.from(stored.data).toString('base64'),
      }
    } catch (error) {
      if (remoteErrorOf(error) !== undefined) throw error
      if (scoped?.authority.signal.aborted === true) {
        throw new RemoteError('session/isolation-unavailable', 'The Session placement is no longer verified.', {})
      }
      if (error instanceof AttachmentError) {
        throw new RemoteError('session/attachment-invalid', error.message, { reason: error.code })
      }
      throw new RemoteError('gateway/internal', 'Unable to read image attachment.', {})
    }
  }

  private async projectAttachmentAccess(agent: Agent, signal?: AbortSignal): Promise<{
    authority: SessionWorkspaceAuthority; signal: AbortSignal
  }> {
    try {
      const authority = this.ctx.agents.strictAuthority(agent)
      const active = signal === undefined ? authority.signal : AbortSignal.any([authority.signal, signal])
      await authority.verify(active)
      return { authority, signal: active }
    } catch (error: unknown) {
      signal?.throwIfAborted()
      throw new RemoteError('session/isolation-unavailable', 'The Session placement is no longer verified.', {}, { cause: error })
    }
  }

  /**
   * Mutate one pending Inbox occurrence, restoring an ordinary cold Agent when needed.
   * @param request - Session, queue item, and requested mutation.
   * @returns acknowledgement that the queue mutation was applied.
   */
  async updateQueue(request: SessionUpdateQueueRequest): Promise<SessionUpdateQueueValue> {
    if (request.action.kind === 'edit') {
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- Remote callers can submit untyped JSON.
      if (request.action.content.some(block => block.type !== 'text')) {
        throw new RemoteError(
          'session/attachment-invalid',
          'queue edits accept text content only',
          { reason: 'QUEUE_EDIT_NON_TEXT' },
        )
      }
      if (!hasPromptContent(request.action.content)) {
        throw new RemoteError(
          'gateway/bad-request',
          'queue edit content must include non-whitespace text',
          {},
        )
      }
    }
    let agent = this.ctx.agents.get(request.sessionId)
    if (agent === undefined) {
      const found = await this.agents.resolveAgent(request.sessionId)
      if ('error' in found) {
        if (found.error.code !== 'session/not-found') throw found.error
        throw new RemoteError('session/queue-item-not-found', 'queued item is no longer pending', { itemId: request.itemId })
      }
      agent = found.agent
    }
    if (hasApiSessionSubagentOwner(agent.session)) {
      const identity = this.ctx.sessionProjections
        .snapshot(agent.session, ['subagent'])
        .values.subagent
      if (identity?.mode !== 'continuable'
        || !agent.session.isOwnSeq(identity.seq)) {
        throw apiSessionSubagentOwnershipError(request.sessionId)
      }
    }
    const nextTurn = agent.inbox.nextTurn.find(message => message.id === request.itemId)
    const nextStep = agent.inbox.nextStep.find(message => message.id === request.itemId)
    const located = nextTurn === undefined
      ? nextStep === undefined ? undefined : { target: 'next-step' as const, message: nextStep }
      : { target: 'next-turn' as const, message: nextTurn }
    if (located === undefined) {
      throw new RemoteError('session/queue-item-not-found', 'queued item is no longer pending', { itemId: request.itemId })
    }
    const { target, message } = located
    if (request.action.kind === 'steer' && (target !== 'next-turn' || agent.status !== 'running')) {
      throw new RemoteError('session/steer-unavailable', 'current turn no longer accepts steering', { itemId: request.itemId })
    }
    switch (request.action.kind) {
      case 'edit':
        if (this.ctx.agents.isStrictSession(agent.session) && request.action.content.some(part => part.type !== 'text')) {
          throw new RemoteError('session/attachment-invalid', 'This Session only accepts text.', { reason: 'STRICT_TEXT_ONLY' })
        }
        agent.inbox.replace(request.itemId, freezeMessage<UserMessage>({
          ...message,
          content: [...request.action.content],
        }))
        break
      case 'remove': {
        agent.inbox.remove(request.itemId)
        const source = message.source
        if (source.kind === 'user' && 'rpcId' in source) {
          this.ctx.fileUploads.retirePrompt(agent, source.rpcId)
        }
        break
      }
      case 'steer':
        agent.inbox.remove(request.itemId)
        agent.steer(message)
        break
      case 'reorder': {
        const { anchorId, position } = request.action
        if (target !== 'next-turn' || !agent.inbox.reorderNextTurn(request.itemId, anchorId, position)) {
          throw new RemoteError('session/queue-reorder-unavailable', 'both queued items must still await a turn', {
            itemId: request.itemId, anchorId,
          })
        }
        break
      }
      /* v8 ignore next 2 -- closed-union exhaustiveness guard */
      default:
        assertNever(request.action, 'queue action')
    }
    return { accepted: true }
  }

  /**
   * Cancel one live ordinary Agent while retaining pending inbox work.
   * @param request - Session whose active Agent turn is cancelled.
   * @returns acknowledgement that cancellation was requested.
   */
  cancel(request: SessionCancelRequest): SessionCancelValue {
    const agent = this.ctx.agents.get(request.sessionId)
    if (agent === undefined) {
      throw new RemoteError(
        'session/not-found',
        `session "${request.sessionId}" not found (not attached)`,
        { sessionId: request.sessionId },
      )
    }
    if (hasApiSessionSubagentOwner(agent.session)) {
      throw apiSessionSubagentOwnershipError(request.sessionId)
    }
    agent.cancel({ kind: 'user' }, { keepInbox: true })
    return { accepted: true }
  }

  private async resolveAgent(sessionId: SessionId): Promise<Agent> {
    const found = await this.agents.resolveAgent(sessionId)
    if ('error' in found) throw found.error
    return found.agent
  }

  private rejectCreation(error: unknown): never {
    if (remoteErrorOf(error) !== undefined) throw error
    if (error instanceof WorkspaceIsolationUnavailableError) {
      throw new RemoteError('session/isolation-unavailable', error.message, {})
    }
    if (error instanceof SessionPlacementError || error instanceof WorkspaceScopeError) throw apiSessionPlacementError(error)
    if (error instanceof ApiSessionPresetConflict) {
      throw new RemoteError('agent-preset/conflict', error.message, {
        sessionId: error.sessionId,
        requestedPreset: error.requestedPreset,
      })
    }
    if (error instanceof ApiSessionCwdConflict) {
      throw new RemoteError('session/conflict', error.message, {
        sessionId: error.sessionId,
        requestedCwd: error.requestedCwd,
        ...(error.existingCwd === undefined ? {} : { existingCwd: error.existingCwd }),
      })
    }
    if (error instanceof ApiSessionSubagentOwnership) {
      throw apiSessionSubagentOwnershipError(error.sessionId)
    }
    throw new RemoteError('gateway/internal', `failed to create session: ${String(error)}`, {})
  }

  private async forkWorkspace(source: SessionHeader): Promise<Workspace | undefined> {
    const workspaces = this.ctx.workspaceRegistry.list()
    const direct = workspaces.find(workspace => workspace.sessionIds.includes(source.id))
    if (direct !== undefined || source.origin !== 'subagent') return direct
    const lineage = await this.ctx.sessionQuery.traceSession(source.id)
    for (const ancestor of lineage.ancestors) {
      const workspace = workspaces.find(candidate => candidate.sessionIds.includes(ancestor.header.id))
      if (workspace !== undefined) return workspace
    }
    return undefined
  }
}

/** Replace each file part with the file or image its staged receipt names. */
function resolvePromptFileReceipts(
  content: SessionPromptRequest['content'],
  staged: (receiptId: FileUploadReceiptId) => StagedAttachment | undefined,
): { readonly content: AttachmentAdmissionPart[]; readonly receiptIds: readonly FileUploadReceiptId[] } {
  const receiptIds = new Set<FileUploadReceiptId>()
  const resolved = content.map((part): AttachmentAdmissionPart => {
    if (part.type === 'project-image') throw new Error('Project image paths require the verified reader.')
    if (part.type !== 'file') return part
    const attachment = staged(part.receiptId)
    if (attachment === undefined) {
      throw new RemoteError(
        'session/attachment-invalid',
        'File was not uploaded for this session.',
        { reason: 'FILE_NOT_STAGED' },
      )
    }
    receiptIds.add(part.receiptId)
    return attachment
  })
  return { content: resolved, receiptIds: [...receiptIds] }
}
