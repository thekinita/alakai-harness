/** Loopback-only Streamable HTTP server for one verified Session file request. */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { NodeIncomingMessageLike } from '@modelcontextprotocol/node'
import { createMcpHandler } from '@modelcontextprotocol/server'
import type { SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type { SessionFileReader } from '@alakai-harness/alakai-fs'
import { createStrictMcpServer } from './strict-mcp-server.ts'

/**
 * Open a private HTTP endpoint for an exact Session operation.
 * @param authority - Current verified Session placement.
 * @param reader - Exact Session's verified filesystem reader.
 * @param signal - Operation cancellation, including expiry and placement withdrawal.
 * @returns The real HTTP client transport and awaited listener cleanup.
 */
export async function openStrictMcpHttp(authority: SessionWorkspaceAuthority, reader: SessionFileReader, signal: AbortSignal): Promise<{
  transport: StreamableHTTPClientTransport
  close(): Promise<void>
}> {
  await authority.verify(signal)
  const [{ toNodeHandler }, { Agent, Dispatcher1Wrapper }] = await Promise.all([
    import('@modelcontextprotocol/node'),
    import('undici'),
  ])
  signal.throwIfAborted()
  const stopRequests = new AbortController()
  const active = AbortSignal.any([signal, stopRequests.signal])
  const expected = Buffer.from(`Bearer ${randomBytes(32).toString('base64url')}`)
  const handler = createMcpHandler(() => createStrictMcpServer(async (path, requestSignal) => {
    const request = AbortSignal.any([active, requestSignal])
    const target = await reader.resolve(path, { signal: request })
    return reader.readText(target, request)
  }))
  const handle = toNodeHandler(handler)
  let origin = ''
  const pending = new Set<Promise<void>>()
  const server = createServer((request, response) => {
    const actual = Buffer.from(request.headers.authorization ?? '')
    if (request.headers.host !== origin || request.headers.origin !== undefined || request.url !== '/mcp'
      || actual.length !== expected.length || !timingSafeEqual(expected, actual)) {
      response.writeHead(403).end()
      return
    }
    const work = (async () => {
      await authority.verify(active)
      await handle(request as NodeIncomingMessageLike, response)
    })().catch(() => {
      if (response.headersSent) response.destroy()
      else response.writeHead(403).end()
    })
    pending.add(work)
    void work.then(() => { pending.delete(work) })
  })
  await new Promise<void>((resolve, reject) => {
    const failed = (error: Error): void => { reject(error) }
    server.once('error', failed)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', failed)
      const address = server.address()
      if (address === null || typeof address === 'string') { reject(new Error('No MCP loopback listener address')); return }
      origin = `127.0.0.1:${address.port}`
      resolve()
    })
  }).catch(async (error: unknown) => {
    await handler.close()
    throw error
  })
  const dispatcher = new Agent()
  const directDispatcher = new Dispatcher1Wrapper(dispatcher)
  let closing: Promise<void> | undefined
  const close = (): Promise<void> => closing ??= (async () => {
    signal.removeEventListener('abort', stop)
    stopRequests.abort()
    const sockets = new Promise<void>((resolve, reject) => {
      server.close((error) => { if (error === undefined) resolve(); else reject(error) })
      server.closeAllConnections()
    })
    const results = await Promise.allSettled([sockets, handler.close(), dispatcher.destroy(), ...pending])
    const failure = results.find(result => result.status === 'rejected')
    if (failure !== undefined) throw new AggregateError([failure.reason], 'Scoped MCP HTTP cleanup could not be confirmed.')
  })()
  const stop = (): void => { void close().catch(() => { /* The request's finally awaits this cleanup. */ }) }
  signal.addEventListener('abort', stop, { once: true })
  if (signal.aborted) {
    await close()
    signal.throwIfAborted()
  }
  return {
    transport: new StreamableHTTPClientTransport(new URL(`http://${origin}/mcp`), {
      requestInit: { headers: { authorization: expected.toString('utf8') }, redirect: 'error' },
      fetch(input, init) {
        const direct = { ...init, dispatcher: directDispatcher }
        return fetch(input, direct)
      },
    }),
    close,
  }
}
