/** Native MXC program transport and local delegation for strict Web Sessions. */
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { win32 } from 'node:path'
import { Duplex, PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type { StrictNodePtcProcess } from '@alakai-harness/alakai-ptc-runtime-node'
import type {} from '@alakai-harness/alakai-subagent'
import { defineTool } from '@alakai-harness/alakai-tools'
import type { ToolDefinition } from '@alakai-harness/alakai-tools'

/**
 * Bind a standalone bundled Node worker to a Session-owned native process.
 * @param ctx - Scoped Host services.
 * @param authority - Current verified Session authority.
 * @param executable - The verified Node executable.
 * @param libraries - Supplemental Windows runtime files.
 * @param deniedPaths - Windows drive roots denied by MXC.
 * @param systemRoot - Windows system directory.
 * @returns Launcher for the Node runtime, owning all control and output pipes.
 */
export async function strictNodePtcProcess(
  ctx: Context, authority: SessionWorkspaceAuthority, executable: string,
  libraries: readonly string[], deniedPaths: readonly string[], systemRoot: string,
): Promise<StrictNodePtcProcess> {
  const worker = await realpath(fileURLToPath(import.meta.resolve('@alakai-harness/alakai-ptc-runtime-node/process')))
  const manifest = await realpath(fileURLToPath(import.meta.resolve('@alakai-harness/alakai-ptc-runtime-node/package.json')))
  const temp = await realpath(tmpdir())
  for (const path of [worker, manifest, temp]) {
    const relative = win32.relative(authority.root, path)
    if (relative === '' || (!win32.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..\\'))
      || !deniedPaths.some(drive => win32.relative(drive, win32.parse(path).root) === '')) {
      throw new Error('Strict PTC requires its immutable worker and temporary storage outside the Session on denied volumes.')
    }
  }
  let uncertain: AggregateError | undefined
  return {
    authority, executable,
    spawn(argv, limits, signal) {
      if (uncertain !== undefined) throw uncertain
      const input = new PassThrough()
      const output = new PassThrough()
      const nativeInput = new PassThrough()
      const stdout = new PassThrough()
      const stderr = new PassThrough()
      const control = Duplex.from({ readable: output, writable: input })
      input.pipe(nativeInput)
      const stop = new AbortController()
      const active = AbortSignal.any([signal, authority.signal, stop.signal])
      let cleanup: AggregateError | undefined
      const done = (async () => {
        const workerPath = argv[3]
        if (argv.length !== 5 || argv[0] !== executable || workerPath === undefined
          || win32.relative(await realpath(workerPath), worker) !== '') {
          throw new Error('Strict PTC requires the bundled Node worker.')
        }
        await authority.verify(active)
        const scratch = await mkdtemp(win32.join(temp, 'alakai-strict-ptc-'))
        try {
          const result = await ctx.sandbox.runWindowsProcessContainer({
            argv: [executable, '--preserve-symlinks', '--preserve-symlinks-main', ...argv.slice(1), '--mxc-stdio'],
            authority, checkSessionProcessScope: true,
            readonlyPaths: [authority.root, executable, worker, manifest, ...libraries],
            writablePaths: [scratch], deniedPaths, enumeratePaths: [],
            environment: { SystemRoot: systemRoot, WINDIR: systemRoot, TEMP: scratch, TMP: scratch, LOCALAPPDATA: scratch },
            ...limits,
            io: {
              input: nativeInput, isolateNativePipes: true,
              onOutput(stream, bytes) { (stream === 'stdout' ? output : stderr).write(bytes) },
            },
          }, active)
          return { exitCode: result.exitCode, signal: null }
        } catch (error: unknown) {
          if (error instanceof AggregateError) cleanup = uncertain = error
          throw error
        } finally {
          if (cleanup === undefined) {
            try { await rm(scratch, { recursive: true, force: true }) }
            catch (error: unknown) {
              cleanup = uncertain = new AggregateError([error], 'Strict PTC temporary storage cleanup failed.')
              throw cleanup
            }
          }
        }
      })().finally(() => {
        input.unpipe(nativeInput)
        nativeInput.destroy()
        output.end()
        stdout.end()
        stderr.end()
      })
      const settled = done.then(() => undefined, () => undefined)
      return {
        stdin: undefined, stdout, stderr, control, collected: {}, done,
        terminate() { stop.abort() },
        async waitForExit() {
          await settled
          if (cleanup !== undefined) throw cleanup
          return true
        },
      }
    },
  }
}

/**
 * Admit one caller-owned local child using the site's standard spawn backend.
 * @param ctx - The parent's tool scope.
 * @param parent - Exact Agent permitted to delegate.
 * @param authority - The parent's verified authority.
 * @returns Exact registered definition for strict tool admission.
 */
export function registerStrictSubagent(ctx: Context, parent: Agent, authority: SessionWorkspaceAuthority): ToolDefinition {
  if (ctx.subagents.getProvider('spawn')?.strictLocal !== true) throw new Error('Strict delegation requires the local spawn provider.')
  const tool = defineTool({
    name: 'subagent',
    description: 'Run a fresh local child Agent in this Session’s verified area and wait for its result.',
    parameters: { prompt: { type: 'string', required: true, description: 'A self-contained task for the child.' } },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: { sessionId: { type: 'string', required: true }, text: { type: 'string', required: true } },
      },
      render: (_args, output) => [{ type: 'text', text: output.text }],
    },
    async execute(args, exec) {
      if (exec.agent !== parent) throw new Error('Strict delegation requires the exact parent.')
      const signal = AbortSignal.any([authority.signal, exec.signal])
      await authority.verify(signal)
      const maxDepth = ctx.subagents.resolveMaxDepth()
      const child = await ctx.subagents.startActivation({
        parent, provider: 'spawn', label: 'Local child', delivery: 'caller',
        ...maxDepth === undefined ? {} : { maxDepth },
        signal,
        prompt: [{ type: 'text', text: args.prompt }],
      })
      let stopping: Promise<void> | undefined
      const cancel = (): void => {
        stopping ??= child.dispose()
        void stopping.catch((error: unknown) => { ctx.logger.error(error) })
      }
      signal.addEventListener('abort', cancel, { once: true })
      try {
        if (signal.aborted) cancel()
        const result = await child.result
        await authority.verify(signal)
        if (result.stopReason !== 'completed') throw new Error('The strict local child did not complete.')
        return { sessionId: child.childId, text: result.output.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n') }
      } finally {
        signal.removeEventListener('abort', cancel)
        await (stopping ?? child.dispose())
      }
    },
  })
  ctx.tools.register(tool)
  return tool
}
