/** Cold-safe Session list and search projection. */

import { performance } from 'node:perf_hooks'
import { scheduler } from 'node:timers/promises'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@alakai-harness/alakai-agent-preset-registry'
import type { Session, SessionEvent, SessionHeader, SessionId } from '@alakai-harness/alakai-session'
import type { ProjectionHandle, ProjectionSnapshot } from '@alakai-harness/alakai-session-projection'
import type {} from '@alakai-harness/alakai-session-projection-cache'
import { SessionQueryError, type SessionRecord, type SessionSearchCursor } from '@alakai-harness/alakai-session-query'
import { RemoteError, type RemoteAccessResource } from '@alakai-harness/alakai-typert-protocol'
import type {} from '@alakai-harness/alakai-workspace'
import { z } from 'zod'
import {
  SESSION_SEARCH_RESULT_LIMIT,
  SESSION_SEARCH_SNIPPET_MAX_CODE_POINTS,
} from './types.ts'
import type {
  SessionListMetadata, SessionProjectionHints, SessionSearchItem,
  SessionSearchValue, SessionSummary, WorkspaceSessionSearchItem,
  WorkspaceSessionSearchRequest, WorkspaceSessionSearchValue,
} from './types.ts'

const SEARCH_PROVIDER_CALL_LIMIT = 100
const SESSION_SEARCH_QUERY_MAX_CHARS = 500
const MESSAGE_TYPES = new Set(['user/message', 'assistant/message'])

const sessionListMetadataSchema: z.ZodType<SessionListMetadata> = z.object({
  executionMode: z.enum(['ordinary', 'strict']).optional(),
  blank: z.boolean(),
  lastPromptAt: z.number().nullable(),
})

const imageLimitsSchema = z.object({
  maxImageBytes: z.number().int().positive(),
  maxImagesPerMessage: z.number().int().positive(),
  maxMessageImageBytes: z.number().int().positive(),
  maxImagePixels: z.number().int().positive(),
  maxImageDimension: z.number().int().positive(),
  mediaTypes: z.array(z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])).readonly(),
  projectImagesOnly: z.literal(true).optional(),
})

/**
 * Advance the Session-list metadata projection by one committed event.
 * @param state - metadata before the event.
 * @param event - next committed Session event.
 * @returns the original or advanced metadata value.
 */
export function applySessionListMetadata(
  state: SessionListMetadata,
  event: SessionEvent,
): SessionListMetadata {
  if (event.seq === 0 && event.type === 'session/execution-mode') {
    return { ...state, executionMode: event.data.mode }
  }
  const blank = state.blank && event.type !== 'turn/start'
  const lastPromptAt = event.type === 'user/message' && event.data.source.kind === 'user'
    ? event.time
    : state.lastPromptAt
  return blank === state.blank && lastPromptAt === state.lastPromptAt
    ? state
    : { ...state, blank, lastPromptAt }
}

/**
 * Return the longest prefix containing at most `maximum` Unicode code points.
 * @param value - source text.
 * @param maximum - maximum number of Unicode code points.
 * @returns the source text or its longest allowed prefix.
 */
export function truncateUnicodeCodePoints(value: string, maximum: number): string {
  let count = 0
  let end = 0
  for (const codePoint of value) {
    if (count === maximum) return value.slice(0, end)
    count++
    end += codePoint.length
  }
  return value
}

/** Owns list projection registration, bounded cold summaries, and authorized search. */
export class ApiSessionList {
  private listMetadata!: ProjectionHandle<SessionListMetadata>

  /**
   * @param ctx - Host context carrying Session, query, persistence, and projection services.
   * @param workSliceMs - Resolved positive integral list-work budget in milliseconds.
   */
  constructor(private readonly ctx: Context, private readonly workSliceMs: number) {}

  /**
   * Acquire projection readers before exposing dependent operations.
   * @returns when all required registrations are ready.
   */
  async initialize(): Promise<void> {
    this.listMetadata = await this.ctx.sessionProjections.register<'sessionListMetadata', SessionListMetadata>({
      key: 'sessionListMetadata',
      stateSchema: sessionListMetadataSchema,
      init: () => ({ blank: true, lastPromptAt: null }),
      apply: applySessionListMetadata,
      wire: { viewSchema: sessionListMetadataSchema, view: state => state },
      stateVersion: 1,
    })
    await this.ctx.sessionProjections.register<'imageLimits', null>({
      key: 'imageLimits',
      stateSchema: z.null(),
      init: () => null,
      apply: state => state,
      wire: {
        viewSchema: imageLimitsSchema,
        view: () => ({
          ...this.ctx.attachments.imageLimits,
          ...this.ctx.agents.strictWorkspaceIsolation ? { projectImagesOnly: true as const } : {},
        }),
        summary: false,
      },
      stateVersion: 1,
    })
  }

