/** A pinned Streamable HTTP MCP mirror for one verified Windows Session root. */
import { X509Certificate } from 'node:crypto'
import { win32 } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type { SessionFileReader } from '@alakai-harness/alakai-fs'
import { createMcpToolDefinition } from '@alakai-harness/alakai-mcp-client'
import type { ToolDefinition } from '@alakai-harness/alakai-tools'
import { STRICT_MCP_PATH_LIMIT, STRICT_MCP_READ } from './strict-mcp-server.ts'

/** Host operator binding from one canonical root to one stateless read-only mirror. */
export interface StrictRemoteMcpConfig {
  /** Exact canonical Windows Project or Workspace root. */
  root: string
  /** HTTPS Streamable HTTP MCP endpoint for this mirror. */
  endpoint: string
  /** PEM leaf certificate expected at the configured endpoint. */
  certificate: string
}

interface RemoteMirror {
  readonly root: string
  readonly endpoint: URL
  readonly certificate: X509Certificate
}

const pathSchema = {
  type: 'object' as const,
  properties: { path: { type: 'string', minLength: 1, maxLength: STRICT_MCP_PATH_LIMIT } },
  required: ['path'], additionalProperties: false,
}

/** Parse the operator-owned binding before any Session is activated.
 * @param config - The canonical root and pinned mirror identity.
 * @returns The root, URL and validated TLS certificate.
 */
export function resolveStrictRemoteMcp(config: StrictRemoteMcpConfig): RemoteMirror {
  const endpoint = new URL(config.endpoint)
  if (!/^[a-z]:\\.+/iu.test(config.root) || config.root !== win32.normalize(config.root)
    || endpoint.protocol !== 'https:' || endpoint.username !== '' || endpoint.password !== ''
    || endpoint.hash !== '' || endpoint.search !== '' || endpoint.pathname === '/') {
    throw new Error('Strict remote MCP requires a canonical Windows root and a dedicated HTTPS endpoint.')
  }
  const certificate = new X509Certificate(config.certificate)
  return { root: config.root, endpoint, certificate }
}

async function readMirror(
  mirror: RemoteMirror, authority: SessionWorkspaceAuthority, path: string, callSignal: AbortSignal,
  limits: { timeoutMs: number; maxReadBytes: number },
): Promise<string> {
  const [{ checkServerIdentity }, { Agent: HttpAgent, Dispatcher1Wrapper }] = await Promise.all([
    import('node:tls'),
    import('undici'),
  ])
  callSignal.throwIfAborted()
  const dispatcher = new HttpAgent({
    connect: {
      ca: mirror.certificate.toString(),
      allowPartialTrustChain: true,
      rejectUnauthorized: true,
      checkServerIdentity(host, peer) {
        if (peer.fingerprint256 !== mirror.certificate.fingerprint256) return new Error('Strict remote MCP TLS pin mismatch.')
        return checkServerIdentity(host, peer)
      },
    },
    // JSON strings can expand each UTF-8 byte to a six-byte escape.
    maxResponseSize: limits.maxReadBytes * 6 + 4096,
  })
  const direct = new Dispatcher1Wrapper(dispatcher)
  const client = new Client({ name: 'alakai-strict-session', version: '1.0.0' })
  const closed = new AbortController()
  const signal = AbortSignal.any([callSignal, closed.signal])
  const options = { signal, timeout: limits.timeoutMs }
  // A silent peer may never reach another request or result checkpoint.
  const placement = (async () => {
    while (!signal.aborted) {
      await delay(1000, undefined, { signal })
      await authority.verify(signal)
    }
  })().catch((error: unknown) => closed.abort(error))
  try {
    await client.connect(new StreamableHTTPClientTransport(mirror.endpoint, {
      requestInit: { headers: { 'accept-encoding': 'identity' }, redirect: 'error' },
      async fetch(input, init) {
        if (String(input) !== mirror.endpoint.href) throw new Error('Strict remote MCP endpoint mismatch.')
        // The SDK probes for an optional SSE listener after initialization.
        if (init?.method === 'GET') return new Response(null, { status: 405 })
        if (init?.method !== 'POST') {
          throw new Error('Strict remote MCP requires a stateless HTTPS endpoint.')
        }
        await authority.verify(signal)
        const active = init.signal == null ? signal : AbortSignal.any([init.signal, signal])
        const request = { ...init, dispatcher: direct, signal: active }
        const response = await fetch(input, request)
        const encoding = response.headers.get('content-encoding')
        const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
        if (response.headers.has('mcp-session-id') || (encoding !== null && encoding !== 'identity')
          || (response.status !== 202 && contentType !== 'application/json')) {
          await response.body?.cancel()
          throw new Error('Strict remote MCP requires stateless JSON responses.')
        }
        if (response.status === 202) {
          await response.body?.cancel()
          return new Response(null, { status: 202 })
        }
        return response
      },
    }), options)
    const peer = client.getServerVersion()
    if (peer?.name !== 'alakai-scoped-filesystem' || peer.version !== '1.0.0') {
      throw new Error('Strict remote MCP mirror protocol mismatch.')
    }
    const result = await client.callTool({ name: STRICT_MCP_READ, arguments: { path } }, {
      ...options, toolDefinition: { name: STRICT_MCP_READ, inputSchema: pathSchema },
    })
    const [block] = result.content
    if (result.isError === true || result.content.length !== 1 || block?.type !== 'text') {
      throw new Error('Strict remote MCP mirror refused the read.')
    }
    return block.text
  } finally {
    closed.abort()
    try { await client.close() } finally { await Promise.all([dispatcher.destroy(), placement]) }
  }
}

