/** Admission of a Host-approved external Filesystem MCP server. */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { win32 } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type {} from '@alakai-harness/alakai-fs'
import { createMcpToolDefinition } from '@alakai-harness/alakai-mcp-client'
import type { ToolDefinition } from '@alakai-harness/alakai-tools'
import { pinWindowsFileEntry } from '@alakai-harness/alakai-win32-process'
import { z } from 'zod'
import { STRICT_MCP_PATH_LIMIT, STRICT_MCP_READ } from './strict-mcp-server.ts'
import { readExternalMcpText } from './strict-mcp-peer.ts'
import { runStrictMcpProcess, strictMcpStdioRunner, type StrictMcpRuntimeGrant } from './strict-mcp-stdio.ts'

/** Approved, self-contained external MCP runtime files supplied by the Host operator. */
export interface ExternalFilesystemMcpConfig {
  /** Absolute path to the bundled Filesystem MCP entry point, with a .mjs extension. */
  entryPoint: string
  /** Hexadecimal SHA-256 of the approved entry point. */
  sha256: string
  /** Hexadecimal SHA-256 of the upstream package.json next to the entry point. */
  manifestSha256: string
  /** Streamable HTTP on an MXC-local pipe, or stdio when omitted. */
  transport?: 'stdio' | 'http'
}

const manifestSchema = z.object({
  name: z.literal('@modelcontextprotocol/server-filesystem'),
  version: z.string().min(1),
})
const httpResultSchema = z.object({ text: z.string() })

// Invoke the bundle's exported CLI from its pinned path. Its bin guard resolves
// ancestors of the entry point, which are outside the MXC read policy.
const startFilesystemMcp = `
  import { pathToFileURL } from 'node:url';
  const [entryPoint, ...args] = process.argv.slice(2);
  const { main } = await import(pathToFileURL(entryPoint).href);
  await main(args);
`

/** Validate the configured native adapter at Host load.
 * @param config - Operator-selected external files and recorded hashes.
 */
export function validateExternalFilesystemMcp(config: ExternalFilesystemMcpConfig): void {
  if (!/^[a-z]:\\[^:]+\.mjs$/iu.test(config.entryPoint) || config.entryPoint !== win32.normalize(config.entryPoint)
    || ![config.sha256, config.manifestSha256].every(hash => /^[\da-f]{64}$/iu.test(hash))) {
    throw new Error('External Filesystem MCP requires an absolute .mjs entry point and two SHA-256 digests.')
  }
}

async function fileDigest(path: string, signal: AbortSignal): Promise<string> {
  const digest = createHash('sha256')
  for await (const part of createReadStream(path, { signal })) digest.update(part)
  return digest.digest('hex')
}

async function withApprovedProgram<T>(
  config: ExternalFilesystemMcpConfig, authority: SessionWorkspaceAuthority, deniedRoots: readonly string[],
  signal: AbortSignal, use: (files: readonly string[], version: string) => Promise<T>,
): Promise<T> {
  const { entryPoint } = config
  const directory = win32.dirname(entryPoint)
  const manifest = win32.join(directory, 'package.json')
  const volume = win32.parse(directory).root
  const relative = win32.relative(authority.root, directory)
  const outsideSession = win32.isAbsolute(relative) || relative === '..' || relative.startsWith('..\\')
  if (!outsideSession || directory === volume || !deniedRoots.some(root => win32.relative(root, volume) === '')) {
    throw new Error('External Filesystem MCP runtime files must be outside the Session on a denied volume.')
  }
  const releases: (() => void)[] = []
  const pin = (path: string, folder: boolean): void => {
    const release = pinWindowsFileEntry(path, folder)
    if (release === undefined) throw new Error('An external Filesystem MCP runtime file is missing.')
    releases.unshift(release)
  }
  try {
    let parent = volume
    for (const segment of directory.slice(volume.length).split('\\')) {
      parent = win32.join(parent, segment)
      pin(parent, true)
    }
    pin(entryPoint, false)
    pin(manifest, false)
    if ((await stat(manifest)).size > 16_384 || await fileDigest(entryPoint, signal) !== config.sha256.toLowerCase()
      || await fileDigest(manifest, signal) !== config.manifestSha256.toLowerCase()) {
      throw new Error('The approved external Filesystem MCP files could not be verified.')
    }
    const { version } = manifestSchema.parse(JSON.parse(await readFile(manifest, { encoding: 'utf8', signal })))
    await authority.verify(signal)
    return await use([entryPoint, manifest], version)
  } finally {
    const errors: unknown[] = []
    for (const release of releases) {
      try { release() } catch (error: unknown) { errors.push(error) }
    }
    if (errors.length > 0) throw new AggregateError(errors, 'External Filesystem MCP file leases could not be released.')
  }
}

