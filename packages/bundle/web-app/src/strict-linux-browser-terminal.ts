/** Browser-owner PTY transport kept separate from the agent terminal's input and output. */
import type { ManagedBrowserTerminal } from '@alakai-harness/alakai-api-terminal-controller'
import type { LinuxSessionRuntime } from './strict-linux-runtime.ts'

/**
 * Provide the Browser Terminal controller with a separate private native PTY.
 * @param runtime - Session process owner.
 * @param bash - validated shell executable in the image.
 * @param limits - Host retention and output limits.
 * @returns The per-Session human-owned terminal provider.
 */
export function managedBrowserTerminal(
  runtime: LinuxSessionRuntime, bash: string, limits: { readonly retainedLifetimeMs: number; readonly maxOutputBytes: number },
): ManagedBrowserTerminal {
  const shell = { path: bash, name: 'Bash', args: ['--noprofile', '--norc', '-i'] }
  return {
    shell,
    async start(cwd, terminal, signal) {
      const process = await runtime.start({
        argv: [bash, ...shell.args], cwd: await runtime.cwd(cwd, signal), terminal,
        timeoutMs: limits.retainedLifetimeMs, maxOutputBytes: limits.maxOutputBytes,
      }, new AbortController().signal)
      const abort = () => { void process.close().catch(() => { /* allocation awaits native cleanup */ }) }
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
      try {
        await process.ready
        signal.throwIfAborted()
      } catch (error: unknown) {
        await process.close()
        throw error
      } finally {
        signal.removeEventListener('abort', abort)
      }
      let revision = 0
      return {
        pid: process.pid, output: process.stdout, done: process.done,
        async write(data) {
          await new Promise<void>((resolve, reject) => {
            process.stdin.write(data, (error) => { if (error) reject(error); else resolve() })
          })
          revision += 1
        },
        resize: process.resize,
        async inspectForeground() { return undefined },
        async inspectActivity() { return { state: 'unknown', revision } },
        async signalForeground() { throw new Error('The verified terminal does not publish foreground process identities.') },
        terminate: process.close,
      }
    },
  }
}
