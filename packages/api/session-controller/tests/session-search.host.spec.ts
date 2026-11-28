/**
 * Session Controller search projection: list-equivalent visibility, fixed message
 * filters and result bound, cancellation mapping, and unavailable/failure
 * behavior.
 */

import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@alakai-harness/alakai-agent'
import { createUserMessage } from '@alakai-harness/alakai-llm'
import SessionStore, { SESSION_FORMAT_VERSION, SessionSeq } from '@alakai-harness/alakai-session'
import type { SessionHeader, SessionId } from '@alakai-harness/alakai-session'
import SessionProjectionRegistry from '@alakai-harness/alakai-session-projection'
import RemoteAccessService from '@alakai-harness/alakai-api-remote-access'
import { titleProjectionDefinition } from '@alakai-harness/alakai-session-title'
import type { WorkspaceId } from '@alakai-harness/alakai-workspace/types'
import type { RemoteAccessResource } from '@alakai-harness/alakai-typert-protocol'
import {
  SessionQueryEngine,
  SessionQueryError,
  type SessionSearchHit,
  type SessionSearchRequest,
} from '@alakai-harness/alakai-session-query'
import { createSessionTestRemote, testSessionPersistence, TEST_IMAGE_LIMITS } from './test-remote.ts'
import { ApiSessionList } from '../src/list.ts'
import type { WorkspaceSessionSearchRequest } from '../src/types.ts'

const sid = (value: string): SessionId => value as SessionId
const defaults = { defaultModelSelection: () => ({ provider: 'p', model: 'm' }), cwd: '/tmp' }

function request(query: string): { query: string } {
  return { query }
}

function header(id: string, cwd: string | null = '/project'): SessionHeader {
  return {
    version: SESSION_FORMAT_VERSION,
    id: sid(id),
    createdAt: 100,
    isSeeded: false,
    ...(cwd === null ? {} : { cwd }),
  }
}

function hit(id: string, index = 0): SessionSearchHit {
  const session = header(id)
  return {
    header: session,
    live: true,
    persisted: false,
    bestMatch: {
      sessionId: session.id,
      seq: SessionSeq(index),
      type: 'user/message',
      time: 200 + index,
      surface: 'current',
      snippet: `match ${index}`,
    },
  }
}

async function baseContext(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  return ctx
}

/** Real query core with a programmable full-text provider for Host search tests. */
class SearchSessionQuery extends SessionQueryEngine {
  constructor(
    ctx: Context,
    private readonly search: (
      ...args: Parameters<SessionQueryEngine['searchSessions']>
    ) => Promise<unknown>,
  ) {
    super(ctx)
  }

  override searchSessions(
    ...args: Parameters<SessionQueryEngine['searchSessions']>
  ): ReturnType<SessionQueryEngine['searchSessions']> {
    return this.search(...args) as ReturnType<SessionQueryEngine['searchSessions']>
  }

  override searchEvents(): Promise<never> {
    return Promise.reject(new Error('event search is not configured in this test'))
  }
}

function installSearchQuery(
  ctx: Context,
  searchSessions: (
    ...args: Parameters<SessionQueryEngine['searchSessions']>
  ) => Promise<unknown>,
): void {
  new SearchSessionQuery(ctx, searchSessions)
}

const workspaceId = 'workspace-search-fixture' as WorkspaceId

async function workspaceSearchFixture() {
  const ctx = await baseContext()
  onTestFinished(() => ctx.fiber.dispose())
  ctx.provide('attachments', { imageLimits: TEST_IMAGE_LIMITS } as never)
  await ctx.sessionProjections.register(titleProjectionDefinition)
  new RemoteAccessService(ctx)
  const state = {
    members: [] as SessionId[],
    archived: [] as SessionId[],
    pinned: [] as SessionId[],
    denied: new Set<SessionId>(),
    exists: true,
    workspaceAllowed: true,
  }
  // Synthetic ownership and grants isolate Host search orchestration from filesystem placement.
  ctx.provide('workspaceRegistry', {
    get: (id: WorkspaceId) => id === workspaceId && state.exists ? { sessionIds: state.members } : undefined,
    get archivedSessionIds() { return state.archived },
    get pinnedSessionIds() { return state.pinned },
  } as never)
  const allows = vi.fn((resource: RemoteAccessResource) => resource.kind === 'workspace'
    ? state.workspaceAllowed
    : resource.kind === 'session' && !state.denied.has(resource.id))
  const list = new ApiSessionList(ctx, 8)
  await list.initialize()
  const add = (id: string, title = '', time = 100, member = true): SessionSearchHit => {
    const meta = { ...header(id), createdAt: time }
    const session = ctx.sessions.create(meta.id, { meta })
    if (title !== '') session.append('session/title', { title, messageSeqs: [], source: { kind: 'user' } })
    if (member) state.members.push(session.id)
    return { ...hit(id), header: meta }
  }
  const search = (options: Partial<WorkspaceSessionSearchRequest> = {}, signal = new AbortController().signal) =>
    list.searchWorkspace({ workspaceId, query: 'needle', limit: 20, ...options }, signal,
      allows)
  return { ctx, state, add, search }
}

function scopedHitIds(providerRequest: SessionSearchRequest): readonly SessionId[] {
  const scope = providerRequest.sessionFilters?.find(filter => filter.kind === 'id')
  if (scope?.kind !== 'id') throw new Error('workspace content search must carry authoritative Session IDs')
  return scope.values
}

