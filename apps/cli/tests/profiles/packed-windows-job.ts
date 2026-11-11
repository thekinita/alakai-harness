/** Windows Job ownership for isolated packed-installation commands. */
import { open, readFile, type FileHandle } from 'node:fs/promises'
import { devNull } from 'node:os'
import { join } from 'node:path'
import {
  closeHandleChecked, isJobEmpty, loadWin32ProcessBindings, pollProcessExit,
  spawnCurrentTokenJobProcess, terminateJob, type SpawnedJobProcess,
} from '@alakai-harness/alakai-win32-process'

/** Own all commands until their Jobs report no active processes. */
export class PackedWindowsJobOwner {
  private readonly controller = new AbortController()
  private readonly pending = new Set<Promise<unknown>>()
  private sequence = 0
  private uncertain: unknown
  private readonly api = loadWin32ProcessBindings()

  constructor(private readonly directory: string) {
    if (process.platform !== 'win32') throw new Error('packed Windows Job requires Windows')
  }

  /** Prevent new commands and terminate those in flight. */
  cancel(): void { this.controller.abort(new Error('packed installation cancelled')) }

  /** Start a command in a Job, retaining ownership through output collection. */
  run(command: string, args: readonly string[], cwd: string, environment: NodeJS.ProcessEnv, timeoutMs: number)
    : Promise<{ stdout: string; stderr: string }> {
    return this.start(command, args, cwd, environment, timeoutMs).done
  }

  /** Start a command and expose its output paths while it runs. */
  start(command: string, args: readonly string[], cwd: string, environment: NodeJS.ProcessEnv, timeoutMs: number): {
    stdoutPath: string
    stderrPath: string
    done: Promise<{ stdout: string; stderr: string }>
    isRunning(): boolean
  } {
    const id = this.sequence++
    const stdoutPath = join(this.directory, `job-${id}.stdout`)
    const stderrPath = join(this.directory, `job-${id}.stderr`)
    const state: { child?: SpawnedJobProcess; finished: boolean } = { finished: false }
    const operation = this.execute(command, args, cwd, environment, timeoutMs, stdoutPath, stderrPath, state)
    this.pending.add(operation)
    void operation.then(() => { this.pending.delete(operation) }, () => { this.pending.delete(operation) })
    return { stdoutPath, stderrPath, done: operation, isRunning: () => state.child !== undefined && !state.finished
      && pollProcessExit(this.api, state.child.process) === undefined }
  }

  /** Await all operations; an unobservable Job prevents safe cleanup. */
  async close(): Promise<void> {
    this.cancel()
    await Promise.allSettled([...this.pending])
    if (this.uncertain !== undefined) throw new Error('packed Job state is unknown; temporary files were retained', { cause: this.uncertain })
  }

  private async execute(
    command: string, args: readonly string[], cwd: string, environment: NodeJS.ProcessEnv, timeoutMs: number,
    stdoutPath: string, stderrPath: string, state: { child?: SpawnedJobProcess; finished: boolean },
  ): Promise<{ stdout: string; stderr: string }> {
    const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(timeoutMs)])
    signal.throwIfAborted()
    const files: FileHandle[] = []
    let child: SpawnedJobProcess | undefined
    let empty = false
    let spawning = false
    try {
      const stdin = await open(devNull, 'r'); files.push(stdin)
      const stdout = await open(stdoutPath, 'w'); files.push(stdout)
      const stderr = await open(stderrPath, 'w'); files.push(stderr)
      signal.throwIfAborted()
      const env = Object.fromEntries(Object.entries(environment).filter((entry): entry is [string, string] => entry[1] !== undefined))
      spawning = true
      child = spawnCurrentTokenJobProcess(this.api, { command, applicationName: command, args, cwd, env,
        stdio: { stdin: stdin.fd, stdout: stdout.fd, stderr: stderr.fd } })
      state.child = child
      spawning = false
      let terminated = false
      let terminationDeadline = 0
      let code: number | undefined
      for (;;) {
        if (signal.aborted && !terminated) {
          terminateJob(this.api, child.job, 1)
          terminated = true
          terminationDeadline = Date.now() + 30_000
        }
        code ??= pollProcessExit(this.api, child.process)
        empty = isJobEmpty(this.api, child.job)
        if (empty && code !== undefined) break
        if (terminated && Date.now() >= terminationDeadline) throw new Error('packed Job did not become empty after termination')
        await new Promise(resolve => setTimeout(resolve, 25))
      }
      signal.throwIfAborted()
      const output = { stdout: await readFile(stdoutPath, 'utf8'), stderr: await readFile(stderrPath, 'utf8') }
      if (code !== 0) throw new Error(`packed command exited ${String(code)}:\n${output.stdout}\n${output.stderr}`)
      return output
    } catch (error) {
      if (spawning) this.uncertain = error
      if (child !== undefined && !empty) {
        try {
          terminateJob(this.api, child.job, 1)
          const deadline = Date.now() + 30_000
          while (!isJobEmpty(this.api, child.job)) {
            if (Date.now() >= deadline) throw new Error('packed Job did not become empty after termination')
            await new Promise(resolve => setTimeout(resolve, 25))
          }
          empty = true
        } catch (failure) { this.uncertain = failure }
      }
      throw error
    } finally {
      state.finished = true
      try {
        if (child !== undefined && empty) {
          try { closeHandleChecked(this.api, child.process, 'packed process') }
          finally { closeHandleChecked(this.api, child.job, 'packed Job') }
        }
      } finally { await Promise.all(files.map(file => file.close())) }
    }
  }
}
