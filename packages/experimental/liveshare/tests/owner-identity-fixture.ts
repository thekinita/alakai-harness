/** Owner-host fixtures: a Relay stand-in that binds owner identity, plus a stored credential. */

import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { WebSocketServer } from 'ws'

/** One Relay stand-in with its recorded gateway upgrades. */
export interface IdentityRelayFixture {
  readonly relayUrl: string
  readonly upgrades: URLSearchParams[]
  readonly deletions: string[]
  readonly close: () => Promise<void>
}

/**
 * Start a Relay stand-in that answers the owner-credential capability probe and records upgrades.
 *
 * Share deletion is recorded. Unimplemented Relay routes answer 404.
 * @returns Fixture origin, recorded upgrades, and its disposer.
 */
export async function identityRelay(): Promise<IdentityRelayFixture> {
  return identityRelayWith({})
}

/**
 * Start a Relay stand-in with an explicit identity-binding answer.
 * @param options Credential support, probe latency, and whether the Relay offers a test sign-in page.
 * @returns Fixture origin, recorded upgrades, and its disposer.
 */
export async function identityRelayWith(options: {
  readonly supported?: boolean
  readonly probeDelayMs?: number
  readonly browserLogin?: boolean
} = {}): Promise<IdentityRelayFixture> {
  const upgrades: URLSearchParams[] = []
  const deletions: string[] = []
  let authorization: { code: string; challenge: string; instanceKey: string } | undefined
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://relay.local')
    if (options.browserLogin === true && url.pathname === '/__liveshare/owner-authorize') {
      const challenge = url.searchParams.get('code_challenge') ?? ''
      const instanceKey = url.searchParams.get('instance') ?? ''
      const code = randomUUID()
      authorization = { code, challenge, instanceKey }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><html lang="en"><title>Relay fixture</title>
        <button type="button">Sign in as fixture owner</button>
        <script>
          const parameters = new URLSearchParams(location.search)
          const state = parameters.get('state')
          const origin = parameters.get('origin')
          document.querySelector('button').addEventListener('click', () => {
            opener.postMessage({ type: 'liveshare-auth-code', state, code: ${JSON.stringify(code)} }, origin)
          })
          addEventListener('message', event => {
            if (event.origin === origin && event.source === opener
              && event.data?.type === 'liveshare-auth-ack' && event.data.state === state) close()
          })
        </script></html>`)
      return
    }
    if (options.browserLogin === true && req.method === 'POST' && url.pathname === '/__liveshare/owner-credential') {
      let body = ''
      req.setEncoding('utf8')
      req.on('data', (chunk: string) => { body += chunk })
      req.on('end', () => {
        let exchange: { code?: unknown; code_verifier?: unknown; instanceKey?: unknown } | null
        try {
          exchange = JSON.parse(body) as typeof exchange
        } catch (_invalidJson) {
          res.writeHead(400, { 'content-type': 'application/json' })
          res.end('{"error":"invalid-json"}')
          return
        }
        if (authorization === undefined || exchange?.code !== authorization.code
          || exchange.instanceKey !== authorization.instanceKey
          || typeof exchange.code_verifier !== 'string'
          || createHash('sha256').update(exchange.code_verifier).digest('base64url') !== authorization.challenge) {
          res.writeHead(403, { 'content-type': 'application/json' })
          res.end('{"error":"invalid-code"}')
          return
        }
        authorization = undefined
        const payload = Buffer.from(JSON.stringify({
          displayName: 'Fixture owner', subjectId: 'fixture-owner', expiresAt: Date.now() + 60 * 60_000,
        })).toString('base64url')
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ credential: `${payload}.fixture-signature` }))
      })
      return
    }
    if (url.pathname === '/__liveshare/owner-credential') {
      const answer = (): void => {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ supported: options.supported ?? true }))
      }
      if (options.probeDelayMs === undefined) answer()
      else setTimeout(answer, options.probeDelayMs)
      return
    }
    if (req.method === 'DELETE' && url.pathname === '/__liveshare/share') {
      const shareId = url.searchParams.get('shareId')
      if (shareId !== null) deletions.push(shareId)
      res.writeHead(204).end()
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not-found"}')
  })
  const sockets = new WebSocketServer({ server })
  sockets.on('connection', (_socket, request) => {
    upgrades.push(new URL(request.url ?? '/', 'http://relay.local').searchParams)
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const { port } = server.address() as AddressInfo
  return {
    relayUrl: `http://127.0.0.1:${String(port)}`,
    upgrades,
    deletions,
    close: async () => {
      for (const client of sockets.clients) client.terminate()
      await new Promise<void>((resolve) => { sockets.close(() => { resolve() }) })
      await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
    },
  }
}

/**
 * Write an owner state file that already has a saved Relay address, and optionally stored shares.
 *
 * The saved address is the only one this build has, so a spec that used to pass one in the host
 * configuration writes what the Share dialog would have persisted instead.
 * @param file Owner state file path.
 * @param relayUrl Saved Relay base URL.
 * @param shares Stored share records, each read against the saved address.
 * @returns The same file path.
 */
export function writeOwnerState(
  file: string,
  relayUrl: string,
  shares: readonly Record<string, unknown>[] = [],
): string {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({
    relayUrl,
    shares: shares.map(share => ({ relay: relayUrl, ...share })),
  }, null, 2), { mode: 0o600 })
  return file
}

/**
 * Write one stored owner credential beside an owner state file.
 * @param ownerStateFile Owner state file the host configuration points at.
 * @param relay Relay base URL the credential is bound to.
 * @returns Credential file path the host loads by default.
 */
export function writeOwnerCredential(ownerStateFile: string, relay: string): string {
  const file = join(dirname(ownerStateFile), 'owner-credential.json')
  writeFileSync(file, JSON.stringify({
    relay,
    credential: 'fixture-payload.fixture-signature',
    expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    subjectId: 'owner',
  }, null, 2), { mode: 0o600 })
  return file
}
