/** Native PowerShell capability for strict Windows Web Sessions. */
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { win32 } from 'node:path'
import { Readable } from 'node:stream'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent, SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type {} from '@alakai-harness/alakai-sandbox-policy'
import { SandboxUnsupportedPolicyError } from '@alakai-harness/alakai-sandbox'
import type { SandboxMode, WindowsProcessContainerRequest } from '@alakai-harness/alakai-sandbox'
import { registerSessionPwshTool } from '@alakai-harness/alakai-tool-pwsh'
import type { SessionPwshCommand } from '@alakai-harness/alakai-tool-pwsh'
import type { JobOutcome } from '@alakai-harness/alakai-jobs'
import { defineTool } from '@alakai-harness/alakai-tools'
import type { ToolDefinition } from '@alakai-harness/alakai-tools'
import { retainedWindowsPowerShell, RetainedWindowsPowerShell } from './strict-pwsh-retained.ts'

interface RetainedPowerShellConfig {
  /** Maximum lifetime of one native job, including time between commands. */
  lifetimeMs: number
  /** Total byte limit across all commands in one native job. */
  maxOutputBytes: number
}

/** Host-owned PowerShell runtime and execution limits for a strict Session. */
export interface WindowsMxcPowerShellConfig {
  /** Directory of a dedicated trusted PowerShell 7 distribution. */
  runtimeDirectory: string
  /** System directories that PowerShell may enumerate without reading their files. */
  enumeratePaths: string[]
  /** Default and maximum foreground lifetime in milliseconds. */
  timeoutMs: number
  /** Combined stdout and stderr byte limit. */
  maxOutputBytes: number
  /** Keep a process between commands until its authority or limits expire. */
  persistent?: RetainedPowerShellConfig | null
}

/** Settings for the optional native PowerShell capability. */
export const windowsMxcPowerShellConfig: z<WindowsMxcPowerShellConfig> = z.object({
  runtimeDirectory: z.string().required(),
  enumeratePaths: z.array(z.string()).required(),
  timeoutMs: z.number().required(),
  maxOutputBytes: z.number().required(),
  persistent: z.union([z.object({
    lifetimeMs: z.number().required(),
    maxOutputBytes: z.number().required(),
  }), z.const(null)]).default(null),
})

function within(root: string, path: string): boolean {
  const relative = win32.relative(root, path)
  return !win32.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..\\')
}

async function localDirectory(path: string, deniedVolumes: readonly string[]): Promise<string> {
  const canonical = await realpath(path)
  const volume = win32.parse(canonical).root
  if (!/^[a-z]:\\/iu.test(path) || canonical === volume || win32.relative(path, canonical) !== ''
    || !deniedVolumes.some(denied => win32.relative(denied, volume) === '')
    || !(await stat(canonical)).isDirectory()) {
    throw new Error('MXC PowerShell requires a canonical local directory below an explicitly denied volume.')
  }
  return canonical
}

/**
 * Probe the configured native process and bind the resulting foreground tool to the Session.
 * @param ctx - Agent scope owning the registration.
 * @param agent - Agent whose Session controls the current permission mode.
 * @param authority - verified Session placement and its revocation signal.
 * @param config - trusted PowerShell distribution, system enumeration paths and limits.
 * @param runtimeFiles - exact system files shared with the native text reader.
 * @param deniedPaths - Windows volume roots explicitly denied by the Host.
 * @param systemRoot - Windows installation directory.
 * @param backgroundJobs - Whether to expose a separate, fresh PowerShell job producer.
 * @returns the definitions to include in the Session admission.
 */