  /**
   * Build one current attached-Session summary.
   * Blankness and recency come from the `sessionListMetadata` handle; projection
   * hints carry every summary key computed through `snapshot`. The first call
   * for a Session computes these projections over its whole in-memory log, and
   * later calls advance them incrementally. The handle read and the hint with
   * the same key come from one cell; the handle read does not depend on any
   * other unit's view.
   * @param session - attached Session to summarize.
   * @returns current list metadata and available projections.
   */
  summaryFor(session: Session): SessionSummary {
    const metadata = this.listMetadata.stateOf(session)
    const projections = this.projectionsFor(session.header, session)
    return {
      sessionId: session.id,
      updatedAt: updatedAt(session.header, metadata),
      agentAvailable: this.ctx.agents.get(session.id)?.session === session,
      formatStatus: 'current',
      running: this.ctx.agents.get(session.id)?.status === 'running',
      blank: metadata.blank,
      ...this.ctx.agents.isStrictSession(session) ? { executionMode: 'strict' as const }
        : metadata.executionMode === undefined ? {} : { executionMode: metadata.executionMode },
      ...listFields(session.header),
      ...(projections === undefined ? {} : { projections }),
    }
  }

  /**
   * Read every visible attached and persisted Session without activating an Agent.
   * @param signal - optional cancellation for persistence reads and summary generation.
   * @returns visible Session summaries ordered by activity.
   */
  async list(signal?: AbortSignal): Promise<SessionSummary[]> {
    signal?.throwIfAborted()
    const records = await this.ctx.sessionQuery.listSessions(signal)
    signal?.throwIfAborted()
    const items: SessionSummary[] = []
    const cold: SessionRecord[] = []
    let yieldDeadline = performance.now() + this.workSliceMs
    for (const record of records) {
      signal?.throwIfAborted()
      const live = this.ctx.sessions.get(record.header.id)
      if (live !== undefined) {
        items.push(this.summaryFor(live))
      } else if (record.header.cwd !== undefined) {
        cold.push(record)
      }
      if (performance.now() >= yieldDeadline) {
        await scheduler.yield()
        signal?.throwIfAborted()
        yieldDeadline = performance.now() + this.workSliceMs
      }
    }
    for (const record of cold) {
      signal?.throwIfAborted()
      const summary = this.summarizeCold(record)
      const executionMode = this.ctx.agents.strictWorkspaceIsolation || this.ctx.get('strictWorkspaceHistory') !== undefined
        ? await this.ctx.agents.sessionExecutionMode(record.header.id, summary.projections?.values.sessionListMetadata?.executionMode)
        : summary.projections?.values.sessionListMetadata?.executionMode
      items.push(executionMode === undefined ? summary : { ...summary, executionMode })
      if (performance.now() >= yieldDeadline) {
        await scheduler.yield()
        signal?.throwIfAborted()
        yieldDeadline = performance.now() + this.workSliceMs
      }
    }
    signal?.throwIfAborted()
    items.sort((left, right) => right.updatedAt - left.updatedAt)
    return items
  }

  private summarizeCold({ header, formatStatus }: SessionRecord): SessionSummary {
    const projections = this.projectionsFor(header, undefined)
    const metadata = projections?.values.sessionListMetadata
    return {
      sessionId: header.id,
      updatedAt: updatedAt(header, metadata),
      agentAvailable: false,
      ...(formatStatus === undefined ? {} : { formatStatus }),
      running: false,
      // A large, metadata-less, or inaccessible cache miss remains unknown and visible.
      blank: metadata?.blank ?? false,
      ...listFields(header),
      ...(projections === undefined ? {} : { projections }),
    }
  }

