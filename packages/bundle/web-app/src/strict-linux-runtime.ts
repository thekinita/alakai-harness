/** Bind a native Linux workload to the exact managed Session grant and broker. */
import { spawn } from 'node:child_process'
import { readlink, realpath, stat } from 'node:fs/promises'
import { posix } from 'node:path'
import { Socket } from 'node:net'
import type { Readable, Writable } from 'node:stream'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import type { ManagedProcessFiles, FsTarget, FsVersion, FsWriteIntent } from '@alakai-harness/alakai-fs'
import type { SessionWorkspaceAuthority } from '@alakai-harness/alakai-agent'
import type { SandboxExecutionPolicy } from '@alakai-harness/alakai-sandbox'

const worker = fileURLToPath(new URL('./strict-linux-projection.py', import.meta.url))
const MAX_FILE = 32 * 1024 * 1024
const MAX_FRAME = 45 * 1024 * 1024
const MAX_LIST = 65_536
const virtualRoot = '/workspace'
const version = z.string().min(1).max(512)
const path = z.string().min(1).max(4096)
const schema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('stat'), path }),
  z.strictObject({ action: z.literal('list'), path }),
  z.strictObject({ action: z.literal('read'), path, version, offset: z.number().int().nonnegative(),
    length: z.number().int().min(0).max(MAX_FILE) }),
  z.strictObject({ action: z.literal('write'), path, version: version.nullable(), mode: z.number().int().min(0).max(0o755),
    data: z.string().max(Math.ceil(MAX_FILE / 3) * 4).regex(/^[A-Za-z0-9+/]*={0,2}$/u) }),
  z.strictObject({ action: z.literal('mkdir'), path }),
  z.strictObject({ action: z.literal('remove'), path, version, directory: z.boolean() }),
  z.strictObject({ action: z.literal('rename'), path, version, destination: path, destinationVersion: version.nullable() }),
])

class BrokerRefusal extends Error {
  constructor(readonly reason: 'absent' | 'stale' | 'exists' | 'denied' | 'size' | 'kind') { super(reason) }
}

function resultCode(failure: unknown): string {
  if (failure instanceof BrokerRefusal) return failure.reason
  const code = typeof failure === 'object' && failure !== null && 'code' in failure ? failure.code : undefined
  switch (code) {
    case 'FS_NOT_FOUND': case 'ENOENT': return 'absent'
    case 'FS_STALE_VERSION': return 'stale'
    case 'FS_NOT_OBSERVED': case 'EEXIST': return 'exists'
    case 'FS_SANDBOX_DENIED': case 'FS_PERMISSION_DENIED': case 'EACCES': return 'denied'
    case 'FS_TOO_LARGE': return 'size'
    case 'FS_NOT_DIRECTORY': case 'FS_NOT_REGULAR_FILE': return 'kind'
    default: return 'io'
  }
}

async function expectedVersion(
  files: ManagedProcessFiles, target: FsTarget, supplied: string, signal: AbortSignal,
): Promise<FsVersion> {
  const current = await files.attributes(target, signal)
  if (current?.version !== supplied) throw new BrokerRefusal('stale')
  return current.version
}

async function intent(
  files: ManagedProcessFiles, target: FsTarget, supplied: string | null, signal: AbortSignal,
): Promise<FsWriteIntent> {
  return supplied === null ? { kind: 'createIfAbsent' }
    : { kind: 'replaceIfVersion', version: await expectedVersion(files, target, supplied, signal) }
}

async function dispatch(
  files: ManagedProcessFiles, line: string, policy: SandboxExecutionPolicy, signal: AbortSignal,
): Promise<unknown> {
  const request = schema.parse(JSON.parse(line))
  // The protocol speaks relative paths only. Resolution and every operation run under the provider's own authority.
  for (const name of [request.path, ...request.action === 'rename' ? [request.destination] : []]) {
    if (posix.isAbsolute(name) || name.includes('\0') || name.split('/').includes('..') || !name.isWellFormed()) {
      throw new BrokerRefusal('denied')
    }
  }
  const target = await files.reader.resolve(request.path, { signal })
  switch (request.action) {
    case 'stat': {
      try {
        return await files.attributes(target, signal) ?? null
      } catch (error: unknown) {
        // Verified readers hide links, mount crossings, and non-regular filesystem objects from workloads.
        if (resultCode(error) === 'denied') return null
        throw error
      }
    }
    case 'list': {
      const entries = await files.reader.listDir(target, signal)
      if (entries.length > MAX_LIST) throw new BrokerRefusal('size')
      return entries.map(entry => [entry.name, entry.type])
    }
    case 'read': {
      await expectedVersion(files, target, request.version, signal)
      const bytes = await files.reader.readByteRange(target, request, signal)
      await expectedVersion(files, target, request.version, signal)
      return Buffer.from(bytes).toString('base64')
    }
    case 'write': {
      const bytes = Buffer.from(request.data, 'base64')
      if (bytes.byteLength > MAX_FILE) throw new BrokerRefusal('size')
      return files.write(target, bytes, await intent(files, target, request.version, signal), request.mode, signal, policy)
    }
    case 'mkdir': await files.mkdir(target, signal, policy); return null
    case 'remove':
      await files.remove(target, await expectedVersion(files, target, request.version, signal), request.directory, signal, policy)
      return null
    case 'rename': {
      const dest = await files.reader.resolve(request.destination, { signal })
      await files.rename(target, dest, await expectedVersion(files, target, request.version, signal),
        await intent(files, dest, request.destinationVersion, signal), signal, policy)
      return null
    }
  }
}

