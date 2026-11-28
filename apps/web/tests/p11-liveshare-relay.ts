/** Loopback Relay for a real viewer document, carrier, and owner gateway. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { parseGatewayFrame, type ShareRpcActor } from '../../../packages/experimental/liveshare-protocol/src/tunnel-protocol.ts'
import { viewerCarrierScript } from '../../../packages/experimental/liveshare-protocol/src/viewer-carrier.ts'

/** Identity asserted by the fixture Relay for browser calls and retained messages. */
export const P11_VIEWER_ACTOR: ShareRpcActor = { providerId: 'fixture', tenantId: 'team', subjectId: 'viewer', displayName: 'Fixture viewer' }

type Availability = 'ready' | 'offline' | 'expired' | 'stopped' | 'login'
type Answer = { readonly status: number; readonly body?: unknown }
type Registration = { readonly socket: WebSocket; readonly query: URLSearchParams }

/** Browser Relay fixture and the context states it can report to separate viewer pages. */
interface BrowserRelay {
  readonly origin: string
  setAvailability(value: Availability): void
  forward(shareId: string, body: unknown): Promise<Answer>
  close(): Promise<void>
}

function decodeResource(body: unknown): { contentType: string; bytes: Buffer } {
  if (typeof body !== 'object' || body === null || !('base64' in body) || !('contentType' in body)
    || typeof body.base64 !== 'string' || typeof body.contentType !== 'string') {
    throw new Error('Owner returned an invalid viewer resource')
  }
  return { contentType: body.contentType, bytes: Buffer.from(body.base64, 'base64') }
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

/**
 * Bind an isolated test Relay that forwards viewer requests to the shipped owner gateway.
 * @returns Loopback origin, test context controls and disposer.
 */
export async function startP11ViewerRelay(): Promise<BrowserRelay> {
  const registrations = new Map<string, Registration>()
  const pending = new Map<number, { readonly socket: WebSocket; readonly finish: (answer: Answer) => void }>()
  let nextId = 0
  let availability: Availability = 'ready'

  function forward(shareId: string, body: unknown): Promise<Answer> {
    const socket = registrations.get(shareId)?.socket
    if (socket?.readyState !== WebSocket.OPEN) return Promise.resolve({ status: 503, body: { error: 'owner-offline' } })
    const id = ++nextId
    return new Promise(resolve => {
      const finish = (answer: Answer): void => {
        clearTimeout(deadline)
        pending.delete(id)
        resolve(answer)
      }
      const deadline = setTimeout(() => finish({ status: 504, body: { error: 'owner-timeout' } }), 12_000)
      pending.set(id, { socket, finish })
      socket.send(JSON.stringify({ type: 'share-rpc', id, body, actor: P11_VIEWER_ACTOR }), error => {
        if (error != null) finish({ status: 503, body: { error: 'owner-offline' } })
      })
    })
  }

  async function respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    const shareId = url.searchParams.get('shareId') ?? /(?:^|; )p11-share=([^;]+)/.exec(request.headers.cookie ?? '')?.[1] ?? ''
    const query = registrations.get(shareId)?.query
    const sessionId = query?.get('sessionId')
    const sessionMode = query?.get('sessionMode') ?? 'view'
    const allowsFork = query?.get('allowsFork') === '1'
    if (url.pathname === '/' && !url.searchParams.has('shareId')) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
        '<!doctype html><html lang="en"><title>Shared sessions</title><h1>Shared sessions</h1></html>',
      )
      return
    }
    switch (url.pathname) {
      case '/health':
        return json(response, 200, { release_id: 'p11-fixture' })
      case '/__liveshare/owner-credential':
        return json(response, 200, { supported: true })
      case '/__liveshare/auth/start':
        if (request.method === 'POST') {
          availability = 'ready'
          response.writeHead(303, { location: `/?shareId=${encodeURIComponent(shareId)}` }).end()
        } else {
          response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
            '<!doctype html><html lang="en"><title>Fixture viewer sign-in</title><form method="post"><button>Sign in as fixture viewer</button></form></html>',
          )
        }
        return
      case '/__liveshare/requests':
        return json(response, 200, { version: 1, accessMode: 'open', allowedSubjectIds: [], sessionMode, allowsFork, requests: [] })
      case '/__liveshare/context': {
        if (availability === 'login') return json(response, 401, { error: 'login-required' })
        const reason = availability === 'expired' ? 'share-expired' : availability === 'stopped' ? 'share-stopped' : undefined
        return json(response, 200, {
          ownerDisplayName: 'Fixture owner', viewer: P11_VIEWER_ACTOR,
          capabilities: { online: availability !== 'offline', sessionMode, sessionModeReason: reason, fork: { allowed: allowsFork } },
        })
      }
      case '/__share/rpc': {
        const chunks: Buffer[] = []
        for await (const chunk of request) if (Buffer.isBuffer(chunk)) chunks.push(chunk)
        if (availability === 'offline') return json(response, 503, { error: 'owner-offline' })
        if (availability === 'login') return json(response, 401, { error: 'login-required' })
        if (availability !== 'ready') return json(response, 403, { error: `share-${availability}` })
        const body: unknown = JSON.parse(Buffer.concat(chunks).toString())
        const answer = await forward(shareId, body)
        return json(response, answer.status, answer.body)
      }
    }
    const path = url.pathname === '/' ? '' : `${url.pathname.slice(1)}${url.search}`
    const answer = await forward(shareId, { op: 'asset', path })
    if (answer.status !== 200 || sessionId == null) return json(response, answer.status, answer.body)
    const { contentType, bytes } = decodeResource(answer.body)
    if (path !== '') {
      response.writeHead(200, { 'content-type': contentType }).end(bytes)
      return
    }
    const carrier = viewerCarrierScript({ basePath: '', shareId, sessionId, readTimeoutMs: 15_000 })
    const document = bytes.toString('utf8').replace(/<link\b[^>]*rel="manifest"[^>]*>/giu, '')
      .replace('<head>', `<head><script>${carrier}</script>`)
    response.writeHead(200, { 'content-type': contentType, 'set-cookie': `p11-share=${shareId}; Path=/; HttpOnly; SameSite=Strict` }).end(document)
  }

  const server = createServer((request, response) => {
    void respond(request, response).catch(() => {
      if (!response.headersSent) json(response, 500, { error: 'fixture-response-failed' })
      else response.destroy()
    })
  })
  const sockets = new WebSocketServer({ server, path: '/__tunnel_gateway__' })
  sockets.on('connection', (socket, request) => {
    const { searchParams } = new URL(request.url ?? '/', 'http://127.0.0.1')
    const shareId = searchParams.get('shareId')
    if (shareId === null) { socket.close(); return }
    registrations.set(shareId, { socket, query: searchParams })
    socket.on('message', data => {
      const frame = parseGatewayFrame(data.toString())
      if (frame?.type !== 'share-rpc-res') return
      const call = pending.get(frame.id)
      if (call?.socket === socket) call.finish(frame)
    })
    socket.once('close', () => {
      if (registrations.get(shareId)?.socket === socket) registrations.delete(shareId)
      for (const call of pending.values()) if (call.socket === socket) call.finish({ status: 503, body: { error: 'owner-offline' } })
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve() })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Viewer Relay did not bind to TCP')
  return {
    origin: `http://127.0.0.1:${String(address.port)}`,
    setAvailability: value => { availability = value },
    forward,
    close: async () => {
      for (const socket of sockets.clients) socket.terminate()
      await new Promise<void>(resolve => sockets.close(() => { resolve() }))
      await new Promise<void>(resolve => server.close(() => { resolve() }))
    },
  }
}