export async function prepareWindowsMxcPowerShell(
  ctx: Context, agent: Agent, authority: SessionWorkspaceAuthority, config: WindowsMxcPowerShellConfig,
  runtimeFiles: readonly string[], deniedPaths: readonly string[], systemRoot: string,
  backgroundJobs = false,
): Promise<readonly ToolDefinition[]> {
  const retained = config.persistent
  const limits = [config.timeoutMs, config.maxOutputBytes]
  if (retained != null) limits.push(retained.lifetimeMs, retained.maxOutputBytes)
  if (limits.some(value => !Number.isSafeInteger(value) || value <= 0)) {
    throw new Error('MXC PowerShell requires positive integer runtime limits.')
  }
  const runtime = await localDirectory(config.runtimeDirectory, deniedPaths)
  const temporary = await localDirectory(tmpdir(), deniedPaths)
  const enumeratePaths = await Promise.all(config.enumeratePaths.map(path => localDirectory(path, deniedPaths)))
  const executable = win32.join(runtime, 'pwsh.exe')
  const modules = win32.join(runtime, 'Modules')
  if (within(authority.root, runtime) || within(runtime, authority.root) || within(authority.root, temporary)
    || enumeratePaths.some(path => !within(systemRoot, path) || within(authority.root, path))
    || win32.relative(await realpath(executable), executable) !== ''
    || !(await stat(executable)).isFile()) {
    throw new Error('MXC PowerShell requires a trusted distribution and temporary storage separate from the Session.')
  }
  const modeOf = () => ctx.sandboxPolicy.resolve({ session: agent.session }).mode
  const deadlineOf = (request: SessionPwshCommand) => Math.min(config.timeoutMs, Math.ceil(request.timeoutMs ?? config.timeoutMs))
  const launch = async (
    command: string, mode: SandboxMode, source: SessionWorkspaceAuthority, signal: AbortSignal,
    timeoutMs: number, maxOutputBytes: number, io?: WindowsProcessContainerRequest['io'],
  ) => {
    const cancellation = AbortSignal.any([source.signal, signal])
    await source.verify(cancellation)
    const scratch = await mkdtemp(win32.join(temporary, 'alakai-mxc-pwsh-'))
    // PowerShell's DOS provider needs access to ancestors to select a DOS path.
    const script = '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); '
      + '$OutputEncoding = [Console]::OutputEncoding; '
      + '[Console]::InputEncoding = [Text.UTF8Encoding]::new($false); '
      + '$null = New-PSDrive -Name Session -PSProvider FileSystem -Root ([IO.Directory]::GetCurrentDirectory()) -ErrorAction Stop; '
      + "Set-Location -LiteralPath 'Session:\\' -ErrorAction Stop; " + command
    let failure: unknown
    try {
      return await ctx.sandbox.runWindowsProcessContainer({
        authority: source,
        checkSessionProcessScope: true,
        argv: [executable, '-NoLogo', '-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-Command', script],
        readonlyPaths: [runtime, ...runtimeFiles, ...mode === 'read-only' ? [authority.root] : []],
        writablePaths: [scratch, ...mode === 'read-only' ? [] : [authority.root]],
        deniedPaths,
        enumeratePaths,
        environment: {
          SystemRoot: systemRoot, WINDIR: systemRoot,
          PATH: `${runtime};${win32.join(systemRoot, 'System32')}`,
          PSModulePath: modules,
          LOCALAPPDATA: scratch, TEMP: scratch, TMP: scratch,
        },
        timeoutMs,
        maxOutputBytes,
        ...io === undefined ? {} : { io },
      }, cancellation)
    } catch (error: unknown) {
      failure = error
      throw error
    } finally {
      if (!(failure instanceof AggregateError)) {
        try {
          await rm(scratch, { recursive: true, force: true })
        } catch (error: unknown) {
          throw new AggregateError(failure === undefined ? [error] : [failure, error], 'MXC PowerShell scratch cleanup could not be confirmed.')
        }
      }
    }
  }
  const output = (exitCode: number | null, stdout: string, stderr: string, timedOut: boolean, timeoutMs: number) => ({
    cwd: authority.root, exitCode, signal: null, aborted: false, timedOut, timeoutMs,
    stdout: { text: stdout, truncated: false },
    stderr: { text: stderr, truncated: false },
  })
  const run = async (request: SessionPwshCommand, signal: AbortSignal) => {
    const deadline = deadlineOf(request)
    const result = await launch(request.command, modeOf(), authority, signal, deadline, config.maxOutputBytes)
    return output(result.exitCode, Buffer.from(result.stdout).toString('utf8'), Buffer.from(result.stderr).toString('utf8'), result.timedOut, deadline)
  }
  const probe = await run({ command: '[Console]::Write((Get-Location).ProviderPath)' }, authority.signal)
  if (probe.exitCode !== 0 || probe.timedOut || probe.stderr.text.length > 0
    || !win32.isAbsolute(probe.stdout.text) || win32.relative(authority.root, probe.stdout.text) !== '') {
    throw new Error('The MXC PowerShell runtime did not start in the verified Session directory.')
  }
  const definitions: ToolDefinition[] = []
  if (backgroundJobs) {
    const background = defineTool({
      name: 'pwsh_background',
      description: 'Start a fresh, confined PowerShell job in this Session. Use job_output to collect its result.',
      parameters: {
        description: { type: 'string', required: true, description: 'Short description of what the command does.' },
        command: { type: 'string', required: true, description: 'PowerShell command to execute from the Session root.' },
        timeoutMs: { type: 'integer', description: 'Maximum lifetime in milliseconds, capped by the Host.' },
      },
      output: {
        schema: { type: 'string' },
        render: (_args, id) => [{ type: 'text', text: `PowerShell job ${id} started.` }],
      },
      async execute(args, exec) {
        if (exec.agent !== agent || args.command.trim() === '' || args.description.trim() === ''
          || (args.timeoutMs !== undefined && args.timeoutMs <= 0)) throw new Error('Invalid Session PowerShell job.')
        await authority.verify(exec.signal)
        const mode = modeOf()
        const grant: SessionWorkspaceAuthority = {
          ...authority,
          async verify(signal) {
            await authority.verify(signal)
            if (modeOf() !== mode) throw new SandboxUnsupportedPolicyError('The Session permission mode changed.')
          },
        }
        return ctx.jobs.start({
          kind: 'pwsh', label: args.description, owner: agent.id, workspaceAuthority: authority,
          toolCall: { callId: exec.callId, rootCallId: exec.rootCallId },
          outputLimitBytes: config.maxOutputBytes,
          run() {
            const stop = new AbortController()
            const stdout: Buffer[] = []
            const stderr: Buffer[] = []
            const done = launch(args.command, mode, grant, stop.signal, deadlineOf(args), config.maxOutputBytes, {
              input: Readable.from([]),
              isolateNativePipes: true,
              onOutput(stream, bytes) { (stream === 'stdout' ? stdout : stderr).push(Buffer.from(bytes)) },
            }).then((result): JobOutcome => {
              if (result.timedOut) return { status: 'failed', detail: 'PowerShell job exceeded its lifetime' }
              const out = Buffer.concat(stdout).toString('utf8')
              const err = Buffer.concat(stderr).toString('utf8')
              return { status: 'completed', detail: `exit code: ${result.exitCode}`, result: err === '' ? out : `${out}\n[stderr]\n${err}` }
            }, (error: unknown): JobOutcome => {
              if (!(error instanceof AggregateError) && (stop.signal.aborted || authority.signal.aborted)) return { status: 'killed' }
              return { status: 'failed', detail: error instanceof Error ? error.message : String(error) }
            })
            return { done, cancel: reason => { stop.abort(reason) } }
          },
        })
      },
    })
    ctx.tools.register(background)
    definitions.push(background)
  }
  if (retained == null) return [...definitions, registerSessionPwshTool(ctx, run)]

  let current: { shell: RetainedWindowsPowerShell; mode: SandboxMode } | undefined
  const lifetime = new AbortController()
  let tail: Promise<void> = Promise.resolve()
  const owningSignal = AbortSignal.any([authority.signal, lifetime.signal])
  ctx.effect(() => async () => {
    lifetime.abort()
    await tail
    await current?.shell.close(owningSignal.reason)
  }, 'web-app.retainedWindowsPowerShell()')
  const executeRetained = async (request: SessionPwshCommand, signal: AbortSignal) => {
    const live = AbortSignal.any([signal, owningSignal])
    await authority.verify(live)
    const mode = modeOf()
    const grant: SessionWorkspaceAuthority = {
      root: authority.root,
      signal: owningSignal,
      async verify(operation) {
        await authority.verify(operation)
        if (modeOf() !== mode) throw new SandboxUnsupportedPolicyError('The Session permission mode changed.')
      },
    }
    if (current === undefined || current.mode !== mode || !current.shell.available) {
      await current?.shell.close(new SandboxUnsupportedPolicyError('The existing MXC PowerShell grant has expired.'))
      await grant.verify(live)
      current = {
        mode,
        shell: new RetainedWindowsPowerShell((io, stopped) =>
          launch(retainedWindowsPowerShell, mode, grant, stopped, retained.lifetimeMs, retained.maxOutputBytes, io), config.maxOutputBytes),
      }
    }
    const shell = current.shell
    const deadline = deadlineOf(request)
    const timed = AbortSignal.timeout(deadline)
    const commandSignal = AbortSignal.any([live, timed])
    try {
      const result = await shell.execute(request.command, commandSignal)
      await grant.verify(commandSignal)
      return output(result.exitCode, result.text, '', false, deadline)
    } catch (error: unknown) {
      await shell.close(error)
      if (commandSignal.reason === timed.reason && timed.aborted) return output(null, '', '', true, deadline)
      throw error
    }
  }
  return [...definitions, registerSessionPwshTool(ctx, (request, signal) => {
    const result = tail.then(() => executeRetained(request, signal))
    tail = result.then(() => undefined, () => undefined)
    return result
  }, true)]
}
