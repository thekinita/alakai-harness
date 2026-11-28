/** Validate the approved Filesystem MCP peer and its single permitted read. */
import { Client, type Transport } from '@modelcontextprotocol/client'
import { STRICT_MCP_READ } from './strict-mcp-server.ts'

/**
 * Negotiate with Filesystem MCP and return its bounded operation's text block.
 * @param transport - Owned connection to the approved provider.
 * @param version - Version from the pinned package manifest.
 * @param path - Host-pinned absolute path.
 * @param signal - Cancellation covering Session revocation.
 * @param timeout - Per-request MCP deadline in milliseconds.
 * @returns The result of the provider's read_text_file operation.
 */
export async function readExternalMcpText(
  transport: Transport, version: string, path: string, signal: AbortSignal, timeout: number,
): Promise<string> {
  const client = new Client({ name: 'alakai-strict-session', version: '1.0.0' })
  const options = { signal, timeout }
  try {
    await client.connect(transport, options)
    const peer = client.getServerVersion()
    if (peer?.name !== 'secure-filesystem-server' || peer.version !== version) {
      throw new Error('The external Filesystem MCP peer does not match the approved package.')
    }
    const { tools } = await client.listTools(undefined, options)
    const tool = tools.find(candidate => candidate.name === STRICT_MCP_READ)
    if (tool === undefined || tool.annotations?.readOnlyHint !== true || tool.annotations.openWorldHint !== false) {
      throw new Error('The external Filesystem MCP peer did not advertise the approved read.')
    }
    const result = await client.callTool({ name: tool.name, arguments: { path } }, { ...options, toolDefinition: tool })
    const [block] = result.content
    if (result.isError === true || result.content.length !== 1 || block?.type !== 'text') {
      throw new Error('The external Filesystem MCP provider refused this text file.')
    }
    return block.text
  } finally {
    await client.close()
  }
}
