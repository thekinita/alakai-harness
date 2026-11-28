/** Foreground command framing for a retained, Session-owned MXC workload. */
import { randomUUID } from 'node:crypto'
import { PassThrough } from 'node:stream'
import { StringDecoder } from 'node:string_decoder'
import { SandboxUnsupportedPolicyError } from '@alakai-harness/alakai-sandbox'
import type { WindowsProcessContainerRequest, WindowsProcessContainerResult } from '@alakai-harness/alakai-sandbox'

/** PowerShell reads one command per stdin line and keeps its command scope between calls. */
export const retainedWindowsPowerShell = `
while ($null -ne ($__alakaiLine = [Console]::ReadLine())) {
  $__alakaiRequest = ConvertFrom-Json -InputObject $__alakaiLine -AsHashtable
  $__alakaiExit = 1
  $LASTEXITCODE = $null
  try {
    . ([scriptblock]::Create($__alakaiRequest.command)) *>&1 | Out-Default
    $__alakaiOK = $?
    $__alakaiExit = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($__alakaiOK) { 0 } else { 1 }
  } catch {
    [Console]::WriteLine($_.ToString())
  }
  [Console]::WriteLine()
  [Console]::WriteLine($__alakaiRequest.marker + $__alakaiExit)
}
`

type Launch = (
  io: NonNullable<WindowsProcessContainerRequest['io']>, signal: AbortSignal,
) => Promise<WindowsProcessContainerResult>

interface CommandFrame {
  readonly marker: string
  readonly resolve: (output: { text: string; exitCode: number }) => void
  readonly reject: (error: unknown) => void
  readonly output: StringDecoder
  bytes: number
  text: string
}

/** One native job with at most one command in flight. Discard the job when its output cannot be attributed. */
export class RetainedWindowsPowerShell {
  private readonly input = new PassThrough()
  private readonly lifetime = new AbortController()
  private frame: CommandFrame | undefined
  private failure: unknown
  private cleanupFailure: AggregateError | undefined
  /** Resolves after the native job and its private files have settled. */
  readonly done: Promise<void>

  constructor(launch: Launch, private readonly maxOutputBytes: number) {
    this.done = launch({
      input: this.input,
      onOutput: (stream, bytes) => { this.receive(stream, bytes) },
    }, this.lifetime.signal).then(
      result => { this.finish(new Error(`The retained MXC PowerShell stopped with exit code ${result.exitCode}.`)) },
      (error: unknown) => {
        if (error instanceof AggregateError) this.cleanupFailure = error
        this.finish(error)
      },
    )
  }

  /** Whether this instance can still accept a command. */
  get available(): boolean {
    return !this.lifetime.signal.aborted
  }

  /**
   * Send one command and wait for its matching completion frame.
   * @param command - PowerShell source text.
   * @param signal - caller's cancellation and command deadline.
   * @returns the captured command output and exit status.
   */
  async execute(command: string, signal: AbortSignal): Promise<{ text: string; exitCode: number }> {
    signal.throwIfAborted()
    this.lifetime.signal.throwIfAborted()
    if (this.frame !== undefined) throw new Error('A retained MXC PowerShell command is already running.')
    const marker = `__ALAKAI_MXC_${randomUUID()}__:`
    const cancel = (): void => { this.finish(signal.reason) }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      return await new Promise((resolve, reject) => {
        this.frame = { marker, resolve, reject, output: new StringDecoder('utf8'), bytes: 0, text: '' }
        this.input.write(JSON.stringify({ command, marker }) + '\n', (error) => {
          if (error != null && this.frame?.marker === marker) this.finish(error)
        })
      })
    } finally {
      signal.removeEventListener('abort', cancel)
      if (!this.available) {
        await this.done
        if (this.cleanupFailure !== undefined) throw this.cleanupFailure
      }
    }
  }

  /**
   * Abort the whole native job and wait for cleanup.
   * @param reason - why this command or runtime can no longer run.
   * @returns when native cleanup finishes.
   */
  async close(reason: unknown): Promise<void> {
    this.finish(reason)
    await this.done
    if (this.cleanupFailure !== undefined) throw this.cleanupFailure
  }

  private finish(reason: unknown): void {
    if (!this.lifetime.signal.aborted) {
      this.failure = reason
      this.lifetime.abort(reason)
      this.input.destroy()
    }
    const pending = this.frame
    this.frame = undefined
    pending?.reject(this.failure)
  }

  private receive(stream: 'stdout' | 'stderr', bytes: Uint8Array): void {
    if (!this.available) return
    const frame = this.frame
    if (stream === 'stderr' || frame === undefined) {
      const error = new SandboxUnsupportedPolicyError('The retained MXC PowerShell emitted output outside its command frame.')
      this.finish(error)
      throw error
    }
    frame.bytes += bytes.byteLength
    if (frame.bytes > this.maxOutputBytes) {
      const error = new SandboxUnsupportedPolicyError('The retained MXC PowerShell command exceeded its output limit.')
      this.finish(error)
      throw error
    }
    frame.text += frame.output.write(Buffer.from(bytes))
    const start = frame.text.indexOf(`\n${frame.marker}`)
    if (start < 0) return
    const status = frame.text.slice(start + 1 + frame.marker.length)
    if (!status.includes('\n')) return
    const match = /^(-?\d+)\r?\n$/u.exec(status)
    if (match === null) {
      const error = new SandboxUnsupportedPolicyError('The retained MXC PowerShell returned an invalid command status.')
      this.finish(error)
      throw error
    }
    this.frame = undefined
    frame.resolve({ text: frame.text.slice(0, start).replace(/\r$/u, ''), exitCode: Number(match[1]) })
  }
}