async function prepareHttpReader(ctx: Context, authority: SessionWorkspaceAuthority, grant: StrictMcpRuntimeGrant, entryPoint: string) {
  const workerName = 'strict-external-mcp-http-worker.cjs'
  const worker = await realpath(fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? `../lib/${workerName}` : workerName, import.meta.url)))
  const relative = win32.relative(authority.root, worker)
  if (!(win32.isAbsolute(relative) || relative.startsWith('..\\'))
    || !grant.deniedPaths.some(volume => win32.relative(volume, win32.parse(worker).root) === '')) {
    throw new Error('External MCP HTTP requires a trusted worker outside the Session on a denied volume.')
  }
  let uncertain: AggregateError | undefined
  return async (files: readonly string[], version: string, path: string, signal: AbortSignal): Promise<string> => {
    if (uncertain !== undefined) throw uncertain
    const chunks: Buffer[] = []
    try {
      const result = await runStrictMcpProcess(ctx, authority, grant,
        [worker, entryPoint, version, path, String(grant.timeoutMs)], [worker, ...files], {
          input: Readable.from([]), isolateNativePipes: true,
          onOutput(stream, bytes) { if (stream === 'stdout') chunks.push(Buffer.from(bytes)) },
        }, signal)
      if (result.exitCode !== 0 || result.timedOut) {
        throw new Error('The native external HTTP MCP read did not complete.')
      }
      const { text } = httpResultSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      if (Buffer.byteLength(text, 'utf8') > grant.maxReadBytes) {
        throw new Error('The native external HTTP MCP read exceeded its byte limit.')
      }
      await authority.verify(signal)
      return text
    } catch (error: unknown) {
      if (error instanceof AggregateError) uncertain = error
      throw error
    }
  }
}

/**
 * Admit only a path-pinned text read from the official Filesystem MCP provider.
 * @param ctx - Unpublished Agent tool scope.
 * @param agent - Exact Agent that may invoke the provider.
 * @param authority - Verified placement and revocation lifetime.
 * @param grant - Native runtime, denied volumes and bounds.
 * @param config - Approved external provider files.
 * @returns The one definition allowed to enter Session tool admission.
 */
export async function registerStrictExternalFilesystemMcp(
  ctx: Context, agent: Agent, authority: SessionWorkspaceAuthority, grant: StrictMcpRuntimeGrant, config: ExternalFilesystemMcpConfig,
): Promise<ToolDefinition> {
  await withApprovedProgram(config, authority, grant.deniedPaths, authority.signal, async () => {})
  const runStdio = strictMcpStdioRunner(ctx, authority, grant)
  const runHttp = config.transport === 'http' ? await prepareHttpReader(ctx, authority, grant, config.entryPoint) : undefined
  const owner = {}
  ctx.fs.bindSessionReader(owner, {
    ...authority,
    async readPinnedText(path, signal) {
      const info = await stat(path)
      if (!info.isFile() || info.size > grant.maxReadBytes) {
        throw new Error('The external MCP text read requires a file within the configured byte limit.')
      }
      return withApprovedProgram(config, authority, grant.deniedPaths, signal, (files, version) => runHttp !== undefined
        ? runHttp(files, version, path, signal)
        : runStdio(['--input-type=module', '--eval', startFilesystemMcp, '--', 'filesystem-mcp', config.entryPoint,
          '--read-only', '--confine-roots', '--', authority.root], files, signal,
        (transport, active) => readExternalMcpText(transport, version, path, active, grant.timeoutMs)))
    },
  })
  const reader = ctx.fs.sessionReader(owner)
  if (reader === undefined) throw new Error('No verified external Filesystem MCP Session reader.')
  const definition = createMcpToolDefinition(ctx, {
    name: runHttp === undefined ? 'mcp__session_external__read_text_file' : 'mcp__session_external_http__read_text_file',
    rawName: STRICT_MCP_READ,
    description: 'Read a UTF-8 file in the verified Session directory through Filesystem MCP.',
    inputSchema: {
      type: 'object', properties: { path: { type: 'string', minLength: 1, maxLength: STRICT_MCP_PATH_LIMIT } },
      required: ['path'], additionalProperties: false,
    },
    async call(args, execution) {
      if (execution.agent !== agent || typeof args.path !== 'string') throw new Error('MCP requires the exact Session and a text file path.')
      const signal = AbortSignal.any([authority.signal, execution.signal, AbortSignal.timeout(grant.timeoutMs)])
      const target = await reader.resolve(args.path, { signal })
      return { content: [{ type: 'text', text: await reader.readText(target, signal) }] }
    },
  })
  const tool: ToolDefinition = { ...definition, isConcurrencySafe: () => true }
  ctx.tools.register(tool)
  return tool
}