function inside(root: string, child: string): boolean { return child === root || child.startsWith(root + '/') }

function mountedPath(value: string): string {
  return value.replace(/\\([0-7]{3})/gu, (_all, octal: string) => String.fromCharCode(Number.parseInt(octal, 8)))
}

/**
 * Verify an administrator-provisioned runtime image with no recursive host mounts.
 * @param configured - absolute filesystem path to the image.
 * @param forbidden - managed workspace root and Harness home that the image must not contain.
 * @returns Physical runtime image directory.
 */
export async function verifyLinuxImage(configured: string, forbidden: readonly string[]): Promise<string> {
  if (process.platform !== 'linux' || !['x64', 'arm64'].includes(process.arch) || process.geteuid?.() === 0
    || !posix.isAbsolute(configured) || !posix.isAbsolute(worker)) throw new Error('Linux managed execution requires an unprivileged Linux Host.')
  const runtime = await realpath(configured)
  if (runtime === '/' || forbidden.some(root => inside(root, runtime) || inside(runtime, root))) {
    throw new Error('The runtime image overlaps trusted Host or Session storage.')
  }
  if (!(await stat(runtime)).isDirectory()) throw new Error('The Linux runtime image must be a directory.')
  const mounts = await readlink('/proc/self/ns/mnt')
  if (!mounts.startsWith('mnt:[')) throw new Error('Linux mount namespace identity is unavailable.')
  const { readFile } = await import('node:fs/promises')
  const table = await readFile('/proc/self/mountinfo', 'utf8')
  if (table.split('\n').some((line) => {
    const encoded = line.split(' ')[4]
    if (encoded === undefined) return false
    const path = mountedPath(encoded)
    return path !== runtime && inside(runtime, path)
  })) throw new Error('The Linux runtime image contains a nested mount.')
  for (const name of ['workspace', 'tmp', 'proc', 'dev']) {
    const absolute = posix.join(runtime, name)
    if (await realpath(absolute) !== absolute || !(await stat(absolute)).isDirectory()) {
      throw new Error(`The Linux runtime image requires a regular /${name} directory.`)
    }
  }
  return runtime
}

/**
 * Verify a trusted executable inside the runtime image.
 * @param runtime - canonical image directory.
 * @param command - absolute path in the child namespace.
 * @returns The checked namespace executable.
 */
export async function linuxImageCommand(runtime: string, command: string): Promise<string> {
  if (!posix.isAbsolute(command) || posix.normalize(command) !== command
    || ['/workspace', '/tmp', '/proc', '/dev'].some(d => inside(d, command))) throw new Error('Invalid Linux runtime executable.')
  const target = await realpath(runtime + command)
  const info = await stat(target)
  if (!inside(runtime, target) || !info.isFile() || (info.mode & 0o111) === 0) {
    throw new Error('The executable must reside in the Linux runtime image.')
  }
  return command
}

/** Requested workload in the already verified image. */
export interface LinuxWorkload {
  /** Trusted image executable followed by literal workload arguments. */
  readonly argv: readonly [string, ...string[]]
  /** Directory in the mounted Session view. */
  readonly cwd: string
  /** Whether to allocate a private pseudo-terminal. */
  readonly terminal?: { readonly cols: number; readonly rows: number }
  /** Request a read-only projection even when the Session permits writes. */
  readonly readOnly?: boolean
  /** Maximum process lifetime. */
  readonly timeoutMs: number
  /** Combined output cap across both pipes. */
  readonly maxOutputBytes: number
}

