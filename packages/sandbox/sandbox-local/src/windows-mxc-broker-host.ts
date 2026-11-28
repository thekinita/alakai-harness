/** Host side of the private Windows native pipe broker. */
import { spawn } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import type { ContainerRequest } from '@microsoft/mxc-sdk/v1'
import type { WindowsProcessContainerRequest, WindowsProcessContainerResult } from '@alakai-harness/alakai-sandbox'
import { captureNativeOutput } from './windows-mxc-workload.ts'

/** Private child IPC request. The ProcessContainer never receives this IPC channel. */
export type BrokerCommand = { kind: 'start'; request: ContainerRequest; maxOutputBytes: number } | { kind: 'stop' }

/** Private child IPC receipt after native teardown. */
export type BrokerReceipt = { kind: 'exited'; exitCode: number; timedOut: boolean }
  | { kind: 'failed'; message: string; cleanupUnknown: boolean }

function isReceipt(value: unknown): value is BrokerReceipt {
  return typeof value === 'object' && value !== null && 'kind' in value
    && (value.kind === 'exited' && 'exitCode' in value && Number.isInteger(value.exitCode)
      && 'timedOut' in value && typeof value.timedOut === 'boolean'
      || value.kind === 'failed' && 'message' in value && typeof value.message === 'string'
      && 'cleanupUnknown' in value && typeof value.cleanupUnknown === 'boolean')
}

/**
 * Run Windows native pipe reads outside the Host’s filesystem worker pool.
 * @param request - Host-verified ProcessContainer request.
 * @param maxOutputBytes - Combined output limit.
 * @param io - Host input and output sinks.
 * @param signal - Host-owned authority and operation lifetime.
 * @returns A receipt after the native job and broker have exited.
 */
export async function runBrokeredWorkload(
  request: ContainerRequest, maxOutputBytes: number,
  io: NonNullable<WindowsProcessContainerRequest['io']>, signal: AbortSignal,
): Promise<WindowsProcessContainerResult> {
  signal.throwIfAborted()
  const source = import.meta.url.endsWith('.ts')
  const entry = new URL(source ? './windows-mxc-broker.ts' : './windows-mxc-broker.js', import.meta.url)
  const child = spawn(process.execPath, [...source ? ['--import', 'tsx/esm'] : [], fileURLToPath(entry)], {
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'], windowsHide: true,
  })
  let failure: unknown
  let receipt: BrokerReceipt | undefined
  let stopping: NodeJS.Timeout | undefined
  let closed = false
  const stop = (): void => {
    if (closed || stopping !== undefined) return
    if (child.connected) child.send({ kind: 'stop' } satisfies BrokerCommand, error => { if (error) failure ??= error })
    stopping = setTimeout(() => {
      failure ??= new Error('Native Windows pipe broker did not acknowledge cancellation.')
      child.kill()
    }, 8_000)
    stopping.unref()
  }
  const failed = (error: unknown): void => {
    failure ??= error
    stop()
  }
  const exit = new Promise<void>(resolve => {
    child.on('error', failed)
    child.once('close', () => {
      closed = true
      clearTimeout(stopping)
      resolve()
    })
  })
  child.on('message', (value: unknown) => {
    if (receipt === undefined && isReceipt(value)) receipt = value
    else failed(new Error('Invalid native Windows pipe broker receipt.'))
  })
  let bytes = 0
  const accept = (length: number) => {
    bytes += length
    if (bytes > maxOutputBytes) throw new Error('Native Windows workload exceeded its output limit.')
  }
  const out = captureNativeOutput(child.stdout, accept, chunk => io.onOutput('stdout', chunk)).catch(failed)
  const err = captureNativeOutput(child.stderr, accept, chunk => io.onOutput('stderr', chunk)).catch(failed)
  const pipe = child.stdin === null ? Promise.resolve() : pipeline(io.input, child.stdin).catch((error: unknown) => {
    const code = error instanceof Error && 'code' in error ? error.code : undefined
    if (receipt === undefined && !signal.aborted && !closed
      && code !== 'ERR_STREAM_PREMATURE_CLOSE' && code !== 'EPIPE' && code !== 'ECONNRESET') failed(error)
  })
  child.send({ kind: 'start', request, maxOutputBytes } satisfies BrokerCommand, error => {
    if (error) failed(error)
  })
  signal.addEventListener('abort', stop, { once: true })
  try {
    if (signal.aborted) stop()
    await Promise.all([exit, pipe, out, err])
    if (receipt === undefined || (receipt.kind === 'failed' && receipt.cleanupUnknown)) {
      throw new AggregateError(failure === undefined ? [] : [failure],
        receipt?.message ?? 'Native Windows workload cleanup could not be confirmed by the pipe broker.')
    }
    signal.throwIfAborted()
    if (failure !== undefined) throw failure
    if (receipt.kind === 'failed') throw new Error(receipt.message)
    return { stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), exitCode: receipt.exitCode, timedOut: receipt.timedOut }
  } finally {
    signal.removeEventListener('abort', stop)
    child.removeListener('error', failed)
  }
}
