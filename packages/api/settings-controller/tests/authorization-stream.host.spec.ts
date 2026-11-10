/** Sign-in owns its prompt, uplink and cancellation; only committed grants report success. */
import { Context } from '@deepseek-ai/cordis'
import AuthorizationService from '@alakai-harness/alakai-authorization'
import type { AuthorizationSession } from '@alakai-harness/alakai-authorization'
import { credentialKey } from '@alakai-harness/alakai-credentials'
import { expect, it, onTestFinished } from 'vitest'
import { MemoryCredentials } from '../../../credentials/authorization/tests/memory.ts'
import CredentialsController from '../src/credentials.ts'
import { authorizationStream } from '../src/authorization-stream.ts'
import type { AuthorizationAnswer, AuthorizationUpdate } from '../src/authorization-types.ts'

const KEY = credentialKey('llm-pi-ai', 'openai-codex')

async function collect(stream: AsyncIterable<AuthorizationUpdate>): Promise<AuthorizationUpdate[]> {
  const result: AuthorizationUpdate[] = []
  for await (const update of stream) result.push(update)
  return result
}

/** Model the Gateway uplink's return-to-wake behavior without a socket or timers. */
function answers() {
  const queue: AuthorizationAnswer[] = []
  let reader: PromiseWithResolvers<IteratorResult<AuthorizationAnswer>> | undefined
  let closed = false
  const iterator: AsyncIterator<AuthorizationAnswer> = {
    next: () => {
      const value = queue.shift()
      if (value !== undefined) return Promise.resolve({ done: false, value })
      if (closed) return Promise.resolve({ done: true, value: undefined })
      reader = Promise.withResolvers<IteratorResult<AuthorizationAnswer>>()
      return reader.promise
    },
    return: () => {
      closed = true
      reader?.resolve({ done: true, value: undefined })
      return Promise.resolve({ done: true, value: undefined })
    },
  }
  return {
    input: { [Symbol.asyncIterator]: () => iterator },
    send(value: AuthorizationAnswer): void {
      if (reader !== undefined) { const current = reader; reader = undefined; current.resolve({ done: false, value }) }
      else queue.push(value)
    },
    get closed() { return closed },
  }
}

async function fixture(run: (session: AuthorizationSession) => Promise<void>) {
  const ctx = new Context()
  await ctx.plugin(MemoryCredentials)
  await ctx.plugin(AuthorizationService)
  await ctx.plugin(CredentialsController)
  onTestFinished(() => ctx.fiber.dispose())
  ctx.authorization.registerFlow({ key: KEY, label: 'ChatGPT', methods: [{ id: 'oauth', label: 'ChatGPT' }],
    run: async (session) => {
      await run(session)
      await ctx.credentials.modifyRecord(KEY, () => Promise.resolve({ kind: 'grant', payload: { refreshToken: 'private-grant' } }))
    } })
  const channel = answers()
  const lifetime = new AbortController()
  onTestFinished(() =>{  lifetime.abort() })
  const stream = authorizationStream(ctx.authorization, KEY, 'oauth', channel.input, lifetime.signal)
  return { ctx, channel, lifetime, stream }
}

it('projects stored-grant presence without returning credentials', async () => {
  const f = await fixture(async () => {})
  expect(await f.ctx.credentialsController.authorizations()).toEqual([
    { key: KEY, label: 'ChatGPT', methods: [{ id: 'oauth', label: 'ChatGPT' }], inFlight: false, configured: false },
  ])
  const result = await collect(f.stream)
  expect(result).toEqual([{ kind: 'settled', status: 'authorized' }])
  const views = await f.ctx.credentialsController.authorizations()
  expect(views[0]?.configured).toBe(true)
  expect(JSON.stringify({ result, views })).not.toContain('private-grant')
  expect(f.channel.closed).toBe(true)
})

it('delivers a browser notice and sends a secret answer only to its provider', async () => {
  let answer: string | undefined
  const f = await fixture(async (session) => {
    session.notify({ message: 'Continue in browser', url: 'https://example.test/sign-in', code: 'DISPLAY-CODE' })
    answer = await session.prompt({ kind: 'secret', message: 'Enter code' })
  })
  const iterator = f.stream[Symbol.asyncIterator]()
  expect((await iterator.next()).value).toMatchObject({ kind: 'notice', notice: { code: 'DISPLAY-CODE' } })
  expect((await iterator.next()).value).toMatchObject({ kind: 'prompt', sequence: 1, question: { kind: 'secret' } })
  f.channel.send({ sequence: 1, value: 'private-answer' })
  const outcome = await iterator.next()
  expect(outcome.value).toEqual({ kind: 'settled', status: 'authorized' })
  expect(answer).toBe('private-answer')
  expect(JSON.stringify(outcome)).not.toContain('private-answer')
  expect((await iterator.next()).done).toBe(true)
})