/** One live native workload with its output and teardown ownership. */
export interface LinuxProcess {
  /** Native supervisor pid. */
  readonly pid: number
  /** Input connected to the child. */
  readonly stdin: Writable
  /** Raw workload stdout. */
  readonly stdout: Readable
  /** Raw workload stderr. */
  readonly stderr: Readable
  /** Resolves after the PID namespace enters the verified runtime. */
  readonly ready: Promise<void>
  /** Settles after the native owner exits and its projection is detached. */
  readonly done: Promise<{ exitCode: number | null; signal: NodeJS.Signals | null }>
  /**
   * Change an attached pseudo-terminal's size.
   * @param cols - terminal columns.
   * @param rows - terminal rows.
   */
  resize(cols: number, rows: number): Promise<void>
  /**
   * Cancel and drain the workload and its namespace.
   * @returns Once the native owner has settled.
   */
  close(): Promise<void>
}

/** Session-owned process factory sharing the managed storage with tools and editors. */
export class LinuxSessionRuntime {
  private readonly processes = new Set<LinuxProcess>()
  private readonly lifetime = new AbortController()
  private permissions = new AbortController()

  constructor(
    private readonly runtime: string,
    private readonly authority: SessionWorkspaceAuthority,
    private readonly files: ManagedProcessFiles,
    private readonly resolvePolicy: () => SandboxExecutionPolicy,
  ) {}

  /**
   * Resolve a proposed cwd in the verified Session and translate it to the private mount.
   * @param requested - relative Session path, Host Session path or virtual /workspace path.
   * @param signal - caller cancellation.
   * @returns Absolute cwd in the native namespace.
   */
  async cwd(requested: string | undefined, signal: AbortSignal): Promise<string> {
    const pathname = requested === undefined ? '.'
      : !inside(this.authority.root, requested) && inside(virtualRoot, requested)
        ? requested.slice(virtualRoot.length + 1) || '.' : requested
    const target = await this.files.reader.resolve(pathname, { signal })
    if ((await this.files.attributes(target, signal))?.type !== 'directory') throw new Error('The Session working directory is unavailable.')
    const relative = posix.relative(this.authority.root, target.displayPath)
    return posix.join(virtualRoot, relative)
  }

