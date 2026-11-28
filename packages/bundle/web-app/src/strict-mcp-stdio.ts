/** Native stdio lifecycle for Session-owned MCP processes. */
import { PassThrough } from 'node:stream'
import type { Transport } from '@modelcontextprotocol/client'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type { WindowsProcessContainerRequest } from '@alakai-harness/alakai-sandbox'

/** Host-owned Node runtime and per-read limits for native MCP. */
export interface StrictMcpRuntimeGrant {
  executable: string
  runtimeFiles: readonly string[]
  deniedPaths: readonly string[]
  systemRoot: string
  timeoutMs: number
  maxReadBytes: number
}

/**
 * Start an isolated native MCP workload using the Session's read-only policy.
 * @param ctx - Host sandbox service.
 * @param authority - Verified Session placement.
 * @param grant - Trusted runtime and limits.
 * @param args - Host-selected Node arguments.
 * @param programFiles - Approved program files outside the Session.
 * @param io - Host-owned native pipes.
 * @param signal - Operation cancellation.
 * @returns Native exit receipt after the sandbox provider settles.
 */
export function runStrictMcpProcess(
  ctx: Context, authority: SessionWorkspaceAuthority, grant: StrictMcpRuntimeGrant,
  args: readonly string[], programFiles: readonly string[], io: NonNullable<WindowsProcessContainerRequest['io']>, signal: AbortSignal,
): ReturnType<Context['sandbox']['runWindowsProcessContainer']> {
  return ctx.sandbox.runWindowsProcessContainer({
    argv: [grant.executable, '--preserve-symlinks', '--preserve-symlinks-main', ...args],
    authority, checkSessionProcessScope: true,
    readonlyPaths: [authority.root, grant.executable, ...programFiles, ...grant.runtimeFiles], writablePaths: [],
    deniedPaths: grant.deniedPaths, enumeratePaths: [],
    environment: { SystemRoot: grant.systemRoot, WINDIR: grant.systemRoot, LOCALAPPDATA: authority.root },
    timeoutMs: grant.timeoutMs, maxOutputBytes: 16_384 + grant.maxReadBytes * 6,
    io,
  }, signal)
}

/**
 * Own each confined MCP process through pipe shutdown and native cleanup.
 * @param ctx - Host sandbox service.
 * @param authority - Verified Session placement.
 * @param grant - Trusted runtime and operation limits.
 * @returns A runner that withholds results until the native process exits and the placement is verified again.
 */
export function strictMcpStdioRunner(ctx: Context, authority: SessionWorkspaceAuthority, grant: StrictMcpRuntimeGrant): (
  args: readonly string[],
  programFiles: readonly string[],
  signal: AbortSignal,
  transact: (transport: Transport, signal: AbortSignal) => Promise<string>,
) => Promise<string> {
  let uncertain: AggregateError | undefined
  return async (args, programFiles, signal, transact) => {
    if (uncertain !== undefined) throw uncertain
    await authority.verify(signal)
    const input = new PassThrough()
    const output = new PassThrough()
    const stop = new AbortController()
    const active = AbortSignal.any([signal, authority.signal, stop.signal])
    const bytes = 16_384 + grant.maxReadBytes * 6
    const done = runStrictMcpProcess(ctx, authority, grant, args, programFiles, {
      input, isolateNativePipes: true,
      onOutput(stream, data) { if (stream === 'stdout') output.write(data) },
    }, active).finally(() => { output.end() })
    void done.catch((error: unknown) => {
      if (!active.aborted) ctx.logger.warn(`Strict MCP stdio workload failed: ${String(error)}`)
    })
    try {
      const transport = new StdioServerTransport(output, input, { maxBufferSize: bytes })
      const result = await transact(transport, active)
      input.end()
      const exit = await done
      if (exit.exitCode !== 0 || exit.timedOut || Buffer.byteLength(result, 'utf8') > grant.maxReadBytes) {
        throw new Error('The native MCP read did not complete within its limits.')
      }
      await authority.verify(active)
      return result
    } finally {
      stop.abort()
      input.end()
      await done.catch((error: unknown) => {
        if (error instanceof AggregateError) {
          uncertain = error
          throw error
        }
      })
    }
  }
}