  /**
   * Search current visible message content without activating any matching Session.
   * @param query - literal message-content query.
   * @param signal - cancellation for list and search reads.
   * @returns authorized bounded Session search results.
   */
  async search(query: string, signal: AbortSignal): Promise<SessionSearchValue> {
    const normalizedQuery = normalizeSearchQuery(query)
    signal.throwIfAborted()
    const provider = this.ctx.get('sessionQuery')
    if (provider === undefined) {
      throw new RemoteError(
        'gateway/internal',
        'session search is unavailable: this deployment does not mount @alakai-harness/alakai-session-query',
        {},
      )
    }
    try {
      const visible = await provider.listSessions(signal)
      signal.throwIfAborted()
      const visibleIds = new Set(visible
        .filter(record => record.header.cwd !== undefined)
        .map(record => record.header.id))
      if (visibleIds.size === 0) return { items: [], hasMore: false }
      const authorized: SessionSearchItem[] = []
      const acceptedIds = new Set<SessionId>()
      const seenCursors = new Set<SessionSearchCursor>()
      let cursor: SessionSearchCursor | undefined
      let providerCalls = 0
      let pageLimit = SESSION_SEARCH_RESULT_LIMIT
      while (authorized.length <= SESSION_SEARCH_RESULT_LIMIT) {
        signal.throwIfAborted()
        if (providerCalls >= SEARCH_PROVIDER_CALL_LIMIT) {
          throw new Error(`session search provider exceeded the ${SEARCH_PROVIDER_CALL_LIMIT}-call work budget`)
        }
        providerCalls++
        const requestedCursor = cursor
        const requestedLimit = pageLimit
        let page
        try {
          page = await provider.searchSessions({
            query: normalizedQuery,
            eventFilters: [
              { kind: 'type', values: ['user/message', 'assistant/message'] },
              { kind: 'surface', values: ['current'] },
            ],
            limit: requestedLimit,
            ...(requestedCursor === undefined ? {} : { cursor: requestedCursor }),
          }, { signal })
          signal.throwIfAborted()
        } catch (error: unknown) {
          signal.throwIfAborted()
          if (requestedCursor === undefined
            && error instanceof SessionQueryError
            && error.code === 'SESSION_QUERY_INVALID_LIMIT'
            && requestedLimit > 1) {
            pageLimit = Math.max(1, Math.floor(requestedLimit / 2))
            continue
          }
          if (requestedCursor !== undefined
            && error instanceof SessionQueryError
            && error.code === 'SESSION_QUERY_STALE_CURSOR') {
            authorized.length = 0
            acceptedIds.clear()
            seenCursors.clear()
            cursor = undefined
            continue
          }
          throw error
        }
        if (page.items.length > requestedLimit) {
          throw new Error(`session search provider returned ${String(page.items.length)} items; maximum is ${String(requestedLimit)}`)
        }
        for (const hit of page.items) {
          if (authorized.length > SESSION_SEARCH_RESULT_LIMIT) continue
          if (!visibleIds.has(hit.header.id)
            || hit.bestMatch.sessionId !== hit.header.id
            || hit.bestMatch.surface !== 'current'
            || !MESSAGE_TYPES.has(hit.bestMatch.type)
            || acceptedIds.has(hit.header.id)) continue
          acceptedIds.add(hit.header.id)
          authorized.push({
            sessionId: hit.header.id,
            snippet: truncateUnicodeCodePoints(hit.bestMatch.snippet, SESSION_SEARCH_SNIPPET_MAX_CODE_POINTS),
          })
        }
        if (page.nextCursor !== undefined) {
          if (seenCursors.has(page.nextCursor)) {
            throw new Error('session search provider repeated a continuation cursor')
          }
          seenCursors.add(page.nextCursor)
        }
        if (authorized.length > SESSION_SEARCH_RESULT_LIMIT || page.nextCursor === undefined) break
        cursor = page.nextCursor
      }
      return {
        items: authorized.slice(0, SESSION_SEARCH_RESULT_LIMIT),
        hasMore: authorized.length > SESSION_SEARCH_RESULT_LIMIT,
      }
    } catch (error: unknown) {
      signal.throwIfAborted()
      if (error instanceof SessionQueryError && error.code === 'SESSION_QUERY_ABORTED') {
        throw new RemoteError('gateway/cancelled', 'session search was aborted', {})
      }
      throw new RemoteError('gateway/internal', `session search failed: ${String(error)}`, {})
    }
  }

