/** Private one-job Windows ProcessContainer entry point with Host-owned IPC. */
import { runNativeWorkload } from './windows-mxc-workload.ts'
import type { BrokerCommand, BrokerReceipt } from './windows-mxc-broker-host.ts'

if (process.send === undefined) throw new Error('The Windows pipe broker requires its Host IPC channel.')
const send = process.send.bind(process)
const stop = new AbortController()
let started = false

process.on('disconnect', () => { stop.abort() })
process.on('message', (message: BrokerCommand) => {
  if (message.kind === 'stop') {
    stop.abort()
    return
  }
  if (message.kind !== 'start' || started) {
    stop.abort()
    return
  }
  started = true
  void runNativeWorkload(message.request, message.maxOutputBytes, stop.signal, {
    input: process.stdin,
    onOutput(stream, bytes) { (stream === 'stdout' ? process.stdout : process.stderr).write(bytes) },
  }).then(
    ({ exitCode, timedOut }) => finish({ kind: 'exited', exitCode, timedOut }),
    (error: unknown) => finish({ kind: 'failed', message: error instanceof Error ? error.message : String(error),
      cleanupUnknown: error instanceof AggregateError }),
  )
})

function finish(receipt: BrokerReceipt): void {
  process.stdin.pause()
  if (!process.connected) return
  send(receipt, () => { if (process.connected) process.disconnect?.() })
}
