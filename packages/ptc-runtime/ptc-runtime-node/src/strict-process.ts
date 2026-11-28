/** Scoped production transport for a strict Node program. */
import type { SubprocessHandle } from '@alakai-harness/alakai-subprocess'
import type { SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'

/** Launch only the Node worker for one verified Windows Session. */
export interface StrictNodePtcProcess {
  readonly authority: SessionWorkspaceAuthority
  readonly executable: string
  /**
   * Launch the trusted worker with duplex control and bounded native output.
   * @param argv - Worker arguments produced by the Node provider.
   * @param limits - Resolved runtime deadline and native protocol byte budget.
   * @param signal - The lifetime of this one worker.
   * @returns The native workload and its owned pipes.
   */
  spawn(argv: readonly [string, ...string[]], limits: { timeoutMs: number; maxOutputBytes: number }, signal: AbortSignal): SubprocessHandle
}