describe('session.searchWorkspace', () => {
  it('applies membership and caller grants before provider ranking and limit', async () => {
    const fixture = await workspaceSearchFixture()
    const foreign = Array.from({ length: 25 }, (_, index) => fixture.add(`foreign-${index}`, '', 1000 + index, false))
    const denied = Array.from({ length: 25 }, (_, index) => fixture.add(`denied-${index}`, '', 900 + index))
    for (const item of denied) fixture.state.denied.add(item.header.id)
    const selected = fixture.add('selected', 'Current Workspace', 200)
    const all = [...foreign, ...denied, selected]
    expect(fixture.ctx.remoteAccess.allows({ kind: 'session', id: denied[0]!.header.id })).toBe(true)
    const provider = vi.fn((providerRequest: SessionSearchRequest) => {
      const allowed = new Set(scopedHitIds(providerRequest))
      return Promise.resolve({ items: all.filter(item => allowed.has(item.header.id)).slice(0, providerRequest.limit) })
    })
    installSearchQuery(fixture.ctx, provider)

    await expect(fixture.search()).resolves.toEqual({
      status: 'complete',
      items: [{ sessionId: 'selected', title: 'Current Workspace', updatedAt: 200, pinned: false, archived: false, snippet: 'match 0' }],
      hasMore: false,
    })
    expect(provider).toHaveBeenCalledOnce()
    expect(provider.mock.calls[0]?.[0]).toMatchObject({
      query: 'needle',
      sessionFilters: [{ kind: 'id', values: ['selected'] }],
      eventFilters: [{ kind: 'type', values: ['user/message', 'assistant/message'] }, { kind: 'surface', values: ['current'] }],
      limit: 20,
    })
  })

  it('ranks title and ID matches before content, deduplicates, and bounds snippets by Unicode code points', async () => {
    const fixture = await workspaceSearchFixture()
    fixture.add('substring', 'A needle discussion', 800)
    fixture.add('prefix', 'Needle plans', 700)
    const exact = fixture.add('exact', 'NEEDLE', 100)
    fixture.add('needle-id', 'An ID match', 600)
    const tieZ = fixture.add('z-content', 'Recent', 900)
    const tieA = fixture.add('a-content', 'Recent too', 900)
    fixture.state.pinned.push(exact.header.id)
    const bounded = `${'я'.repeat(239)}😀`
    installSearchQuery(fixture.ctx, () => Promise.resolve({ items: [
      tieZ, tieA, { ...exact, bestMatch: { ...exact.bestMatch, snippet: `${bounded}discard` } }, exact,
      { ...hit('not-a-member'), bestMatch: { ...hit('not-a-member').bestMatch, snippet: 'private' } },
    ] }))

    const value = await fixture.search()
    expect(value.status).toBe('complete')
    expect(value.items.map(item => item.sessionId)).toEqual(['exact', 'prefix', 'needle-id', 'substring', 'a-content', 'z-content'])
    expect(value.items[0]).toMatchObject({ pinned: true, snippet: bounded })
    expect(value).toHaveProperty('hasMore', false)
  })

  it('consumes a full provider batch before choosing recent content and scoped lookahead', async () => {
    const fixture = await workspaceSearchFixture()
    const oldest = fixture.add('oldest', '', 100)
    const newest = fixture.add('newest', '', 300)
    const middle = fixture.add('middle', '', 200)
    const provider = vi.fn()
      .mockResolvedValueOnce({ items: [oldest], nextCursor: 'next' })
      .mockResolvedValueOnce({ items: [middle, newest] })
    installSearchQuery(fixture.ctx, provider)

    const value = await fixture.search({ limit: 1 })
    expect(value).toMatchObject({ status: 'complete', items: [{ sessionId: 'newest' }], hasMore: true })
    expect(value.items).toHaveLength(1)
    expect(provider).toHaveBeenCalledTimes(2)
    expect(provider.mock.calls[1]?.[0]).toHaveProperty('cursor', 'next')
  })

  it('batches by recent authorized IDs and stops after a settled lookahead', async () => {
    const fixture = await workspaceSearchFixture()
    const all = Array.from({ length: 45 }, (_, index) => fixture.add(`member-${index}`, '', index + 100))
    const provider = vi.fn((providerRequest: SessionSearchRequest) => {
      const ids = new Set(scopedHitIds(providerRequest))
      expect(ids.size).toBeLessThanOrEqual(20)
      return Promise.resolve({ items: all.filter(item => ids.has(item.header.id)) })
    })
    installSearchQuery(fixture.ctx, provider)

    const value = await fixture.search()
    expect(value.items).toHaveLength(20)
    expect(value.items.map(item => item.sessionId)).toEqual(all.slice(25).reverse().map(item => item.header.id))
    expect(value).toHaveProperty('hasMore', true)
    expect(provider).toHaveBeenCalledTimes(2)
    expect(scopedHitIds(provider.mock.calls[0]![0])).toEqual(all.slice(25).reverse().map(item => item.header.id))
  })

  it.each([
    [{}, ['active']],
    [{ includeArchived: true }, ['active', 'archived']],
    [{ archivedOnly: true }, ['archived']],
  ] as const)('applies archive eligibility before content search for %j', async (options, expected) => {
    const fixture = await workspaceSearchFixture()
    fixture.add('active', 'needle', 200)
    const archived = fixture.add('archived', 'needle', 100)
    fixture.state.archived.push(archived.header.id)
    const provider = vi.fn((_request: SessionSearchRequest) => Promise.resolve({ items: [] }))
    installSearchQuery(fixture.ctx, provider)

    const value = await fixture.search(options)
    expect(value.items.map(item => item.sessionId)).toEqual(expected)
    expect(scopedHitIds(provider.mock.calls[0]![0])).toEqual(expected)
    expect(value.items.find(item => item.sessionId === archived.header.id)?.archived).toBe(expected.some(id => id === 'archived') ? true : undefined)
  })

  it('validates query and Host result bounds before reading the corpus', async () => {
    const fixture = await workspaceSearchFixture()
    fixture.add('member')
    const provider = vi.fn()
    installSearchQuery(fixture.ctx, provider)
    const listing = vi.spyOn(fixture.ctx.sessionQuery, 'listSessions')

    for (const limit of [0, -1, 21, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(fixture.search({ limit })).rejects.toMatchObject({ code: 'gateway/bad-request' })
    }
    for (const query of ['', '   ', 'contains\0nul', 'x'.repeat(501)]) {
      await expect(fixture.search({ query })).rejects.toMatchObject({ code: 'gateway/bad-request' })
    }
    expect(listing).not.toHaveBeenCalled()
    expect(provider).not.toHaveBeenCalled()
  })

  it('rejects unknown or denied Workspaces without a global content request', async () => {
    const fixture = await workspaceSearchFixture()
    fixture.add('member')
    const provider = vi.fn()
    installSearchQuery(fixture.ctx, provider)
    const listing = vi.spyOn(fixture.ctx.sessionQuery, 'listSessions')

    await expect(fixture.search({ workspaceId: 'unknown' as WorkspaceId })).rejects.toMatchObject({ code: 'gateway/bad-request' })
    fixture.state.workspaceAllowed = false
    await expect(fixture.search()).rejects.toMatchObject({ code: 'remote-access/denied' })
    expect(listing).not.toHaveBeenCalled()
    expect(provider).not.toHaveBeenCalled()
  })

  it('returns complete empty results for an empty confirmed Workspace without searching content', async () => {
    const fixture = await workspaceSearchFixture()
    fixture.add('foreign', 'needle', 100, false)
    const provider = vi.fn()
    installSearchQuery(fixture.ctx, provider)

    await expect(fixture.search()).resolves.toEqual({ status: 'complete', items: [], hasMore: false })
    expect(provider).not.toHaveBeenCalled()
  })

  it('reports no matches only after successful scoped content completion', async () => {
    const fixture = await workspaceSearchFixture()
    fixture.add('member', 'A different subject')
    const provider = vi.fn(() => Promise.resolve({ items: [] }))
    installSearchQuery(fixture.ctx, provider)

    await expect(fixture.search()).resolves.toEqual({ status: 'complete', items: [], hasMore: false })
    expect(provider).toHaveBeenCalledOnce()
  })

  it('ignores mismatched, non-message, shadowed, and out-of-scope provider hits', async () => {
    const fixture = await workspaceSearchFixture()
    const item = fixture.add('member')
    const invalid = (bestMatch: Partial<SessionSearchHit['bestMatch']>): SessionSearchHit => ({
      ...item, bestMatch: { ...item.bestMatch, ...bestMatch },
    })
    installSearchQuery(fixture.ctx, () => Promise.resolve({ items: [
      invalid({ sessionId: sid('different') }),
      invalid({ type: 'turn/start' }),
      invalid({ surface: 'shadowed' }),
      hit('foreign'),
      item,
    ] }))

    await expect(fixture.search({ limit: 1 })).resolves.toMatchObject({
      status: 'complete', items: [{ sessionId: 'member', snippet: 'match 0' }], hasMore: false,
    })
  })

  it.each(['SESSION_QUERY_SEARCH_DISABLED', 'SESSION_QUERY_INDEX_FAILED'] as const)(
    'retains metadata with unknown hasMore after %s', async (code) => {
      const fixture = await workspaceSearchFixture()
      fixture.add('metadata', 'Needle in the title')
      fixture.add('content-only')
      installSearchQuery(fixture.ctx, () => Promise.reject(new SessionQueryError('sensitive provider detail', code)))

      const value = await fixture.search()
      expect(value).toEqual({
        status: 'partial',
        items: [{ sessionId: 'metadata', title: 'Needle in the title', updatedAt: 100, pinned: false, archived: false }],
        error: 'content-unavailable',
      })
      expect(value).not.toHaveProperty('hasMore')
    },
  )

  it('keeps content unavailability distinct from missing authoritative visibility', async () => {
    const fixture = await workspaceSearchFixture()
    fixture.add('metadata', 'needle')

    await expect(fixture.search()).rejects.toMatchObject({ code: 'gateway/internal' })
  })

  it.each(['repeated-cursor', 'oversized-page', 'work-budget'] as const)(
    'returns metadata as partial when the provider violates %s', async (failure) => {
      const fixture = await workspaceSearchFixture()
      const item = fixture.add('metadata', 'needle')
      let calls = 0
      const provider = vi.fn(() => {
        calls++
        return Promise.resolve(failure === 'oversized-page'
          ? { items: Array.from({ length: 21 }, () => item) }
          : { items: [item], nextCursor: failure === 'repeated-cursor' ? 'repeated' : `cursor-${calls}` })
      })
      installSearchQuery(fixture.ctx, provider)

      await expect(fixture.search()).resolves.toMatchObject({ status: 'partial', error: 'content-unavailable', items: [{ sessionId: 'metadata' }] })
      expect(calls).toBe(failure === 'repeated-cursor' ? 2 : failure === 'oversized-page' ? 1 : 100)
    },
  )

  it('adapts provider limits and restarts stale cursors without retaining obsolete snippets', async () => {
    const fixture = await workspaceSearchFixture()
    const item = fixture.add('content')
    const provider = vi.fn()
      .mockRejectedValueOnce(new SessionQueryError('maximum ten', 'SESSION_QUERY_INVALID_LIMIT'))
      .mockResolvedValueOnce({ items: [{ ...item, bestMatch: { ...item.bestMatch, snippet: 'obsolete' } }], nextCursor: 'stale' })
      .mockRejectedValueOnce(new SessionQueryError('changed index', 'SESSION_QUERY_STALE_CURSOR'))
      .mockResolvedValueOnce({ items: [{ ...item, bestMatch: { ...item.bestMatch, snippet: 'current' } }] })
    installSearchQuery(fixture.ctx, provider)

    await expect(fixture.search()).resolves.toMatchObject({ status: 'complete', items: [{ sessionId: 'content', snippet: 'current' }], hasMore: false })
    expect(provider.mock.calls.map(call => call[0].limit)).toEqual([20, 10, 10, 10])
    expect(provider.mock.calls[3]?.[0]).not.toHaveProperty('cursor')
  })

  it('passes cancellation to provider work and discards a late completed page', async () => {
    const fixture = await workspaceSearchFixture()
    const item = fixture.add('content')
    const controller = new AbortController()
    const reason = new DOMException('fixture closed', 'AbortError')
    const provider = vi.fn((_request: SessionSearchRequest, exec?: { signal?: AbortSignal }) => {
      expect(exec?.signal).toBe(controller.signal)
      controller.abort(reason)
      return Promise.resolve({ items: [item] })
    })
    installSearchQuery(fixture.ctx, provider)

    await expect(fixture.search({}, controller.signal)).rejects.toBe(reason)
    expect(provider).toHaveBeenCalledOnce()
  })

  it('maps query cancellation without publishing partial metadata', async () => {
    const fixture = await workspaceSearchFixture()
    fixture.add('metadata', 'needle')
    installSearchQuery(fixture.ctx, () => Promise.reject(new SessionQueryError('cancelled', 'SESSION_QUERY_ABORTED')))

    await expect(fixture.search()).rejects.toMatchObject({ code: 'gateway/cancelled' })
  })

  it('rejects a pre-aborted request before reading visibility or content', async () => {
    const fixture = await workspaceSearchFixture()
    fixture.add('member')
    const provider = vi.fn()
    installSearchQuery(fixture.ctx, provider)
    const listing = vi.spyOn(fixture.ctx.sessionQuery, 'listSessions')
    const controller = new AbortController()
    const reason = new DOMException('closed', 'AbortError')
    controller.abort(reason)

    await expect(fixture.search({}, controller.signal)).rejects.toBe(reason)
    expect(listing).not.toHaveBeenCalled()
    expect(provider).not.toHaveBeenCalled()
  })

  it.each(['membership', 'session-access', 'workspace-access'] as const)(
    'rejects a late result after %s changes', async (change) => {
      const fixture = await workspaceSearchFixture()
      const item = fixture.add('private')
      const provider = vi.fn(() => {
        if (change === 'membership') fixture.state.members.length = 0
        else if (change === 'session-access') fixture.state.denied.add(item.header.id)
        else fixture.state.workspaceAllowed = false
        return Promise.resolve({ items: [item], nextCursor: 'next' })
      })
      installSearchQuery(fixture.ctx, provider)

      await expect(fixture.search()).rejects.toMatchObject({
        code: change === 'workspace-access' ? 'remote-access/denied' : 'gateway/cancelled',
      })
      expect(provider).toHaveBeenCalledOnce()
    },
  )

  it('rechecks existence after the final provider page', async () => {
    const fixture = await workspaceSearchFixture()
    const item = fixture.add('removed')
    installSearchQuery(fixture.ctx, () => Promise.resolve({ items: [item] }))
    const original = fixture.ctx.sessionQuery.listSessions.bind(fixture.ctx.sessionQuery)
    vi.spyOn(fixture.ctx.sessionQuery, 'listSessions')
      .mockImplementationOnce(original)
      .mockResolvedValueOnce([])

    await expect(fixture.search()).rejects.toMatchObject({ code: 'gateway/cancelled' })
  })

  it('starts no final visibility read after Workspace access is revoked on the last content page', async () => {
    const fixture = await workspaceSearchFixture()
    const item = fixture.add('private')
    installSearchQuery(fixture.ctx, () => {
      fixture.state.workspaceAllowed = false
      return Promise.resolve({ items: [item] })
    })
    const listing = vi.spyOn(fixture.ctx.sessionQuery, 'listSessions')

    await expect(fixture.search()).rejects.toMatchObject({ code: 'remote-access/denied' })
    expect(listing).toHaveBeenCalledOnce()
  })

  it('rejects a final title change instead of returning a stale ranking', async () => {
    const fixture = await workspaceSearchFixture()
    const item = fixture.add('metadata', 'needle')
    installSearchQuery(fixture.ctx, () => {
      fixture.ctx.sessions.get(item.header.id)!.append('session/title', {
        title: 'A different title', messageSeqs: [], source: { kind: 'user' },
      })
      return Promise.resolve({ items: [] })
    })

    await expect(fixture.search()).rejects.toMatchObject({ code: 'gateway/cancelled' })
  })

  it.each(['SESSION_QUERY_ABORTED', 'SESSION_QUERY_PERSISTENCE_FAILED'] as const)(
    'keeps visibility failure %s distinct from content partial results', async (code) => {
      const fixture = await workspaceSearchFixture()
      fixture.add('metadata', 'needle')
      const provider = vi.fn()
      installSearchQuery(fixture.ctx, provider)
      vi.spyOn(fixture.ctx.sessionQuery, 'listSessions').mockRejectedValueOnce(new SessionQueryError('listing unavailable', code))

      await expect(fixture.search()).rejects.toMatchObject({ code: code === 'SESSION_QUERY_ABORTED' ? 'gateway/cancelled' : 'gateway/internal' })
      expect(provider).not.toHaveBeenCalled()
    },
  )

  it('reads cached cold titles without opening logs or activating found Sessions', async () => {
    const fixture = await workspaceSearchFixture()
    const cold = header('cold')
    fixture.state.members.push(cold.id)
    const stat = vi.fn()
    const inspect = vi.fn()
    fixture.ctx.provide('sessionPersistence', testSessionPersistence(fixture.ctx, {
      list: () => Promise.resolve([cold]), stat, inspect,
    }) as never)
    fixture.ctx.provide('sessionProjectionCache', {
      cachedSnapshot: () => ({ asOfSeq: 3, values: { title: 'Needle from the cache', sessionListMetadata: { blank: false, lastPromptAt: 300 } } }),
    } as never)
    installSearchQuery(fixture.ctx, () => Promise.resolve({ items: [] }))
    const observe = vi.spyOn(fixture.ctx.sessionQuery, 'observeSession')
    await vi.waitFor(async () => {
      expect((await fixture.ctx.sessionQuery.listSessions()).map(record => record.header.id)).toContain(cold.id)
    })

    await expect(fixture.search()).resolves.toEqual({
      status: 'complete',
      items: [{ sessionId: 'cold', title: 'Needle from the cache', updatedAt: 300, archived: false, pinned: false }],
      hasMore: false,
    })
    expect(stat).not.toHaveBeenCalled()
    expect(inspect).not.toHaveBeenCalled()
    expect(observe).not.toHaveBeenCalled()
    expect(fixture.ctx.sessions.get(cold.id)).toBeUndefined()
  })
})

describe('session.search', () => {
  it('rejects search when the query service is absent', async () => {
    const ctx = await baseContext()
    ctx.provide('attachments', { imageLimits: TEST_IMAGE_LIMITS } as never)
    const list = new ApiSessionList(ctx, 8)
    await list.initialize()

    await expect(list.search('query', new AbortController().signal)).rejects.toMatchObject({
      code: 'gateway/internal',
    })
    await ctx.fiber.dispose()
  })

  it('searches only list-visible ids and current conversation-message events', async () => {
    const ctx = await baseContext()
    const live = ctx.sessions.create(sid('live'), { meta: header('live', '/live') })
    live.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'live text' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    const cold = header('cold', '/cold')
    const legacy = header('legacy', null)
    ctx.provide('sessionPersistence', testSessionPersistence(ctx, {
      list: () => Promise.resolve([cold, legacy]),
    }) as never)

    const searchSessions = vi.fn((
      _request: SessionSearchRequest,
      _exec?: { signal?: AbortSignal },
    ) => Promise.resolve({
      items: [
        {
          header: legacy,
          live: false,
          persisted: true,
          bestMatch: {
            sessionId: legacy.id,
            seq: 3,
            type: 'user/message' as const,
            time: 190,
            surface: 'current' as const,
            snippet: 'must remain hidden',
          },
        },
        {
          header: cold,
          live: false,
          persisted: true,
          bestMatch: {
            sessionId: cold.id,
            seq: 4,
            type: 'assistant/message' as const,
            time: 200,
            surface: 'current' as const,
            snippet: 'the matching answer',
          },
        },
      ],
    }))
    installSearchQuery(ctx, searchSessions)
    const remote = await createSessionTestRemote(ctx, defaults)
    const signal = new AbortController().signal

    const response = await remote.search(request('  matching answer  '), signal)

    expect(response).toEqual({
      ok: true,
      value: {
        items: [{ sessionId: 'cold', snippet: 'the matching answer' }],
        hasMore: false,
      },
    })
    expect(searchSessions).toHaveBeenCalledOnce()
    const [query, exec] = searchSessions.mock.calls[0] as [
      SessionSearchRequest,
      { signal: AbortSignal },
    ]
    expect(query).toEqual({
      query: 'matching answer',
      eventFilters: [
        {
          kind: 'type',
          values: ['user/message', 'assistant/message'],
        },
        { kind: 'surface', values: ['current'] },
      ],
      limit: 20,
    })
    expect(exec.signal).toBe(signal)
  })

  it('rejects invalid wire queries before invoking the search provider', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const searchSessions = vi.fn()
    installSearchQuery(ctx, searchSessions)
    const remote = await createSessionTestRemote(ctx, defaults)

    for (const query of ['', '   ', 'contains\0nul', 'x'.repeat(501)]) {
      await expect(remote.search(request(query), new AbortController().signal))
        .resolves.toMatchObject({ ok: false, error: { code: 'gateway/bad-request' } })
    }
    expect(searchSessions).not.toHaveBeenCalled()
    await ctx.fiber.dispose()
  })

  it('returns an empty page without invoking the index when no session is visible', async () => {
    const ctx = await baseContext()
    const searchSessions = vi.fn()
    installSearchQuery(ctx, searchSessions)
    const remote = await createSessionTestRemote(ctx, defaults)

    const response = await remote.search(
      request('anything'),
      new AbortController().signal,
    )

    expect(response).toEqual({
      ok: true,
      value: { items: [], hasMore: false },
    })
    expect(searchSessions).not.toHaveBeenCalled()
  })

  it('rejects snippets whose recorded provider violates the Host filters', async () => {
    const ctx = await baseContext()
    const visible = hit('visible')
    ctx.sessions.create(visible.header.id, { meta: visible.header })
    const withBestMatch = (
      index: number,
      bestMatch: Partial<SessionSearchHit['bestMatch']>,
    ): SessionSearchHit => {
      const base = hit('visible', index)
      return { ...base, bestMatch: { ...base.bestMatch, ...bestMatch } }
    }
    installSearchQuery(ctx, () => Promise.resolve({
      items: [
        withBestMatch(0, { sessionId: sid('hidden') }),
        withBestMatch(1, { surface: 'shadowed' }),
        withBestMatch(2, { type: 'tool/result' }),
        withBestMatch(3, { type: 'user/message', snippet: 'allowed snippet' }),
      ],
    }))

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('match'),
      new AbortController().signal,
    )

    expect(response).toEqual({
      ok: true,
      value: {
        items: [{ sessionId: 'visible', snippet: 'allowed snippet' }],
        hasMore: false,
      },
    })
  })

  it('pages the globally ranked stream until the 20-item Host boundary is known', async () => {
    const ctx = await baseContext()
    const items = Array.from({ length: 22 }, (_, index) => hit(`visible-${index}`, index))
    for (const item of items) {
      ctx.sessions.create(item.header.id, { meta: item.header })
    }
    const searchSessions = vi.fn()
      .mockResolvedValueOnce({
        items: [hit('hidden-ranked-first'), ...items.slice(0, 19)],
        nextCursor: 'page-2',
      })
      .mockResolvedValueOnce({ items: items.slice(19) })
    installSearchQuery(ctx, searchSessions)
    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('match'),
      new AbortController().signal,
    )

    expect(response).toMatchObject({
      ok: true,
      value: { hasMore: true },
    })
    if (!response.ok) throw new Error('unreachable')
    expect(response.value.items).toHaveLength(20)
    expect(response.value.items.at(-1)?.sessionId).toBe('visible-19')
    expect(searchSessions).toHaveBeenCalledTimes(2)
    expect(searchSessions.mock.calls[1]?.[0]).toMatchObject({ cursor: 'page-2' })
  })

  it('learns a provider maxLimit of 10 and collects the 20-item result plus lookahead', async () => {
    const ctx = await baseContext()
    const items = Array.from({ length: 21 }, (_, index) => hit(`visible-${index}`, index))
    for (const item of items) {
      ctx.sessions.create(item.header.id, { meta: item.header })
    }
    const invalidLimit = new SessionQueryError(
      'provider accepts at most 10 items',
      'SESSION_QUERY_INVALID_LIMIT',
    )
    const searchSessions = vi.fn((providerRequest: SessionSearchRequest) => {
      const limit = providerRequest.limit
      if (limit === undefined) throw new Error('Host search must request an explicit provider limit')
      if (limit > 10) return Promise.reject(invalidLimit)
      const offset = providerRequest.cursor === undefined
        ? 0
        : Number.parseInt(providerRequest.cursor.slice('offset-'.length), 10)
      const end = Math.min(items.length, offset + limit)
      return Promise.resolve({
        items: items.slice(offset, end),
        ...end < items.length ? { nextCursor: `offset-${end}` } : {},
      })
    })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('adaptive-page-limit'),
      new AbortController().signal,
    )

    expect(response).toMatchObject({
      ok: true,
      value: { hasMore: true },
    })
    if (!response.ok) throw new Error('unreachable')
    expect(response.value.items.map(item => item.sessionId))
      .toEqual(items.slice(0, 20).map(item => item.header.id))
    expect(searchSessions.mock.calls.map(([providerRequest]) => ({
      limit: providerRequest.limit,
      cursor: providerRequest.cursor,
    }))).toEqual([
      { limit: 20, cursor: undefined },
      { limit: 10, cursor: undefined },
      { limit: 10, cursor: 'offset-10' },
      { limit: 10, cursor: 'offset-20' },
    ])
  })

  it('counts a page-limit probe inside the 100-call budget', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const invalidLimit = new SessionQueryError(
      'provider accepts at most 10 items',
      'SESSION_QUERY_INVALID_LIMIT',
    )
    const searchSessions = vi.fn((providerRequest: SessionSearchRequest) => {
      if (searchSessions.mock.calls.length === 1) {
        expect(providerRequest).toMatchObject({ limit: 20 })
        return Promise.reject(invalidLimit)
      }
      expect(providerRequest.limit).toBe(10)
      return Promise.resolve({
        items: [],
        nextCursor: `page-${searchSessions.mock.calls.length}`,
      })
    })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('endless-pages'),
      new AbortController().signal,
    )

    expect(response.ok).toBe(false)
    if (response.ok) throw new Error('unreachable')
    expect(response.error).toMatchObject({ code: 'gateway/internal' })
    expect(response.error.message).toContain('100-call work budget')
    expect(searchSessions).toHaveBeenCalledTimes(100)
  })

  it('restarts a stale continuation with its learned limit and original visibility snapshot', async () => {
    const ctx = await baseContext()
    const oldOnly = hit('old-only', 0)
    const shared = hit('shared', 1)
    const freshFirst = hit('fresh-first', 2)
    const freshLast = hit('fresh-last', 3)
    for (const item of [oldOnly, shared, freshFirst, freshLast]) {
      ctx.sessions.create(item.header.id, { meta: item.header })
    }
    const late = hit('late-visible', 4)
    const stale = new SessionQueryError(
      'provider generation changed',
      'SESSION_QUERY_STALE_CURSOR',
    )
    const invalidLimit = new SessionQueryError(
      'provider accepts at most 10 items',
      'SESSION_QUERY_INVALID_LIMIT',
    )
    const searchSessions = vi.fn((providerRequest: SessionSearchRequest) => {
      switch (searchSessions.mock.calls.length) {
        case 1:
          expect(providerRequest).toMatchObject({ limit: 20 })
          expect(providerRequest).not.toHaveProperty('cursor')
          return Promise.reject(invalidLimit)
        case 2:
          expect(providerRequest).toMatchObject({ limit: 10 })
          expect(providerRequest).not.toHaveProperty('cursor')
          return Promise.resolve({
            items: [oldOnly, shared],
            nextCursor: 'old-cursor',
          })
        case 3:
          expect(providerRequest).toMatchObject({ limit: 10 })
          expect(providerRequest.cursor).toBe('old-cursor')
          ctx.sessions.create(late.header.id, { meta: late.header })
          return Promise.reject(stale)
        case 4:
          expect(providerRequest).toMatchObject({ limit: 10 })
          expect(providerRequest).not.toHaveProperty('cursor')
          return Promise.resolve({
            items: [freshFirst, shared],
            nextCursor: 'old-cursor',
          })
        case 5:
          expect(providerRequest).toMatchObject({ limit: 10 })
          expect(providerRequest.cursor).toBe('old-cursor')
          return Promise.resolve({ items: [freshLast, late] })
        default:
          return Promise.reject(new Error('unexpected provider call'))
      }
    })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('stale-restart'),
      new AbortController().signal,
    )

    expect(response).toEqual({
      ok: true,
      value: {
        items: [
          { sessionId: 'fresh-first', snippet: 'match 2' },
          { sessionId: 'shared', snippet: 'match 1' },
          { sessionId: 'fresh-last', snippet: 'match 3' },
        ],
        hasMore: false,
      },
    })
    expect(searchSessions).toHaveBeenCalledTimes(5)
  })

  it('counts continuous stale restarts against the 100-call budget', async () => {
    const ctx = await baseContext()
    const partial = hit('partial')
    ctx.sessions.create(partial.header.id, { meta: partial.header })
    const stale = new SessionQueryError(
      'provider generation changed',
      'SESSION_QUERY_STALE_CURSOR',
    )
    const searchSessions = vi.fn((providerRequest: SessionSearchRequest) => {
      if (searchSessions.mock.calls.length > 100) {
        return Promise.reject(new Error('provider was called after the shared budget'))
      }
      if (providerRequest.cursor !== undefined) return Promise.reject(stale)
      return Promise.resolve({
        items: [partial],
        nextCursor: `cursor-${searchSessions.mock.calls.length}`,
      })
    })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('stale-churn'),
      new AbortController().signal,
    )

    expect(response.ok).toBe(false)
    if (response.ok) throw new Error('unreachable')
    expect(response.error.code).toBe('gateway/internal')
    expect(response.error.message).toContain('100-call work budget')
    expect(response).not.toHaveProperty('value')
    expect(searchSessions).toHaveBeenCalledTimes(100)
  })

  it('gives abort priority over a coincident stale continuation failure', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const controller = new AbortController()
    const stale = new SessionQueryError(
      'provider generation changed',
      'SESSION_QUERY_STALE_CURSOR',
    )
    const searchSessions = vi.fn()
      .mockResolvedValueOnce({ items: [], nextCursor: 'stale-cursor' })
      .mockImplementationOnce(() => {
        controller.abort()
        return Promise.reject(stale)
      })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('abort-stale'),
      controller.signal,
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'gateway/cancelled' },
    })
    expect(searchSessions).toHaveBeenCalledTimes(2)
  })

  it('does not retry a stale first-page failure', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const searchSessions = vi.fn(() => Promise.reject(new SessionQueryError(
      'provider generation changed before paging',
      'SESSION_QUERY_STALE_CURSOR',
    )))
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('first-page-stale'),
      new AbortController().signal,
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'gateway/internal' },
    })
    expect(response).not.toHaveProperty('value')
    expect(searchSessions).toHaveBeenCalledOnce()
  })

  it('does not adapt an invalid-limit continuation failure', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const searchSessions = vi.fn()
      .mockResolvedValueOnce({ items: [], nextCursor: 'page-2' })
      .mockRejectedValueOnce(new SessionQueryError(
        'continuation limit is invalid',
        'SESSION_QUERY_INVALID_LIMIT',
      ))
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('continuation-invalid-limit'),
      new AbortController().signal,
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'gateway/internal' },
    })
    expect(searchSessions).toHaveBeenCalledTimes(2)
    expect(searchSessions.mock.calls.map(([providerRequest]) => (
      providerRequest as SessionSearchRequest
    ).limit))
      .toEqual([20, 20])
  })

  it('stops page-limit adaptation at one item', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const searchSessions = vi.fn((providerRequest: SessionSearchRequest) => Promise.reject(
      new SessionQueryError(
        `provider rejects ${providerRequest.limit}`,
        'SESSION_QUERY_INVALID_LIMIT',
      ),
    ))
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('minimum-page-limit'),
      new AbortController().signal,
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'gateway/internal' },
    })
    expect(searchSessions.mock.calls.map(([providerRequest]) => providerRequest.limit))
      .toEqual([20, 10, 5, 2, 1])
  })

  it('gives abort priority over a coincident invalid first-page limit', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const controller = new AbortController()
    const searchSessions = vi.fn(() => {
      controller.abort()
      return Promise.reject(new SessionQueryError(
        'provider rejects 20',
        'SESSION_QUERY_INVALID_LIMIT',
      ))
    })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('abort-invalid-limit'),
      controller.signal,
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'gateway/cancelled' },
    })
    expect(searchSessions).toHaveBeenCalledOnce()
  })

  it('rejects an oversized provider page', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const oversized = Array.from({ length: 21 }, (_, index) => hit(`oversized-${index}`))
    const searchSessions = vi.fn(() => Promise.resolve({ items: oversized }))
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('oversized-page'),
      new AbortController().signal,
    )

    expect(response.ok).toBe(false)
    if (response.ok) throw new Error('unreachable')
    expect(response.error).toMatchObject({ code: 'gateway/internal' })
    expect(response.error.message).toContain('returned 21 items; maximum is 20')
  })

  it('uses the learned provider limit for the overproduction guard', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const oversized = Array.from({ length: 11 }, (_, index) => hit(`oversized-${index}`))
    const searchSessions = vi.fn((providerRequest: SessionSearchRequest) => {
      if (providerRequest.limit === 20) {
        return Promise.reject(new SessionQueryError(
          'provider accepts at most 10 items',
          'SESSION_QUERY_INVALID_LIMIT',
        ))
      }
      return Promise.resolve({ items: oversized })
    })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('adapted-oversized-page'),
      new AbortController().signal,
    )

    expect(response.ok).toBe(false)
    if (response.ok) throw new Error('unreachable')
    expect(response.error).toMatchObject({ code: 'gateway/internal' })
    expect(response.error.message).toContain('returned 11 items; maximum is 10')
    expect(searchSessions).toHaveBeenCalledTimes(2)
  })

  it('bounds provider snippets to 240 Unicode code points without splitting astral text', async () => {
    const ctx = await baseContext()
    const visible = hit('visible')
    ctx.sessions.create(visible.header.id, { meta: visible.header })
    const expected = `${'x'.repeat(239)}😀`
    const overlong = {
      ...visible,
      bestMatch: {
        ...visible.bestMatch,
        snippet: `${expected}${'y'.repeat(10_000)}`,
      },
    }
    installSearchQuery(ctx, () => Promise.resolve({ items: [overlong] }))

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('bounded-snippet'),
      new AbortController().signal,
    )

    expect(response).toEqual({
      ok: true,
      value: {
        items: [{ sessionId: 'visible', snippet: expected }],
        hasMore: false,
      },
    })
  })

  it('fails closed when the provider repeats a continuation cursor', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const searchSessions = vi.fn()
      .mockResolvedValueOnce({ items: [], nextCursor: 'repeated' })
      .mockResolvedValueOnce({ items: [], nextCursor: 'repeated' })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('repeated-cursor'),
      new AbortController().signal,
    )

    expect(response.ok).toBe(false)
    if (response.ok) throw new Error('unreachable')
    expect(response.error).toMatchObject({ code: 'gateway/internal' })
    expect(response.error.message).toContain('repeated a continuation cursor')
    expect(searchSessions).toHaveBeenCalledTimes(2)
  })

  it('validates a repeated cursor before accepting the authorized lookahead', async () => {
    const ctx = await baseContext()
    const items = Array.from({ length: 21 }, (_, index) => hit(`visible-${index}`, index))
    for (const item of items) {
      ctx.sessions.create(item.header.id, { meta: item.header })
    }
    const searchSessions = vi.fn()
      .mockResolvedValueOnce({ items: items.slice(0, 20), nextCursor: 'repeated' })
      .mockResolvedValueOnce({ items: items.slice(20), nextCursor: 'repeated' })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('repeated-lookahead-cursor'),
      new AbortController().signal,
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'gateway/internal' },
    })
    expect(response).not.toHaveProperty('value')
    if (response.ok) throw new Error('unreachable')
    expect(response.error.message).toContain('repeated a continuation cursor')
    expect(searchSessions).toHaveBeenCalledTimes(2)
  })

  it('does not count duplicate session ids toward the result or lookahead boundary', async () => {
    const ctx = await baseContext()
    const items = Array.from({ length: 21 }, (_, index) => hit(`visible-${index}`, index))
    for (const item of items) {
      ctx.sessions.create(item.header.id, { meta: item.header })
    }
    const searchSessions = vi.fn()
      .mockResolvedValueOnce({ items: items.slice(0, 20), nextCursor: 'page-2' })
      .mockResolvedValueOnce({ items: items.slice(0, 20), nextCursor: 'page-3' })
      .mockResolvedValueOnce({ items: items.slice(20) })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('duplicate-pages'),
      new AbortController().signal,
    )

    expect(response).toMatchObject({
      ok: true,
      value: { hasMore: true },
    })
    if (!response.ok) throw new Error('unreachable')
    expect(response.value.items.map(item => item.sessionId)).toEqual(
      items.slice(0, 20).map(item => item.header.id),
    )
    expect(searchSessions).toHaveBeenCalledTimes(3)
  })

  it('cancels on a continuation page and passes the carrier signal to both calls', async () => {
    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const controller = new AbortController()
    const searchSessions = vi.fn()
      .mockResolvedValueOnce({ items: [], nextCursor: 'page-2' })
      .mockImplementationOnce(() => {
        controller.abort()
        return Promise.resolve({ items: [] })
      })
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('cancel-continuation'),
      controller.signal,
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'gateway/cancelled' },
    })
    expect(searchSessions).toHaveBeenCalledTimes(2)
    for (const call of searchSessions.mock.calls) {
      expect(call[1]).toEqual({ signal: controller.signal })
    }
  })

  it('keeps visibility sets above SQLite variable limits out of provider bindings', async () => {
    const ctx = await baseContext()
    const cold = Array.from(
      { length: 32_751 },
      (_, index) => header(`cold-${index}`, `/cold-${index}`),
    )
    ctx.provide('sessionPersistence', testSessionPersistence(ctx, {
      list: () => Promise.resolve(cold),
    }) as never)
    const searchSessions = vi.fn((_request: SessionSearchRequest) => Promise.resolve({
      items: [hit('cold-32750')],
    }))
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('large corpus'),
      new AbortController().signal,
    )

    expect(response).toEqual({
      ok: true,
      value: {
        items: [{ sessionId: 'cold-32750', snippet: 'match 0' }],
        hasMore: false,
      },
    })
    expect(searchSessions).toHaveBeenCalledOnce()
    expect(searchSessions.mock.calls[0]?.[0]).not.toHaveProperty('sessionFilters')
  })

  it('propagates cancellation through the lightweight visibility listing', async () => {
    const ctx = await baseContext()
    const controller = new AbortController()
    const cold = Array.from({ length: 32 }, (_, index) => header(`cold-${index}`, `/cold-${index}`))
    const list = vi.fn((signal?: AbortSignal) => {
      expect(signal).toBe(controller.signal)
      controller.abort()
      return Promise.resolve(cold)
    })
    let statCalls = 0
    ctx.provide('sessionPersistence', testSessionPersistence(ctx, {
      list,
      stat: () => {
        statCalls++
        return Promise.resolve(undefined)
      },
    }) as never)
    const searchSessions = vi.fn()
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('cancel-during-visibility'),
      controller.signal,
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'gateway/cancelled' },
    })
    expect(list).toHaveBeenCalledOnce()
    expect(statCalls).toBe(0)
    expect(searchSessions).not.toHaveBeenCalled()
  })

  it('does not stat or open cold artifacts while collecting search visibility', async () => {
    const ctx = await baseContext()
    const cold = Array.from({ length: 16 }, (_, index) => header(`cold-${index}`, `/cold-${index}`))
    const stat = vi.fn()
    const inspect = vi.fn()
    ctx.provide('sessionPersistence', testSessionPersistence(ctx, {
      list: () => Promise.resolve(cold),
      stat,
      inspect,
    }) as never)
    const searchSessions = vi.fn(() => Promise.resolve({ items: [] }))
    installSearchQuery(ctx, searchSessions)

    const response = await (await createSessionTestRemote(ctx, defaults)).search(
      request('header-only-visibility'),
      new AbortController().signal,
    )
    expect(response).toMatchObject({
      ok: true,
      value: { items: [], hasMore: false },
    })
    expect(stat).not.toHaveBeenCalled()
    expect(inspect).not.toHaveBeenCalled()
    expect(searchSessions).toHaveBeenCalledOnce()
  })

  it('maps preflight cancellation, query cancellation, and provider failure', async () => {
    const missingCtx = await baseContext()
    missingCtx.sessions.create(sid('visible'), { meta: header('visible') })
    const missingApi = await createSessionTestRemote(missingCtx, defaults)
    const preAborted = new AbortController()
    preAborted.abort()
    const cancelledBeforeLookup = await missingApi.search(
      request('cancel-before-lookup'),
      preAborted.signal,
    )
    expect(cancelledBeforeLookup).toMatchObject({
      ok: false,
      error: { code: 'gateway/cancelled' },
    })

    const ctx = await baseContext()
    ctx.sessions.create(sid('visible'), { meta: header('visible') })
    const aborted = new SessionQueryError('provider stopped', 'SESSION_QUERY_ABORTED')
    const searchSessions = vi.fn()
      .mockRejectedValueOnce(aborted)
      .mockRejectedValueOnce(new Error('database unavailable'))
    installSearchQuery(ctx, searchSessions)
    const remote = await createSessionTestRemote(ctx, defaults)

    const cancelled = await remote.search(
      request('first'),
      new AbortController().signal,
    )
    expect(cancelled).toMatchObject({
      ok: false,
      error: { code: 'gateway/cancelled' },
    })

    const failed = await remote.search(
      request('second'),
      new AbortController().signal,
    )
    expect(failed.ok).toBe(false)
    if (failed.ok) throw new Error('unreachable')
    expect(failed.error.code).toBe('gateway/internal')
    expect(failed.error.message).toContain('database unavailable')
  })
})