  /**
   * Search one Workspace's authorized titles, IDs, and current message content without activating Sessions.
   * @param request - Workspace, literal query, archive filter, and integral result limit from 1 through 20.
   * @param signal - cancellation for visibility reads, projections, and content-provider work.
   * @param allows - current Remote invocation's resource checks, retained for every asynchronous recheck.
   * @returns ranked, deduplicated matches; content failure retains metadata matches without claiming completeness.
   * @throws RemoteError for invalid input, unavailable visibility, denied Workspace access, or a changed search generation.
   */
  async searchWorkspace(
    request: WorkspaceSessionSearchRequest,
    signal: AbortSignal,
    allows: (resource: RemoteAccessResource) => boolean,
  ): Promise<WorkspaceSessionSearchValue> {
    signal.throwIfAborted()
    const query = normalizeSearchQuery(request.query)
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > SESSION_SEARCH_RESULT_LIMIT) {
      throw new RemoteError('gateway/bad-request', 'workspace session search limit must be an integer from 1 through 20', {})
    }
    const members = this.workspaceSearchMembers(request, allows)
    const provider = this.ctx.get('sessionQuery')
    if (provider === undefined) {
      throw new RemoteError('gateway/internal', 'workspace session listing is unavailable; retry search after reconnecting', {})
    }
    const readRecords = async (): Promise<SessionRecord[]> => {
      try {
        const records = await provider.listSessions(signal)
        signal.throwIfAborted()
        return records
      } catch (error: unknown) {
        signal.throwIfAborted()
        if (error instanceof SessionQueryError && error.code === 'SESSION_QUERY_ABORTED') {
          throw new RemoteError('gateway/cancelled', 'workspace session search was aborted', {})
        }
        this.ctx.logger.warn(`api-session.searchWorkspace: Session listing failed: ${String(error)}`)
        throw new RemoteError('gateway/internal', 'workspace session listing is unavailable; retry search after reconnecting', {})
      }
    }
    const assertMembers = (): void => {
      signal.throwIfAborted()
      if (this.ctx.get('sessionQuery') === undefined) {
        throw new RemoteError('gateway/cancelled', 'workspace session search provider was withdrawn', {})
      }
      const current = this.workspaceSearchMembers(request, allows)
      if (current.size !== members.size || [...current].some(id => !members.has(id))) {
        throw new RemoteError('gateway/cancelled', 'workspace session search membership or access changed', {})
      }
    }
    const initial = await this.workspaceSearchMetadata(await readRecords(), members, signal)
    assertMembers()
    const foldedQuery = query.toLowerCase()
    const metadata = new Map([...initial].filter(([, item]) => workspaceMetadataRank(item, foldedQuery) < 3))
    const content = new Map<SessionId, string>()
    // Recency-ordered batches let an authorized lookahead settle hasMore without
    // allowing unseen content to outrank the selected content. Each ID filter
    // also stays below SQLite's portable parameter limit.
    const visibleMetadata = new Set([...metadata.values()].sort((left, right) =>
      workspaceMetadataRank(left, foldedQuery) - workspaceMetadataRank(right, foldedQuery)
      || compareWorkspaceSearchRecency(left, right)).slice(0, request.limit).map(item => item.sessionId))
    const candidates = [...visibleMetadata, ...[...initial.values()].sort(compareWorkspaceSearchRecency)
      .filter(item => !visibleMetadata.has(item.sessionId)).map(item => item.sessionId)]
    let calls = 0
    let complete = true
    let pageLimit = SESSION_SEARCH_RESULT_LIMIT
    try {
      for (let offset = 0; offset < candidates.length; offset += SESSION_SEARCH_RESULT_LIMIT) {
        const batch = candidates.slice(offset, offset + SESSION_SEARCH_RESULT_LIMIT)
        const batchIds = new Set(batch)
        const seenCursors = new Set<SessionSearchCursor>()
        const batchContent = new Map<SessionId, string>()
        let cursor: SessionSearchCursor | undefined
        while (true) {
          assertMembers()
          if (calls >= SEARCH_PROVIDER_CALL_LIMIT) throw new Error('workspace session search exceeded its provider-call budget')
          calls++
          const requestedCursor = cursor
          let page
          try {
            page = await provider.searchSessions({
              query,
              sessionFilters: [{ kind: 'id', values: batch }],
              eventFilters: [
                { kind: 'type', values: ['user/message', 'assistant/message'] },
                { kind: 'surface', values: ['current'] },
              ],
              limit: pageLimit,
              ...(requestedCursor === undefined ? {} : { cursor: requestedCursor }),
            }, { signal })
            signal.throwIfAborted()
          } catch (error: unknown) {
            signal.throwIfAborted()
            if (requestedCursor === undefined && error instanceof SessionQueryError
              && error.code === 'SESSION_QUERY_INVALID_LIMIT' && pageLimit > 1) {
              pageLimit = Math.max(1, Math.floor(pageLimit / 2))
              continue
            }
            if (requestedCursor !== undefined && error instanceof SessionQueryError
              && error.code === 'SESSION_QUERY_STALE_CURSOR') {
              batchContent.clear()
              seenCursors.clear()
              cursor = undefined
              continue
            }
            throw error
          }
          if (page.items.length > pageLimit) throw new Error('workspace session search provider returned an oversized page')
          for (const hit of page.items) {
            if (!batchIds.has(hit.header.id) || hit.bestMatch.sessionId !== hit.header.id
              || hit.bestMatch.surface !== 'current' || !MESSAGE_TYPES.has(hit.bestMatch.type)
              || batchContent.has(hit.header.id)) continue
            batchContent.set(hit.header.id,
              truncateUnicodeCodePoints(hit.bestMatch.snippet, SESSION_SEARCH_SNIPPET_MAX_CODE_POINTS))
          }
          if (page.nextCursor === undefined) break
          if (seenCursors.has(page.nextCursor)) throw new Error('workspace session search provider repeated a continuation cursor')
          seenCursors.add(page.nextCursor)
          cursor = page.nextCursor
        }
        for (const [id, snippet] of batchContent) content.set(id, snippet)
        if (new Set([...metadata.keys(), ...content.keys()]).size > request.limit) break
      }
    } catch (error: unknown) {
      signal.throwIfAborted()
      if (error instanceof RemoteError) throw error
      if (error instanceof SessionQueryError && error.code === 'SESSION_QUERY_ABORTED') {
        throw new RemoteError('gateway/cancelled', 'workspace session search was aborted', {})
      }
      this.ctx.logger.warn(`api-session.searchWorkspace: message content is unavailable; retaining metadata matches: ${String(error)}`)
      complete = false
    }
    assertMembers()
    const current = await this.workspaceSearchMetadata(await readRecords(), members, signal)
    assertMembers()
    if (current.size !== initial.size || [...current].some(([id, item]) => {
      const previous = initial.get(id)
      return previous === undefined || previous.title !== item.title || previous.updatedAt !== item.updatedAt
    })) {
      throw new RemoteError('gateway/cancelled', 'workspace session search metadata changed', {})
    }
    const matches = [...current.values()]
      .filter(item => metadata.has(item.sessionId) || (complete && content.has(item.sessionId)))
      .map(item => {
        const snippet = complete ? content.get(item.sessionId) : undefined
        return snippet === undefined ? item : { ...item, snippet }
      })
      .sort((left, right) => workspaceMetadataRank(left, foldedQuery) - workspaceMetadataRank(right, foldedQuery)
        || compareWorkspaceSearchRecency(left, right))
    signal.throwIfAborted()
    const items = matches.slice(0, request.limit)
    return complete
      ? { status: 'complete', items, hasMore: matches.length > request.limit }
      : { status: 'partial', items, error: 'content-unavailable' }
  }

  private workspaceSearchMembers(
    request: WorkspaceSessionSearchRequest,
    allows: (resource: RemoteAccessResource) => boolean,
  ): Set<SessionId> {
    if (!allows({ kind: 'workspace', id: request.workspaceId })) {
      throw new RemoteError('remote-access/denied', 'Access to the Session workspace is unavailable.', {
        action: 'session/searchWorkspace', reason: 'no-allow',
      })
    }
    const workspace = this.ctx.workspaceRegistry.get(request.workspaceId)
    if (workspace === undefined) {
      throw new RemoteError('gateway/bad-request', 'workspace session search requires a registered Workspace', {})
    }
    const archived = new Set(this.ctx.workspaceRegistry.archivedSessionIds)
    return new Set(workspace.sessionIds.filter(id => (request.archivedOnly === true
      ? archived.has(id)
      : request.includeArchived === true || !archived.has(id))
      && allows({ kind: 'session', id })))
  }

  private async workspaceSearchMetadata(
    records: readonly SessionRecord[],
    members: ReadonlySet<SessionId>,
    signal: AbortSignal,
  ): Promise<Map<SessionId, WorkspaceSessionSearchItem>> {
    const items = new Map<SessionId, WorkspaceSessionSearchItem>()
    const archived = new Set(this.ctx.workspaceRegistry.archivedSessionIds)
    const pinned = new Set(this.ctx.workspaceRegistry.pinnedSessionIds)
    let yieldDeadline = performance.now() + this.workSliceMs
    for (const record of records) {
      signal.throwIfAborted()
      if (record.header.cwd !== undefined && members.has(record.header.id)) {
        const live = this.ctx.sessions.get(record.header.id)
        const summary = live === undefined ? this.summarizeCold(record) : this.summaryFor(live)
        items.set(summary.sessionId, {
          sessionId: summary.sessionId,
          title: summary.projections?.values.title ?? '',
          updatedAt: summary.updatedAt,
          pinned: pinned.has(summary.sessionId),
          archived: archived.has(summary.sessionId),
        })
      }
      if (performance.now() >= yieldDeadline) {
        await scheduler.yield()
        signal.throwIfAborted()
        yieldDeadline = performance.now() + this.workSliceMs
      }
    }
    return items
  }

  private projectionsFor(
    header: SessionHeader,
    session: Session | undefined,
  ): SessionProjectionHints | undefined {
    try {
      // The registry derives the summary key set from its registrations and
      // hands back one stable set until the key table changes; both faces below
      // serve only those keys, so a list row cannot carry a unit that declares
      // itself summary-excluded.
      const keys = this.ctx.sessionProjections.summaryKeys()
      if (session !== undefined) {
        // The live registry computes the block for this Session: its watermark
        // shares the sequence space of the Session's baselines and frames.
        return hintsOf('sequenced', this.ctx.sessionProjections.snapshot(session, keys))
      }
      // A cold row reads the persisted cache by header alone; the cache serves
      // seeded and unseeded lifecycles alike because a listing never seeds a
      // fold. The watermark is the stored record's own.
      const cache = this.ctx.get('sessionProjectionCache')
      return hintsOf('cached', cache?.cachedSnapshot(header, keys) ?? cache?.cachedPredecessorTitle(header))
    } catch (error) {
      this.ctx.logger.warn(
        `api-session.list: projection column for "${header.id}" failed; serving the row without it: ${String(error)}`,
      )
      return undefined
    }
  }
}