  /**
   * Start an executable using only the managed projection, read-only runtime and private temporary storage.
   * Load the native pipe reader before allocating the workload so the Preview can import the Web bundle independently.
   * @param request - bounded workload properties.
   * @param signal - caller cancellation for the workload.
   * @returns Native owner and streams.
   */
  async start(request: LinuxWorkload, signal: AbortSignal): Promise<LinuxProcess> {
    const timeout = AbortSignal.timeout(request.timeoutMs)
    const controller = new AbortController()
    const active = AbortSignal.any([
      this.authority.signal, this.lifetime.signal, this.permissions.signal, signal, timeout, controller.signal,
    ])
    const { createInterface } = await import('node:readline')
    await this.authority.verify(active)
    active.throwIfAborted()
    if (this.processes.size >= 8) throw new Error('The Session process limit has been reached.')
    const sessionPolicy = this.resolvePolicy()
    const policy: SandboxExecutionPolicy = request.readOnly === true ? { ...sessionPolicy, mode: 'read-only' } : sessionPolicy
    const child = spawn('/usr/bin/unshare', ['--user', '--map-root-user', '--mount', '--propagation', 'private', '--',
      '/usr/bin/python3', '-I', '-B', worker, this.runtime, request.cwd,
      policy.mode === 'read-only' ? 'ro' : 'rw',
      request.terminal === undefined ? 'pipe' : `${request.terminal.cols}x${request.terminal.rows}`, ...request.argv],
    { env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe'] })
    const broker = child.stdio[3]
    const control = child.stdio[4]
    if (!(broker instanceof Socket) || !(control instanceof Socket)) {
      child.kill('SIGKILL')
      throw new Error('The native Linux owner did not open private control pipes.')
    }
    const ready = Promise.withResolvers<void>()
    const exited = Promise.withResolvers<{ exitCode: number | null; signal: NodeJS.Signals | null }>()
    const closed = Promise.withResolvers<void>()
    ready.promise.catch(() => { /* callers observe the original promise */ })
    let nativeExit: number | undefined
    let nativeStopped = false
    let nativeStarted = false
    let fault: unknown
    let bytes = 0
    let stopping = false
    let settled = false
    let checking = false
    let killTimer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      if (stopping || settled) return
      stopping = true
      control.end()
      killTimer = setTimeout(() => { child.kill('SIGKILL') }, 12_000)
      killTimer.unref()
    }
    const check = async () => {
      await this.authority.verify(active)
      active.throwIfAborted()
      if (this.resolvePolicy().mode !== sessionPolicy.mode) throw new Error('The Session permission mode changed.')
    }
    const guard = setInterval(() => {
      if (stopping || active.aborted || checking) return
      checking = true
      void check().catch((reason: unknown) => { controller.abort(reason) }).finally(() => { checking = false })
    }, 250)
    guard.unref()
    active.addEventListener('abort', stop, { once: true })
    if (active.aborted) stop()
    const count = (chunk: Buffer) => {
      bytes += chunk.byteLength
      if (bytes > request.maxOutputBytes) controller.abort(new Error('The Linux workload exceeded its output limit.'))
    }
    child.stdout.on('data', count)
    child.stderr.on('data', count)
    child.stdin.on('error', () => { /* native exit closes input */ })
    const onFault = (error: unknown) => { fault = error; stop() }
    broker.on('error', (error: unknown) => { if (!stopping) onFault(error) })
    control.on('error', (error: unknown) => { if (!stopping) onFault(error) })
    child.once('error', onFault)
    const protocol = (async () => {
      for await (const line of createInterface({ input: broker })) {
        if (line.length > MAX_FRAME) throw new Error('The managed filesystem worker exceeded its message limit.')
        const reply = await check().then(() => dispatch(this.files, line, policy, active))
          .then(value => ({ value }), (error: unknown) => ({ error: resultCode(error) }))
        if (!broker.write(JSON.stringify(reply) + '\n')) await once(broker, 'drain', { signal: active })
      }
    })()
    void protocol.catch((error: unknown) => { if (!stopping) onFault(error) })
    const statuses = (async () => {
      for await (const line of createInterface({ input: control })) {
        if (line === 'started') {
          nativeStarted = true
          ready.resolve()
        }
        else if (line === 'stopped') nativeStopped = true
        else if (/^exited (?:[0-9]+|-[0-9]+)$/u.test(line)) nativeExit = Number(line.slice(7))
        else throw new Error('The native owner returned an invalid lifecycle status.')
      }
    })()
    void statuses.catch((error: unknown) => { if (!stopping) onFault(error) })

    const process: LinuxProcess = {
      pid: child.pid ?? -1, stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, ready: ready.promise, done: exited.promise,
      async resize(cols, rows) {
        if (request.terminal === undefined || stopping || settled || cols < 2 || cols > 65535 || rows < 1 || rows > 65535
          || !Number.isInteger(cols) || !Number.isInteger(rows)) throw new Error('The private terminal cannot apply these dimensions.')
        const dimensions = Buffer.alloc(4)
        dimensions.writeUInt16LE(cols, 0)
        dimensions.writeUInt16LE(rows, 2)
        await new Promise<void>((resolve, reject) => { control.write(dimensions, (error) => { if (error) reject(error); else resolve() }) })
      },
      async close() { stop(); await closed.promise },
    }
    this.processes.add(process)
    exited.promise.catch(() => { /* callers observe the original promise */ })
    closed.promise.catch(() => { /* callers observe explicit teardown */ })
    child.once('close', (_code, signal) => {
      settled = true
      active.removeEventListener('abort', stop)
      clearInterval(guard)
      clearTimeout(killTimer)
      this.processes.delete(process)
      void statuses.catch((error: unknown) => { fault ??= error }).then(() => {
        const unconfirmed = nativeExit === undefined && !nativeStopped
        const teardownError = unconfirmed && (stopping || nativeStarted) ? new Error('Linux namespace cleanup was not confirmed.') : undefined
        const failure = teardownError ?? fault ?? (active.aborted ? active.reason
          : unconfirmed ? new Error('The Linux process did not report a verified outcome.') : undefined)
        if (failure !== undefined) {
          ready.reject(failure)
          exited.reject(failure)
        } else {
          ready.reject(new Error('The Linux process closed before startup.'))
          exited.resolve({ exitCode: nativeExit ?? null, signal })
        }
        if (teardownError !== undefined) {
          closed.reject(teardownError)
          this.lifetime.abort(teardownError)
        } else closed.resolve()
      })
    })
    return process
  }

  /** Abort in-flight filesystem requests and tear down workloads admitted under the previous sandbox mode. */
  permissionChanged(): void {
    const previous = this.permissions
    this.permissions = new AbortController()
    previous.abort(new Error('The Session sandbox mode changed.'))
  }

  /**
   * Revoke and drain every live workload in the Session.
   * @returns When every native owner has settled.
   */
  async close(): Promise<void> {
    this.lifetime.abort()
    await Promise.all([...this.processes].map(process => process.close()))
  }
}