/** Admit only a verified read from the mirror configured for this exact Session root.
 * @param ctx - Unpublished Agent tool scope.
 * @param agent - Agent allowed to use the binding.
 * @param authority - Placement verification and revocation signal.
 * @param reader - Session reader backed by MXC.
 * @param mirror - The Host operator's verified configuration.
 * @param limits - File size and deadline from the Windows reader configuration.
 * @returns A single read definition for the matching placement, or no definitions.
 */
export function registerStrictRemoteMcp(
  ctx: Context, agent: Agent, authority: SessionWorkspaceAuthority, reader: SessionFileReader, mirror: RemoteMirror,
  limits: { timeoutMs: number; maxReadBytes: number },
): readonly ToolDefinition[] {
  if (win32.relative(mirror.root, authority.root) !== '') return []
  const definition = createMcpToolDefinition(ctx, {
    name: 'mcp__session_remote_http__read_text_file', rawName: STRICT_MCP_READ, inputSchema: pathSchema,
    description: 'Read a UTF-8 file from the Session’s HTTPS MCP mirror. The file must match the verified local copy.',
    async call(args, execution) {
      if (execution.agent !== agent || typeof args.path !== 'string' || args.path.length === 0 || args.path.length > STRICT_MCP_PATH_LIMIT) {
        throw new Error('Strict remote MCP requires the exact Session and a text file path.')
      }
      const signal = AbortSignal.any([authority.signal, execution.signal, AbortSignal.timeout(limits.timeoutMs)])
      const target = await reader.resolve(args.path, { signal })
      const path = win32.relative(authority.root, reader.processPath(target)).split('\\').join('/')
      const expected = await reader.readText(target, signal)
      let received: string
      try {
        received = await readMirror(mirror, authority, path, signal, limits)
      } catch {
        signal.throwIfAborted()
        // Provider frames and HTTP errors can contain data outside the Session.
        throw new Error('Strict remote MCP could not verify the configured mirror read.')
      }
      await authority.verify(signal)
      signal.throwIfAborted()
      if (received !== expected) throw new Error('Strict remote MCP text did not match the verified Session file.')
      return { content: [{ type: 'text', text: expected }] }
    },
  })
  const tool = { ...definition, isConcurrencySafe: () => true }
  ctx.tools.register(tool)
  return [tool]
}
