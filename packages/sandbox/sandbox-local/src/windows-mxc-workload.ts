/** Drain and bound MXC pipes in their owning process. */
import type { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ContainerRequest } from '@microsoft/mxc-sdk/v1'
import { SandboxUnsupportedPolicyError } from '@alakai-harness/alakai-sandbox'
import type { WindowsProcessContainerRequest, WindowsProcessContainerResult } from '@alakai-harness/alakai-sandbox'

/**
 * Consume native output, optionally streaming it without retaining a copy.
 * @param stream - The owned readable pipe or a missing native endpoint.
 * @param accept - Shared byte accounting for stdout and stderr.
 * @param forward - Optional caller-owned output sink.
 * @returns Collected bytes when no sink has been supplied.
 */
export async function captureNativeOutput(stream: Readable | null, accept: (bytes: number) => void, forward?: (chunk: Buffer) => void): Promise<Buffer> {
  const chunks: Buffer[] = []
  if (stream === null) return Buffer.alloc(0)
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8')
    accept(buffer.byteLength)
    if (forward === undefined) chunks.push(buffer)
    else forward(buffer)
  }
  return Buffer.concat(chunks)
}

/**
 * Own one MXC job and its streams through native exit or cancellation.
 * @param request - Host-verified native launch options.
 * @param maxOutputBytes - Combined byte limit for output streams.
 * @param signal - Workload cancellation.
 * @param io - Optional duplex data forwarding.
 * @param verify - Placement check when this process also owns the Session.
 * @returns Native exit status and collected output after cleanup.
 */
export async function runNativeWorkload(
  request: ContainerRequest, maxOutputBytes: number, signal: AbortSignal,
  io?: WindowsProcessContainerRequest['io'], verify?: (signal: AbortSignal) => Promise<void>,
): Promise<WindowsProcessContainerResult> {
  const sdk = await import('@microsoft/mxc-sdk/v1')
  signal.throwIfAborted()
  const capability = sdk.probe(request)
  if (capability.error !== undefined || capability.tier !== 'base-container'
    || capability.needsDaclAugmentation !== false || !capability.probes.baseContainerSupportsDenyPaths
    || (request.containment?.type === 'processcontainer' && (request.containment.config?.filesystem?.enumeratePaths?.length ?? 0) > 0
      && !capability.probes.baseContainerSupportsEnumeratePaths)) {
    throw new SandboxUnsupportedPolicyError('This Windows Host cannot apply the requested native ProcessContainer policy.')
  }
  await verify?.(signal)
  signal.throwIfAborted()
  const workload = await sdk.spawn(request)
  let stdin: Writable | null | undefined
  let inputStopped = false
  const stopInput = (): void => {
    inputStopped = true
    // An AbortError on the native stdin is a workload failure to the SDK.
    stdin?.destroy()
  }
  let killFailure: unknown
  const cancel = (): void => {
    stopInput()
    try {
      workload.kill()
    } catch (error: unknown) {
      killFailure ??= error
    }
  }
  signal.addEventListener('abort', cancel, { once: true })
  let bytes = 0
  const accept = (count: number): void => {
    bytes += count
    if (bytes > maxOutputBytes) {
      cancel()
      throw new SandboxUnsupportedPolicyError('Native Windows workload exceeded its output limit.')
    }
  }
  const pending: Promise<unknown>[] = []
  try {
    stdin = io === undefined ? undefined : workload.standardInput
    if (stdin === null) throw new SandboxUnsupportedPolicyError('Native Windows workload did not expose a stdin pipe.')
    const stdout = captureNativeOutput(workload.standardOutput, accept, io === undefined ? undefined : chunk => io.onOutput('stdout', chunk))
    pending.push(stdout)
    const stderr = captureNativeOutput(workload.standardError, accept, io === undefined ? undefined : chunk => io.onOutput('stderr', chunk))
    pending.push(stderr)
    const wait = workload.wait().finally(stopInput)
    pending.push(wait)
    const pump = io === undefined || stdin === undefined ? undefined
      : pipeline(io.input, stdin).catch((error: unknown) => {
          if (!inputStopped) throw error
        })
    if (pump !== undefined) pending.push(pump)
    if (signal.aborted) cancel()
    const [output, errors, status] = await Promise.all([stdout, stderr, wait, pump])
    signal.throwIfAborted()
    if (killFailure !== undefined) throw killFailure
    await verify?.(signal)
    signal.throwIfAborted()
    return { stdout: output, stderr: errors, exitCode: status.exitCode, timedOut: status.timedOut }
  } catch (error: unknown) {
    cancel()
    const [settlement] = await Promise.allSettled([workload.wait(), ...pending] as const)
    if (killFailure !== undefined || settlement.status === 'rejected') {
      const failures = [error]
      if (killFailure !== undefined) failures.push(killFailure)
      if (settlement.status === 'rejected') failures.push(settlement.reason)
      throw new AggregateError(failures, 'Native workload cleanup could not be confirmed.')
    }
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
