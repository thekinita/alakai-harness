/** Fixed text-file MCP interface shared by the strict Web transports. */
import { McpServer, ResourceNotFoundError, ResourceTemplate } from '@modelcontextprotocol/server'
import { z } from 'zod'

/** Stable wire identity for the scoped text read. */
export const STRICT_MCP_READ = 'read_text_file'

/** Stable description used in tool discovery and model admission. */
export const STRICT_MCP_DESCRIPTION = 'Read a UTF-8 text file in the verified Session directory.'

/** Maximum path length accepted by the scoped server and client. */
export const STRICT_MCP_PATH_LIMIT = 4096

/** URI template for a single path supplied by the caller, with no resource enumeration. */
export const STRICT_MCP_RESOURCE = 'alakai-session://file/{key}'

/** Encode one path into a single canonical resource URI segment.
 * @param path - Path submitted for Session verification.
 * @returns The corresponding MCP resource URI.
 */
export function strictMcpResourceUri(path: string): string {
  return `alakai-session://file/${Buffer.from(path, 'utf8').toString('base64url')}`
}

/**
 * Create a text-only MCP provider whose caller owns the verified read.
 * @param read - Read one file under the provider's access and lifetime checks.
 * @returns A fresh server instance for one MCP transport.
 */
export function createStrictMcpServer(read: (path: string, signal: AbortSignal) => Promise<string>): McpServer {
  const server = new McpServer({ name: 'alakai-session-files', version: '1.0.0' }, { capabilities: { tools: {}, resources: {} } })
  server.registerTool(STRICT_MCP_READ, {
    description: STRICT_MCP_DESCRIPTION,
    inputSchema: z.object({ path: z.string().min(1).max(STRICT_MCP_PATH_LIMIT) }).strict(),
  }, async ({ path }, { mcpReq: { signal } }) => {
    try {
      return { content: [{ type: 'text', text: await read(path, signal) }] }
    } catch (error: unknown) {
      signal.throwIfAborted()
      return { isError: true, content: [{ type: 'text', text: 'The verified Session filesystem cannot read this text file.' }] }
    }
  })
  server.registerResource('session-file', new ResourceTemplate(STRICT_MCP_RESOURCE, { list: undefined }), {
    description: STRICT_MCP_DESCRIPTION, mimeType: 'text/plain',
  }, async (uri, { key }, { mcpReq: { signal } }) => {
    if (typeof key !== 'string' || key.length > STRICT_MCP_PATH_LIMIT * 4) {
      throw new ResourceNotFoundError('The Session resource is unavailable.')
    }
    const path = Buffer.from(key, 'base64url').toString('utf8')
    if (path.length === 0 || path.length > STRICT_MCP_PATH_LIMIT || strictMcpResourceUri(path) !== uri.href) {
      throw new ResourceNotFoundError('The Session resource is unavailable.')
    }
    try {
      return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: await read(path, signal) }] }
    } catch (error: unknown) {
      signal.throwIfAborted()
      throw new ResourceNotFoundError('The Session resource is unavailable.')
    }
  })
  return server
}