/**
 * Wrap one summary projection block as Session-list hints of the named sequence space.
 * The block is the summary key set's values, not every value the source holds.
 * @param kind - which sequence space the block's watermark belongs to.
 * @param block - the block, or `undefined` when no source served one.
 * @returns the hints, or `undefined` when the block is absent or carries no value.
 */
function hintsOf(
  kind: SessionProjectionHints['kind'],
  block: ProjectionSnapshot | undefined,
): SessionProjectionHints | undefined {
  if (block === undefined || Object.keys(block.values).length === 0) return undefined
  // Listing hints contain every summary wire value the source holds; cached
  // hints remain partial because missing cache rows are never folded here.
  return { kind, asOfSeq: block.asOfSeq, values: block.values }
}

function normalizeSearchQuery(query: string): string {
  const normalized = query.trim()
  if (normalized.length === 0) {
    throw new RemoteError('gateway/bad-request', 'session search query must not be empty', {})
  }
  if (normalized.length > SESSION_SEARCH_QUERY_MAX_CHARS) {
    throw new RemoteError(
      'gateway/bad-request',
      `session search query must contain at most ${SESSION_SEARCH_QUERY_MAX_CHARS} UTF-16 code units`,
      {},
    )
  }
  if (normalized.includes('\0')) {
    throw new RemoteError('gateway/bad-request', 'session search query must not contain NUL', {})
  }
  return normalized
}

