/** Connect the existing LSP protocol to the exact Session projection. */
import { posix } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type { SessionFileReader } from '@alakai-harness/alakai-fs'
import { LspError } from '@alakai-harness/alakai-lsp'
import { canonicalizeWorkspace, LspInstance, readHostSource } from '@alakai-harness/alakai-lsp-stdio'
import { DEFAULT_LSP_TOOL_TIMEOUT_MS, DEFAULT_MAX_LOCATIONS, DEFAULT_MAX_RESULT_CHARS, registerLspTool } from '@alakai-harness/alakai-tool-lsp'
import type { LinuxSessionRuntime } from './strict-linux-runtime.ts'

const root = '/workspace'
const rootUri = pathToFileURL(root).href

function hostPath(path: string, authority: SessionWorkspaceAuthority): string {
  if (path === authority.root || path.startsWith(authority.root + '/')) return path
  if (path === root) return authority.root
  if (!path.startsWith(root + '/')) return path
  return authority.root + path.slice(root.length)
}

/**
 * Register TypeScript navigation over a managed subprocess without forwarding Host paths or secrets.
 * @param ctx - exact Agent context.
 * @param authority - verified placement.
 * @param files - scoped filesystem used for source snapshots and result checks.
 * @param runtime - native process factory.
 * @param argv - trusted LSP executable and arguments as seen inside the runtime image.
 * @param limits - process output and lifetime limits.
 * @returns The scoped LSP tool admission.
 */
export function registerLinuxLsp(
  ctx: Context, authority: SessionWorkspaceAuthority, files: SessionFileReader, runtime: LinuxSessionRuntime,
  argv: readonly [string, ...string[]], limits: { readonly timeoutMs: number; readonly maxOutputBytes: number },
): ReturnType<typeof registerLspTool> {
  return registerLspTool(ctx, { timeoutMs: DEFAULT_LSP_TOOL_TIMEOUT_MS,
    maxLocations: DEFAULT_MAX_LOCATIONS, maxResultChars: DEFAULT_MAX_RESULT_CHARS }, async (query, callerSignal) => {
    const signal = AbortSignal.any([authority.signal, callerSignal])
    await authority.verify(signal)
    const extension = posix.extname(query.filePath).toLowerCase()
    if (extension !== '.ts' && extension !== '.tsx') throw new LspError('The strict Linux server supports TypeScript.', 'LSP_UNAVAILABLE')
    const workspace = await canonicalizeWorkspace(files, authority.root, signal)
    const proposed = hostPath(query.filePath, authority)
    const target = await files.resolve(proposed, { signal })
    const source = await readHostSource(files, proposed, workspace, 4_000_000, signal)
    const virtualFile = posix.join(root, posix.relative(authority.root, target.displayPath))
    const process = await runtime.start({
      argv, cwd: root, readOnly: true, timeoutMs: limits.timeoutMs, maxOutputBytes: limits.maxOutputBytes,
    }, signal)
    const diagnostics: Buffer[] = []
    process.stderr.on('data', (chunk: Buffer) => diagnostics.push(chunk))
    try {
      await process.ready
      const instance = new LspInstance({
        command: argv[0], args: [...argv.slice(1)], cwd: root, workspaceUri: rootUri, env: {},
        configuration: null, initializationOptions: null, maxMessageBytes: limits.maxOutputBytes,
        maxStderrBytes: limits.maxOutputBytes, shutdownTimeoutMs: 5_000, killGraceMs: 2_000,
      }, () => ({
        stdin: process.stdin, stdout: process.stdout, stderr: undefined, control: undefined, done: process.done,
        collected: { stderr: { readFrom(offset) {
          const bytes = Buffer.concat(diagnostics)
          return { text: bytes.subarray(offset).toString('utf8'), nextOffset: bytes.byteLength, lossy: false }
        } } },
        terminate() { void process.close().catch(() => { /* the awaited disposal reports any teardown failure */ }) },
        async waitForExit() { await process.close(); return true },
      }))
      try {
        const result = await instance.query({ ...query, filePath: virtualFile, workspaceRoot: root,
          languageId: extension === '.tsx' ? 'typescriptreact' : 'typescript' }, {
          ...source, fileUrl: pathToFileURL(virtualFile).href,
        }, signal)
        await authority.verify(signal)
        if (result.kind !== 'locations') return result
        const locations = []
        for (const location of result.locations) {
          const path = fileURLToPath(location.uri)
          if (!path.startsWith(root + '/')) continue
          const selected = await files.resolve(authority.root + path.slice(root.length), { signal })
          if ((await files.stat(selected, signal))?.type === 'file') {
            locations.push({ ...location, uri: files.fileUrl(selected) })
          }
        }
        return { ...result, locations }
      } finally {
        await instance.dispose()
      }
    } finally {
      await process.close()
    }
  })
}
