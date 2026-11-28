/** Session-bound Windows TypeScript language server over native MXC pipes. */
import type { Context } from '@deepseek-ai/cordis'
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { win32 } from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { inspect } from 'node:util'
import z from '@deepseek-ai/schemastery'
import type { SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type { SessionFileReader } from '@alakai-harness/alakai-fs'
import { resolveAlakaiHome } from '@alakai-harness/alakai-home-paths'
import { LspError } from '@alakai-harness/alakai-lsp'
import { canonicalizeWorkspace, LspInstance, readHostSource } from '@alakai-harness/alakai-lsp-stdio'
import type { WindowsProcessContainerRequest } from '@alakai-harness/alakai-sandbox'
import { DEFAULT_LSP_TOOL_TIMEOUT_MS, DEFAULT_MAX_LOCATIONS, DEFAULT_MAX_RESULT_CHARS, registerLspTool } from '@alakai-harness/alakai-tool-lsp'

/** Administrator-installed TypeScript language server and its private execution limits. */
export interface WindowsTypeScriptLspConfig {
  /** Absolute directory containing the trusted native TypeScript distribution. */
  runtimeDirectory: string
  /** Absolute TypeScript executable inside runtimeDirectory, supporting --lsp --stdio. */
  executable: string
  /** Maximum native workload lifetime in milliseconds. */
  timeoutMs: number
  /** Maximum captured bytes across both native output pipes per workload. */
  maxOutputBytes: number
}

/** Strict TypeScript server settings. */
export const windowsTypeScriptLspConfig: z<WindowsTypeScriptLspConfig> = z.object({
  runtimeDirectory: z.string().required(), executable: z.string().required(),
  timeoutMs: z.number().min(1).max(2_147_483_647).step(1).required(),
  maxOutputBytes: z.number().min(1).step(1).required(),
})

function contains(root: string, path: string): boolean {
  const relative = win32.relative(root, path)
  return relative === '' || (!win32.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..\\'))
}

function startTransport(
  ctx: Context, request: WindowsProcessContainerRequest, signal: AbortSignal, stderrLimit: number,
) {
  const stdin = new PassThrough()
  const nativeInput = new PassThrough()
  const stdout = new PassThrough()
  stdin.pipe(nativeInput)
  const stopped = new AbortController()
  const nativeSignal = AbortSignal.any([signal, stopped.signal])
  let tail = Buffer.alloc(0)
  let bytes = 0
  let cleanupFailure: AggregateError | undefined
  const done = ctx.sandbox.runWindowsProcessContainer({ ...request, io: {
    input: nativeInput,
    onOutput(stream, chunk) {
      if (stream === 'stdout') { stdout.write(chunk); return }
      bytes += chunk.byteLength
      const appended = Buffer.concat([tail, chunk])
      tail = Buffer.from(appended.subarray(Math.max(0, appended.byteLength - stderrLimit)))
    },
  } }, nativeSignal).then(result => {
    if (result.timedOut) throw new Error('The MXC language server exceeded its lifetime.')
    return { exitCode: result.exitCode, signal: null }
  }).catch((error: unknown) => {
    if (error instanceof AggregateError) {
      cleanupFailure = error
      console.warn('alakai web: could not confirm MXC language server cleanup', inspect(error, { depth: 3 }))
    }
    throw error
  }).finally(() => {
    stdin.unpipe(nativeInput)
    stdin.destroy()
    nativeInput.destroy()
    stdout.end()
  })
  const settled = done.then(() => undefined, () => undefined)
  return {
    stdin, stdout, stderr: undefined, control: undefined, done,
    collected: { stderr: { readFrom(offset: number) {
      const first = bytes - tail.byteLength
      return { text: tail.subarray(Math.max(0, offset - first)).toString('utf8'), nextOffset: bytes, lossy: offset < first }
    } } },
    terminate() { stopped.abort() },
    async waitForExit(): Promise<boolean> {
      await settled
      if (cleanupFailure !== undefined) throw cleanupFailure
      return true
    },
  }
}

/**
 * Admit a TypeScript tool with a fresh confined language server per call.
 * @param ctx - Agent context owning tools, prompt sections, and native sandbox.
 * @param authority - current strict Session scope.
 * @param reader - the filesystem reader already bound to that Session.
 * @param config - trusted server paths and workload limits.
 * @param runtimeFiles - validated supplemental Windows runtime files.
 * @param deniedPaths - explicit Windows volume denials.
 * @param systemRoot - Host's Windows system directory.
 * @returns exact registration for Session tool admission.
 */
export async function registerWindowsTypeScriptLsp(
  ctx: Context, authority: SessionWorkspaceAuthority, reader: SessionFileReader, config: WindowsTypeScriptLspConfig,
  runtimeFiles: readonly string[], deniedPaths: readonly string[], systemRoot: string,
): Promise<ReturnType<typeof registerLspTool>> {
  if ([config.runtimeDirectory, config.executable].some(path => !/^[a-z]:\\/iu.test(path))) {
    throw new Error('The MXC TypeScript server requires absolute local runtime paths.')
  }
  const [runtime, executable, home, temp] = await Promise.all([
    realpath(config.runtimeDirectory), realpath(config.executable), realpath(resolveAlakaiHome()), realpath(tmpdir()),
  ])
  if (!(await stat(runtime)).isDirectory()
    || !(await stat(executable)).isFile() || win32.extname(executable).toLowerCase() !== '.exe'
    || !contains(runtime, executable)
    || contains(runtime, authority.root) || contains(authority.root, runtime)
    || contains(runtime, home) || contains(home, runtime) || contains(authority.root, temp)
    || !deniedPaths.some(volume => win32.relative(volume, win32.parse(runtime).root) === '')) {
    throw new Error('The MXC TypeScript server requires a trusted distribution outside the Session on a denied volume.')
  }

  const workspace = await canonicalizeWorkspace(reader, authority.root, authority.signal)
  let cleanupFailure: AggregateError | undefined
  return registerLspTool(ctx, { timeoutMs: DEFAULT_LSP_TOOL_TIMEOUT_MS,
    maxLocations: DEFAULT_MAX_LOCATIONS, maxResultChars: DEFAULT_MAX_RESULT_CHARS }, async (query, callerSignal) => {
    if (cleanupFailure !== undefined) throw new LspError('The previous language server could not be cleaned up.', 'LSP_UNAVAILABLE')
    const operation = AbortSignal.any([authority.signal, callerSignal])
    await authority.verify(operation)
    const extension = win32.extname(query.filePath).toLowerCase()
    if (extension !== '.ts' && extension !== '.tsx') throw new LspError('The strict language server supports TypeScript sources.', 'LSP_UNAVAILABLE')
    const source = await readHostSource(reader, query.filePath, workspace, 4_000_000, operation)
    const temporary = await mkdtemp(win32.join(temp, 'alakai-mxc-lsp-'))
    const args = ['--lsp', '--stdio']
    const request: WindowsProcessContainerRequest = {
      argv: [executable, ...args], authority, checkSessionProcessScope: true,
      readonlyPaths: [authority.root, runtime, ...runtimeFiles], writablePaths: [temporary], deniedPaths, enumeratePaths: [],
      environment: { SystemRoot: systemRoot, WINDIR: systemRoot, TEMP: temporary, TMP: temporary,
        USERPROFILE: temporary, LOCALAPPDATA: temporary, APPDATA: temporary },
      timeoutMs: config.timeoutMs, maxOutputBytes: config.maxOutputBytes,
    }
    try {
      const instance = new LspInstance({
        command: executable, args, cwd: workspace.canonicalPath, workspaceUri: workspace.fileUrl, env: {},
        configuration: null, initializationOptions: null,
        maxMessageBytes: config.maxOutputBytes, maxStderrBytes: config.maxOutputBytes,
        shutdownTimeoutMs: 5_000, killGraceMs: 2_000,
      }, () => startTransport(ctx, request, operation, config.maxOutputBytes))
      try {
        let result = await instance.query({ ...query, workspaceRoot: workspace.canonicalPath,
          languageId: extension === '.tsx' ? 'typescriptreact' : 'typescript' }, source, operation)
        if (result.kind === 'locations') {
          const drive = workspace.canonicalPath.slice(0, 2)
          const locations = []
          for (const location of result.locations) {
            const path = fileURLToPath(location.uri)
            if (path.slice(0, 2).toUpperCase() !== drive.toUpperCase()) {
              throw new LspError('The language server returned a location outside the verified Session volume.', 'LSP_UNAVAILABLE')
            }
            // TypeScript lowercases the drive in file URIs. Preserve the case of all directory names.
            const target = await reader.resolve(drive + path.slice(2), { signal: operation })
            if (!reader.contains(workspace.target, target) || (await reader.stat(target, operation))?.type !== 'file') {
              throw new LspError('The language server returned a location outside the verified Session files.', 'LSP_UNAVAILABLE')
            }
            locations.push({ ...location, uri: reader.fileUrl(target) })
          }
          result = { ...result, locations }
        }
        await authority.verify(operation)
        return result
      } finally {
        await instance.dispose().catch((error: unknown) => {
          cleanupFailure = new AggregateError([error], 'MXC language server cleanup could not be confirmed.')
          throw cleanupFailure
        })
      }
    } finally {
      if (cleanupFailure === undefined) await rm(temporary, { recursive: true, force: true })
    }
  })
}