it('withdraws a losing callback prompt before presenting its replacement', async () => {
  const promptLifetime = new AbortController()
  const f = await fixture(async (session) => {
    try { await session.prompt({ kind: 'text', message: 'Old callback', signal: promptLifetime.signal }) }
    catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) throw error }
    await session.prompt({ kind: 'text', message: 'New callback' })
  })
  const iterator = f.stream[Symbol.asyncIterator]()
  expect((await iterator.next()).value).toMatchObject({ kind: 'prompt', sequence: 1 })
  promptLifetime.abort()
  expect((await iterator.next()).value).toEqual({ kind: 'withdrawn', sequence: 1 })
  expect((await iterator.next()).value).toMatchObject({ kind: 'prompt', sequence: 2 })
  f.channel.send({ sequence: 2, value: 'callback' })
  expect((await iterator.next()).value).toEqual({ kind: 'settled', status: 'authorized' })
  expect((await iterator.next()).done).toBe(true)
})

it('rejects a stale answer without committing a grant', async () => {
  const f = await fixture(async (session) => { await session.prompt({ kind: 'text', message: 'Code' }) })
  const iterator = f.stream[Symbol.asyncIterator]()
  await iterator.next()
  f.channel.send({ sequence: 2, value: 'stale-private-answer' })
  const result: AuthorizationUpdate[] = []
  for (;;) { const next = await iterator.next(); if (next.done) break; result.push(next.value) }
  expect(result).toContainEqual({ kind: 'failed', reason: 'failed' })
  expect(await f.ctx.credentials.readRecord(KEY)).toBeUndefined()
  expect(JSON.stringify(result)).not.toContain('stale-private-answer')
})

it('cancels a pending question when the carrier disconnects', async () => {
  const f = await fixture(async (session) => { await session.prompt({ kind: 'text', message: 'Code' }) })
  const iterator = f.stream[Symbol.asyncIterator]()
  await iterator.next()
  f.lifetime.abort()
  expect((await iterator.next()).done).toBe(true)
  expect(await f.ctx.credentials.readRecord(KEY)).toBeUndefined()
  expect(f.ctx.authorization.describe(KEY)?.inFlight).toBe(false)
  expect(f.channel.closed).toBe(true)
})

it('contains provider failures without reflecting exception messages', async () => {
  const f = await fixture(async () => { throw new Error('private-provider-token') })
  const result = await collect(f.stream)
  expect(result).toEqual([{ kind: 'failed', reason: 'failed' }])
  expect(JSON.stringify(result)).not.toContain('private-provider-token')
  expect(f.channel.closed).toBe(true)
})

it('refuses an answer outside the provider choice list', async () => {
  const f = await fixture(async (session) => {
    await session.prompt({ kind: 'select', message: 'Choose sign-in method', options: [{ id: 'browser', label: 'Browser' }] })
  })
  const iterator = f.stream[Symbol.asyncIterator]()
  expect((await iterator.next()).value).toMatchObject({ kind: 'prompt', question: { kind: 'select' } })
  f.channel.send({ sequence: 1, value: 'unoffered-method' })
  expect((await iterator.next()).value).toEqual({ kind: 'failed', reason: 'failed' })
  expect((await iterator.next()).done).toBe(true)
  expect(await f.ctx.credentials.readRecord(KEY)).toBeUndefined()
})

it('refuses a second attempt for the same grant while the first is awaiting input', async () => {
  const f = await fixture(async (session) => { await session.prompt({ kind: 'text', message: 'Code' }) })
  const first = f.stream[Symbol.asyncIterator]()
  await first.next()
  const secondChannel = answers()
  expect(await collect(authorizationStream(f.ctx.authorization, KEY, 'oauth', secondChannel.input, new AbortController().signal)))
    .toEqual([{ kind: 'failed', reason: 'busy' }])
  f.lifetime.abort()
  expect((await first.next()).done).toBe(true)
  expect(secondChannel.closed).toBe(true)
})

it('reports an exchange failure after a browser callback withdraws its manual question', async () => {
  const callback = new AbortController()
  const f = await fixture(async (session) => {
    try { await session.prompt({ kind: 'text', message: 'Manual callback', signal: callback.signal }) }
    catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) throw error }
    throw new Error('private-exchange-diagnostic')
  })
  const iterator = f.stream[Symbol.asyncIterator]()
  await iterator.next()
  callback.abort()
  expect((await iterator.next()).value).toEqual({ kind: 'withdrawn', sequence: 1 })
  expect((await iterator.next()).value).toEqual({ kind: 'failed', reason: 'failed' })
  expect((await iterator.next()).done).toBe(true)
})
