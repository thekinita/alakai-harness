/** Model admission for first-party Windows Session MCP providers. */
import { realpath } from 'node:fs/promises'
import { win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client, type Transport } from '@modelcontextprotocol/client'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type { SessionFileReader } from '@alakai-harness/alakai-fs'
import { createMcpToolDefinition } from '@alakai-harness/alakai-mcp-client'
import type { ToolDefinition } from '@alakai-harness/alakai-tools'
import { openStrictMcpHttp } from './strict-mcp-http.ts'
import { strictMcpStdioRunner, type StrictMcpRuntimeGrant } from './strict-mcp-stdio.ts'
import {
  STRICT_MCP_DESCRIPTION, STRICT_MCP_PATH_LIMIT, STRICT_MCP_READ, STRICT_MCP_RESOURCE, strictMcpResourceUri,
} from './strict-mcp-server.ts'

type McpFileOperation = 'tool' | 'resource'

async function callRead(transport: Transport, operation: McpFileOperation, path: string, signal: AbortSignal, timeout: number) {
  const client = new Client({ name: 'alakai-strict-session', version: '1.0.0' })
  const options = { signal, timeout }
  try {
    await client.connect(transport, options)
    if (operation === 'resource') {
      const discovery = await client.listResourceTemplates(undefined, options)
      if (discovery.nextCursor !== undefined || discovery.resourceTemplates.length !== 1
        || discovery.resourceTemplates[0]?.uriTemplate !== STRICT_MCP_RESOURCE) {
        throw new Error('Unexpected strict MCP resource templates.')
      }
      const uri = strictMcpResourceUri(path)
      const { contents } = await client.readResource({ uri }, options)
      const [resource] = contents
      if (contents.length !== 1 || resource?.uri !== uri || resource.mimeType !== 'text/plain'
        || !('text' in resource) || typeof resource.text !== 'string') {
        throw new Error('The scoped MCP provider returned unsupported resource content.')
      }
      return { content: [{ type: 'text' as const, text: resource.text }] }
    }
    const discovery = await client.listTools(undefined, options)
    const [tool] = discovery.tools
    if (discovery.nextCursor !== undefined || discovery.tools.length !== 1 || tool?.name !== STRICT_MCP_READ) {
      throw new Error('Unexpected strict MCP provider capabilities.')
    }
    const result = await client.callTool({ name: tool.name, arguments: { path } }, { ...options, toolDefinition: tool })
    const [block] = result.content
    if (result.content.length !== 1 || block?.type !== 'text') throw new Error('The scoped MCP provider returned unsupported content.')
    return { content: [{ type: 'text' as const, text: block.text }], ...result.isError === true ? { isError: true } : {} }
  } finally {
    await client.close()
  }
}

function outsideDeniedVolume(root: string, path: string, volumes: readonly string[]): boolean {
  const relative = win32.relative(root, path)
  return (win32.isAbsolute(relative) || relative === '..' || relative.startsWith('..\\'))
    && volumes.some(drive => win32.relative(drive, win32.parse(path).root) === '')
}

/**
 * Admit verified stdio and Streamable HTTP text reads in the exact Agent scope.
 * @param ctx - The unpublished Agent's tool and filesystem services.
 * @param agent - Exact Agent permitted to reach the endpoints.
 * @param authority - Verified placement and revocation signal.
 * @param reader - The installed Session file reader.
 * @param grant - Trusted Windows runtime files and execution limits.
 * @returns The exact definitions eligible for Session tool admission.
 */
export async function registerStrictMcp(
  ctx: Context, agent: Agent, authority: SessionWorkspaceAuthority, reader: SessionFileReader, grant: StrictMcpRuntimeGrant,
): Promise<readonly ToolDefinition[]> {
  const workerUrl = new URL(import.meta.url.endsWith('.ts') ? '../lib/strict-mcp-worker.cjs' : './strict-mcp-worker.cjs', import.meta.url)
  const worker = await realpath(fileURLToPath(workerUrl))
  if (!outsideDeniedVolume(authority.root, worker, grant.deniedPaths)) {
    throw new Error('Strict MCP requires an immutable worker on a denied volume outside the Session.')
  }
  const runStdio = strictMcpStdioRunner(ctx, authority, grant)
  const readStdio = (operation: McpFileOperation, path: string, signal: AbortSignal): Promise<string> =>
    runStdio([worker, path, String(grant.maxReadBytes)], [worker], signal, async (transport, active) => {
      const result = await callRead(transport, operation, path, active, grant.timeoutMs)
      const text = result.content[0]?.text
      if (result.isError === true || text === undefined) throw new Error('The native MCP provider refused this file.')
      return text
    })
  return (['tool', 'resource'] as const).flatMap(operation => {
    // Keep the exact file pinned until the worker serving this MCP method has quiesced.
    const owner = {}
    ctx.fs.bindSessionReader(owner, { ...authority, readPinnedText: (path, signal) => readStdio(operation, path, signal) })
    const stdioReader = ctx.fs.sessionReader(owner)
    if (stdioReader === undefined) throw new Error('No verified MCP stdio reader.')
    return (['stdio', 'http'] as const).map(kind => {
      const rawName = operation === 'tool' ? STRICT_MCP_READ : 'read_text_resource'
      const definition = createMcpToolDefinition(ctx, {
        name: `mcp__session_${kind}__${rawName}`,
        rawName,
        description: operation === 'tool' ? `${STRICT_MCP_DESCRIPTION} Uses the ${kind} MCP transport.`
          : `Read a UTF-8 Project file as an MCP resource over ${kind}.`,
        inputSchema: {
          type: 'object', properties: { path: { type: 'string', minLength: 1, maxLength: STRICT_MCP_PATH_LIMIT } },
          required: ['path'], additionalProperties: false,
        },
        async call(args, execution) {
          if (execution.agent !== agent || typeof args.path !== 'string') throw new Error('MCP requires the exact Session and a text file path.')
          const signal = AbortSignal.any([authority.signal, execution.signal, AbortSignal.timeout(grant.timeoutMs)])
          await authority.verify(signal)
          if (kind === 'stdio') {
            const target = await stdioReader.resolve(args.path, { signal })
            return { content: [{ type: 'text', text: await stdioReader.readText(target, signal) }] }
          }
          const endpoint = await openStrictMcpHttp(authority, reader, signal)
          try {
            const response = await callRead(endpoint.transport, operation, args.path, signal, grant.timeoutMs)
            await authority.verify(signal)
            return response
          } finally {
            await endpoint.close()
          }
        },
      })
      const tool: ToolDefinition = { ...definition, isConcurrencySafe: () => true }
      ctx.tools.register(tool)
      return tool
    })
  })
}