function workspaceMetadataRank(item: WorkspaceSessionSearchItem, query: string): number {
  let rank = 3
  for (const value of [item.title, item.sessionId]) {
    const folded = value.toLowerCase()
    if (folded === query) return 0
    if (folded.startsWith(query)) rank = Math.min(rank, 1)
    else if (folded.includes(query)) rank = Math.min(rank, 2)
  }
  return rank
}

function compareWorkspaceSearchRecency(left: WorkspaceSessionSearchItem, right: WorkspaceSessionSearchItem): number {
  return right.updatedAt - left.updatedAt
    || (left.sessionId < right.sessionId ? -1 : left.sessionId > right.sessionId ? 1 : 0)
}

function updatedAt(header: SessionHeader, metadata: SessionListMetadata | undefined): number {
  return Math.max(header.createdAt, metadata?.lastPromptAt ?? 0)
}

function listFields(header: SessionHeader): {
  readonly parentSessionId?: SessionId
  readonly origin?: 'subagent'
  readonly cwd?: string
} {
  return {
    ...(header.parentSession === undefined ? {} : { parentSessionId: header.parentSession }),
    ...(header.origin === undefined ? {} : { origin: header.origin }),
    ...(header.cwd === undefined ? {} : { cwd: header.cwd }),
  }
}
