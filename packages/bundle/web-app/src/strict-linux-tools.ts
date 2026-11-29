/** Native Shell and retained terminal for the strict Linux Session composition. */
import { once } from 'node:events'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool, type ToolDefinition } from '@alakai-harness/alakai-tools'
import type { LinuxProcess, LinuxSessionRuntime } from './strict-linux-runtime.ts'

interface Limits {
  readonly timeoutMs: number
  readonly retainedLifetimeMs: number
  readonly maxOutputBytes: number
}

/**
 * Collect the bootstrap result before admitting any workload for this Session.
 * @param runtime - Session runtime.
 * @param bash - Bash executable in the image.
 * @param signal - lifetime of the probationary grant.
 */
export async function verifyLinuxProcessScope(runtime: LinuxSessionRuntime, bash: string, signal: AbortSignal): Promise<void> {
  const process = await runtime.start({
    argv: [bash, '--noprofile', '--norc', '-c', 'test "$PWD" = /workspace && test -d /workspace && test -w /tmp && test ! -w / && printf verified'],
    cwd: '/workspace', timeoutMs: 10_000, maxOutputBytes: 16_384,
  }, signal)
  const stdout: Buffer[] = []
  const stderr: Buffer[] = []
  process.stdout.on('data', (bytes: Buffer) => stdout.push(bytes))
  process.stderr.on('data', (bytes: Buffer) => stderr.push(bytes))
  try {
    await process.ready
    const result = await process.done
    if (result.exitCode !== 0 || Buffer.concat(stdout).toString('utf8') !== 'verified') {
      throw new Error('The Linux process scope probe did not complete.', { cause: Buffer.concat(stderr).toString('utf8') })
    }
  } finally {
    await process.close()
  }
}

/**
 * Register the strict Linux command and its retained terminal.
 * @param ctx - exact Agent scope.
 * @param runtime - workload owner bound to the Session.
 * @param bash - trusted executable in the runtime image.
 * @param limits - Host output, execution and retention limits.
 * @returns Definitions to include in exact Session admission.
 */
export function registerLinuxTools(ctx: Context, runtime: LinuxSessionRuntime, bash: string, limits: Limits): ToolDefinition[] {
  const run = defineTool({
    name: 'bash',
    description: 'Run Bash in the verified Linux Session workspace. The process sees the managed files, runtime image, and private temporary files.',
    parameters: {
      description: { type: 'string', required: true, description: 'Short description of the command.' },
      command: { type: 'string', required: true, description: 'Bash command to run.' },
      workdir: { type: 'string', description: 'Session directory to start in.' },
      timeoutMs: { type: 'integer', description: 'Deadline in milliseconds, capped by the Host.' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          stdout: { type: 'string', required: true },
          stderr: { type: 'string', required: true },
          exitCode: { required: true, oneOf: [{ type: 'integer' }, { type: 'null' }] },
        },
      },
      render: (_args, output) => [{ type: 'text', text: [
        `Exit code: ${String(output.exitCode)}`, output.stdout, output.stderr,
      ].filter(Boolean).join('\n') }],
    },
    async execute(ask, exec) {
      if (ask.command.trim() === '' || (ask.timeoutMs !== undefined && ask.timeoutMs <= 0)) throw new Error('Invalid strict Bash request.')
      const process = await runtime.start({
        argv: [bash, '--noprofile', '--norc', '-c', ask.command],
        cwd: await runtime.cwd(ask.workdir, exec.signal),
        timeoutMs: Math.min(limits.timeoutMs, ask.timeoutMs ?? limits.timeoutMs), maxOutputBytes: limits.maxOutputBytes,
      }, exec.signal)
      const stdout: Buffer[] = []
      const stderr: Buffer[] = []
      process.stdout.on('data', (bytes: Buffer) => stdout.push(bytes))
      process.stderr.on('data', (bytes: Buffer) => stderr.push(bytes))
      process.stdin.end()
      try {
        await process.ready
        const result = await process.done
        return { exitCode: result.exitCode, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') }
      } finally {
        await process.close()
      }
    },
  })

  let current: { process: LinuxProcess; output: Buffer[]; running: boolean } | undefined
  let queue = Promise.resolve()
  const owner = new AbortController()
  ctx.effect(() => async () => {
    owner.abort()
    await queue
    await current?.process.close()
  }, 'web-app.strictLinuxAgentTerminal()')
  const terminal = defineTool({
    name: 'agent_terminal',
    description: 'Open, write to, read from, or close the agent’s retained Linux terminal in this Session.',
    parameters: {
      action: { type: 'string', enum: ['open', 'write', 'read', 'close'], required: true, description: 'Terminal operation.' },
      data: { type: 'string', description: 'Input for write. Include a newline to submit a command.' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: { running: { type: 'boolean', required: true }, output: { type: 'string', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: value.output || (value.running ? 'Terminal is running.' : 'Terminal is closed.') }],
    },
    async execute(request, exec) {
      const pending = queue.then(async () => {
        exec.signal.throwIfAborted()
        if (request.action === 'open') {
          if (!current?.running) {
            const process = await runtime.start({
              argv: [bash, '--noprofile', '--norc', '-i'], cwd: await runtime.cwd(undefined, exec.signal),
              terminal: { cols: 80, rows: 24 },
              timeoutMs: limits.retainedLifetimeMs, maxOutputBytes: limits.maxOutputBytes,
            }, owner.signal)
            const instance = { process, output: [] as Buffer[], running: true }
            process.stdout.on('data', (bytes: Buffer) => instance.output.push(bytes))
            process.stderr.on('data', (bytes: Buffer) => instance.output.push(bytes))
            void process.done.then(
              () => { instance.running = false },
              () => { instance.running = false },
            )
            const abortStart = () => { void process.close().catch(() => { /* allocation awaits native cleanup */ }) }
            exec.signal.addEventListener('abort', abortStart, { once: true })
            if (exec.signal.aborted) abortStart()
            try {
              await process.ready
              exec.signal.throwIfAborted()
              current = instance
            } finally {
              exec.signal.removeEventListener('abort', abortStart)
              if (current !== instance) await process.close()
            }
          }
        } else if (request.action === 'close') {
          await current?.process.close()
        } else if (request.action === 'write') {
          if (!current?.running || request.data === undefined || Buffer.byteLength(request.data) > 65_536) {
            throw new Error('The retained terminal requires an open process and bounded input.')
          }
          if (!current.process.stdin.write(request.data)) await once(current.process.stdin, 'drain', { signal: exec.signal })
        }
        return {
          running: current?.running ?? false,
          output: current === undefined ? '' : Buffer.concat(current.output.splice(0)).toString('utf8'),
        }
      })
      queue = pending.then(() => undefined, () => undefined)
      return pending
    },
  })
  ctx.tools.register(run)
  ctx.tools.register(terminal)
  return [run, terminal]
}
