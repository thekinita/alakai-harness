/** Empty prompt admission over the real AgentLoop and the Session Remote owner. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@alakai-harness/alakai-agent-loop'
import { mountAgentLoopTestDependencies } from '@alakai-harness/alakai-agent-loop-testkit'
import { brandString } from '@alakai-harness/alakai-brand'
import { createUserMessage, LlmError } from '@alakai-harness/alakai-llm'
import { SessionId } from '@alakai-harness/alakai-session'
import * as JsonlSessionPersistence from '@alakai-harness/alakai-session-persistence-jsonl'
import type { WorkspaceId } from '@alakai-harness/alakai-workspace/types'
import { expect, it, onTestFinished } from 'vitest'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import type { SessionPromptRequest, SessionRequestId } from '../src/types.ts'
import { createSessionTestRemote } from './test-remote.ts'

async function setup(mode: 'ordinary' | 'strict' = 'ordinary') {
  const ctx = new Context()
  const root = mode === 'strict' ? await mkdtemp(join(tmpdir(), 'alakai-strict-retry-')) : undefined
  onTestFinished(async () => {
    try {
      await ctx.fiber.dispose()
    } finally {
      if (root !== undefined) await rm(root, { recursive: true, force: true })
    }
  })
  await mountAgentLoopTestDependencies(ctx)
  if (root !== undefined) await ctx.plugin(JsonlSessionPersistence, { root, compression: 'none' })
  await ctx.plugin(AgentLoop, { agents: [] })
  const fail = (): never => { throw new LlmError('busy', 'SERVER') }
  const adapter = new MockAdapter([fail, fail, textResponse('done')])
  ctx.effect(() => ctx.llm.registerAdapter(['mock'], adapter))
  const remote = await createSessionTestRemote(ctx, { defaultModelSelection: () => ({ provider: 'mock', model: 'mock' }), cwd: '/workspace' })
  const sessionId = SessionId('empty-prompt')
  const agentOptions = { provider: 'mock', model: 'mock' }
  if (mode === 'strict') {
    const workspaceId = brandString<WorkspaceId>('retry-workspace')
    ctx.provide('workspaceSessionPlacements', {
      supportsSessionPlacement: true,
      sessionPlacementWorkspace: () => workspaceId,
      assertSessionPlacementAttached: () => {},
      watchSessionPlacement: (_id: SessionId, lifetime: AbortSignal) => lifetime,
      verifySessionPlacement: async () => ({
        kind: 'workspace', workspaceId, root: '/workspace', identity: { device: '1', inode: '2', birthtimeNs: '1' },
      }),
    })
    ctx.provide('strictWorkspaceActivation', { signal: new AbortController().signal, async prepare() {} })
  }
  const agent = mode === 'strict'
    ? (await ctx.agents.create({ sessionId, agentOptions, executionMode: mode, meta: { cwd: '/workspace' } })).agent
    : await ctx.agentLoop.create(sessionId, agentOptions)
  const request = (id: string, mode: SessionPromptRequest['mode'] = 'queue'): SessionPromptRequest => ({
    sessionId: agent.id, requestId: id as SessionRequestId, content: [], mode,
  })
  return { ctx, remote, agent, adapter, request }
}

it.each(['ordinary', 'strict'] as const)('records empty retry user messages without duplicate requests in %s', async (mode) => {
  const { remote, agent, adapter, request } = await setup(mode)
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  const first = request('continue-1')
  expect((await remote.prompt(first)).ok).toBe(true)
  await agent.whenIdle()
  expect(adapter.requests).toHaveLength(2)
  expect((await remote.prompt(first)).ok).toBe(true)
  await agent.whenIdle()
  expect(adapter.requests).toHaveLength(2)
  expect((await remote.prompt(request('continue-2'))).ok).toBe(true)
  await agent.whenIdle()
  expect(adapter.requests).toHaveLength(3)
  const events = agent.session.snapshotEvents()
  const messages = events.flatMap(event => event.type === 'user/message' && event.data.source.kind === 'user' ? [event.data] : [])
  expect(messages).toHaveLength(1)
  const retries = events.flatMap(event => event.type === 'user/message' && event.data.source.kind === 'retry' ? [event.data] : [])
  expect(retries).toHaveLength(2)
  expect(retries).toMatchObject([
    { content: [], source: { kind: 'retry', rpcId: 'continue-1' } },
    { content: [], source: { kind: 'retry', rpcId: 'continue-2' } },
  ])
  const controls = events.flatMap(event => event.type === 'agent/inbox/spliced' ? event.data.inserted : [])
    .filter(message => message.source.kind === 'retry')
  expect(retries.map(retry => retry.id)).toEqual(controls.map(control => control.id))
  expect(adapter.requests[1]!.messages.filter(message => message.role === 'user').map(message => message.content))
    .toEqual([[{ type: 'text', text: 'original task' }], []])
  expect(adapter.requests[2]!.messages.filter(message => message.role === 'user').map(message => message.content))
    .toEqual([[{ type: 'text', text: 'original task' }], [], []])
  expect(events.flatMap(event => event.type === 'turn/end' ? [event.data.reason.kind] : [])).toEqual(['error', 'error', 'completed'])
  expect(events.filter(event => event.type === 'turn/start')).toHaveLength(3)
  expect((await remote.prompt(request('after-completion'))).ok).toBe(false)
})

it('keeps retry input with content out of Strict model requests', async () => {
  const { agent, adapter, request } = await setup('strict')
  agent.followup(createUserMessage({
    content: [{ type: 'text', text: 'Unadmitted retry content' }],
    source: { kind: 'retry', rpcId: request('nonempty').requestId },
  }))
  await agent.whenIdle()
  expect(adapter.requests).toHaveLength(0)
  const events = agent.session.snapshotEvents()
  expect(events.some(event => event.type === 'user/message')).toBe(false)
  expect(events.findLast(event => event.type === 'turn/end')?.data.reason.kind).toBe('error')
})

it('refuses empty fresh sessions, steering, queued human input and maintenance without waking work', async () => {
  const { remote, agent, adapter, request } = await setup()
  expect((await remote.prompt(request('empty-fresh'))).ok).toBe(false)
  expect(adapter.requests).toHaveLength(0)
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  expect((await remote.prompt(request('empty-steer', 'steer'))).ok).toBe(false)
  const pending = createUserMessage({ content: [{ type: 'text', text: 'queued' }], source: { kind: 'user' } })
  agent.inbox.append('next-turn', pending)
  expect((await remote.prompt(request('empty-queued'))).ok).toBe(false)
  agent.inbox.clear()
  agent.inject(pending)
  expect((await remote.prompt(request('empty-steering'))).ok).toBe(false)
  agent.inbox.clear()
  await agent.runMaintenance(async () => {
    expect((await remote.prompt(request('empty-maintenance'))).ok).toBe(false)
  })
  expect(adapter.requests).toHaveLength(1)
})

it('consumes injected context with the empty prompt', async () => {
  const { ctx, remote, agent, adapter, request } = await setup()
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  agent.inject(createUserMessage({ content: [{ type: 'text', text: 'approval context' }], source: { kind: 'user-approval' } }))
  agent.model.select({ provider: 'mock', model: 'changed' })
  expect((await remote.prompt(request('empty-context'))).ok).toBe(true)
  await agent.whenIdle()
  expect(adapter.requests).toHaveLength(2)
  expect(JSON.stringify(adapter.requests[1]!.messages)).toContain('approval context')
  expect(adapter.requests[1]!.model).toBe('changed')
  expect(agent.inbox.nextStep).toHaveLength(0)
  expect(ctx.sessionProjections.snapshot(agent.session).values.conversationContinuation).not.toBeNull()
})

it('deduplicates empty continuation after claim and before user-message admission', async () => {
  const { ctx, remote, agent, adapter, request } = await setup()
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'original task' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  const claimed = Promise.withResolvers<undefined>()
  const release = Promise.withResolvers<undefined>()
  onTestFinished(() => { release.resolve(undefined) })
  ctx.on('agent/pre-step', async ({ messages }, next) => {
    if (messages.some(message => message.source.kind === 'retry')) {
      claimed.resolve(undefined)
      await release.promise
    }
    return next()
  })
  const continuation = request('continue-once')
  expect((await remote.prompt(continuation)).ok).toBe(true)
  await claimed.promise
  expect(agent.inbox.nextTurn).toEqual([])
  expect(agent.session.snapshotEvents().some(event => event.type === 'user/message' && event.data.source.kind === 'retry')).toBe(false)
  expect((await remote.prompt(continuation)).ok).toBe(true)
  release.resolve(undefined)
  await agent.whenIdle()
  expect(adapter.requests).toHaveLength(2)
  expect(agent.session.snapshotEvents().flatMap(event => event.type === 'agent/inbox/spliced' ? event.data.inserted : [])
    .filter(message => message.source.kind === 'retry')).toHaveLength(1)
})
