/** Descriptor-verified filesystem reads for one Linux Session. */
import { constants, fstatSync, type BigIntStats } from 'node:fs'
import { open, readdir, type FileHandle } from 'node:fs/promises'
import { posix } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { FsError, FsTargetKey, FsVersion } from '@alakai-harness/alakai-fs'
import type {
  FsDirEntry, FsInfo, FsTarget, FsWriteIntent, FsWriteOutcome, SessionFileReader, SessionReadAuthority,
} from '@alakai-harness/alakai-fs'
import type { SandboxExecutionPolicy, SandboxMode } from '@alakai-harness/alakai-sandbox'
import { LinuxPathAccess, linuxScopeDenied } from './linux-path-access.ts'
import type { LinuxPath } from './linux-path-access.ts'

const TEXT_LIMIT = 32 * 1024 * 1024
const BINARY_SAMPLE_BYTES = 8192
const READ_CHUNK_BYTES = 64 * 1024
const WATCH_INTERVAL_MS = 250
const O_TMPFILE = 0x410000

const inodeOf = (info: BigIntStats): bigint => BigInt.asUintN(64, info.ino)
const identityOf = (info: BigIntStats): string => `${info.dev}:${inodeOf(info)}:${info.birthtimeNs}`

function versionOf(info: BigIntStats): FsVersion {
  return FsVersion(`${identityOf(info)}:${info.ctimeNs}:${info.mtimeNs}:${info.size}:${info.nlink}`)
}

function permitted(info: BigIntStats): boolean {
  return info.isDirectory() || (info.isFile() && info.nlink === 1n)
}

function metadata(info: BigIntStats): FsInfo {
  const version = versionOf(info)
  if (info.isDirectory()) return { type: 'directory', version }
  return { type: 'file', version, ...info.size <= BigInt(Number.MAX_SAFE_INTEGER) ? { size: Number(info.size) } : {} }
}

function stale(): FsError {
  return new FsError('The Linux Session file changed during the operation.', 'FS_STALE_VERSION')
}

function wholeLimit(): FsError {
  return new FsError('The Linux Session file exceeds the read limit.', 'FS_TOO_LARGE')
}

function unsupported(): Promise<never> {
  return Promise.reject(new FsError('The verified Linux Session filesystem cannot modify existing files.', 'FS_SANDBOX_DENIED'))
}

interface WatchSample {
  readonly directory: string
  readonly version: string | undefined
}

async function readWindow(file: FileHandle, offset: number, length: number, signal: AbortSignal): Promise<Buffer> {
  const chunks: Buffer[] = []
  let bytes = 0
  while (bytes < length) {
    signal.throwIfAborted()
    const chunk = Buffer.allocUnsafe(Math.min(READ_CHUNK_BYTES, length - bytes))
    const { bytesRead } = await file.read(chunk, 0, chunk.length, offset + bytes)
    if (bytesRead === 0) break
    chunks.push(chunk.subarray(0, bytesRead))
    bytes += bytesRead
  }
  return Buffer.concat(chunks, bytes)
}

/** A Session filesystem that reads and publishes under its verified root descriptor. */
export class LinuxSessionReader implements SessionFileReader {
  private readonly paths: LinuxPathAccess
  private readonly identity: NonNullable<SessionReadAuthority['rootIdentity']>
  private readonly targets = new WeakMap<FsTarget, string>()

  constructor(private readonly authority: SessionReadAuthority, private readonly defaultMode: SandboxMode = 'read-only') {
    if (authority.rootIdentity === undefined || authority.readPinnedText !== undefined
      || !posix.isAbsolute(authority.root) || authority.root === '/' || posix.normalize(authority.root) !== authority.root
      || authority.root.endsWith('/') || !authority.root.isWellFormed() || authority.root.includes('\0')) throw linuxScopeDenied()
    this.identity = { ...authority.rootIdentity }
    this.paths = LinuxPathAccess.prepare()
  }

  /**
   * Produce a reader-owned target after checking the requested lexical path and Session grant.
   * @param value - Absolute path under the Session root or a path relative to the working directory.
   * @param options - Optional working directory and cancellation signal.
   * @returns An opaque target to verify physically when used.
   */
  async resolve(value: string, options?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget> {
    const signal = this.active(options?.signal)
    const cwd = options?.cwd ?? this.authority.root
    if (!this.inside(cwd) || value === '' || value.includes('\0') || !value.isWellFormed()
      || cwd.includes('\0') || !cwd.isWellFormed() || cwd.split('/').includes('..')
      || value.split('/').includes('..')) throw linuxScopeDenied()
    const path = posix.resolve(cwd, value)
    if (!this.inside(path)) throw linuxScopeDenied()
    await this.verify(signal)
    return this.target(path)
  }

  processPath(target: FsTarget): string {
    this.authority.signal.throwIfAborted()
    const path = this.targets.get(target)
    if (path === undefined) throw linuxScopeDenied()
    return path
  }

  fileUrl(target: FsTarget): string { return pathToFileURL(this.processPath(target)).href }

  contains(parent: FsTarget, child: FsTarget): boolean {
    const root = this.processPath(parent)
    const path = this.processPath(child)
    return path === root || path.startsWith(root + '/')
  }

  stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined> {
    return this.withEntry(target, signal, async (_entry, info) => metadata(info))
  }

  async lstat(path: string, opts?: { cwd?: string }, signal?: AbortSignal): Promise<FsInfo | undefined> {
    return this.stat(await this.resolve(path, { ...opts, ...signal === undefined ? {} : { signal } }), signal)
  }

  async readText(target: FsTarget, signal?: AbortSignal): Promise<string> {
    const active = this.active(signal)
    const bytes = await this.readBytes(target, active, TEXT_LIMIT)
    active.throwIfAborted()
    if (bytes.subarray(0, BINARY_SAMPLE_BYTES).includes(0)) throw new FsError('The Session file is binary.', 'FS_NOT_TEXT')
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch (cause: unknown) {
      throw new FsError('The Session file is not valid UTF-8 text.', 'FS_NOT_TEXT', { cause })
    }
  }

  async streamText(target: FsTarget, signal?: AbortSignal): Promise<AsyncIterable<string>> {
    return this.readStream(target, this.active(signal))
  }

  private async *readStream(target: FsTarget, signal: AbortSignal): AsyncIterable<string> {
    const text = await this.readText(target, signal)
    signal.throwIfAborted()
    yield text
  }

  async readBytes(target: FsTarget, signal: AbortSignal | undefined, maxBytes: number): Promise<Buffer> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw wholeLimit()
    return this.readFile(target, signal, async (file, info, active) => {
      if (info.size > BigInt(maxBytes)) throw wholeLimit()
      const bytes = await readWindow(file, 0, Number(info.size), active)
      if (BigInt(bytes.length) !== info.size) throw stale()
      return bytes
    })
  }

  async readByteRange(target: FsTarget, range: { offset: number; length: number }, signal?: AbortSignal): Promise<Buffer> {
    const { offset, length } = range
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0
      || !Number.isSafeInteger(offset + length)) throw wholeLimit()
    return this.readFile(target, signal, (file, _info, active) => readWindow(file, offset, length, active))
  }

  async listDir(target: FsTarget, signal?: AbortSignal): Promise<FsDirEntry[]> {
    const path = this.processPath(target)
    const active = this.active(signal)
    const children = await this.withEntry(target, active, (entry, info) => {
      if (!info.isDirectory()) throw new FsError('The Session path is not a directory.', 'FS_NOT_DIRECTORY')
      return this.directoryEntries(entry, path, active)
    })
    active.throwIfAborted()
    if (children === undefined) throw new FsError('The Session directory was not found.', 'FS_NOT_FOUND')
    return children
  }

  async watch(target: FsTarget, changed: (error?: Error) => void, signal: AbortSignal): Promise<() => Promise<void>> {
    const path = this.processPath(target)
    const stop = new AbortController()
    const stopped = AbortSignal.any([signal, stop.signal])
    const active = this.active(stopped)
    const directory = (await this.stat(target, active))?.type === 'directory'
    const container = directory ? target : this.target(posix.dirname(path))
    const sample = (): Promise<WatchSample> => this.sampleWatch(container, directory ? undefined : posix.basename(path), active)
    const initial = await sample()
    active.throwIfAborted()
    const completion = this.pollWatch(initial, sample, changed, active, stopped)
      .then(() => undefined, (error: unknown) => ({ error }))
    return async () => {
      stop.abort()
      const failure = await completion
      if (failure !== undefined) throw failure.error
    }
  }

  /**
   * Create a new file directly in the verified root using unnamed staging and exclusive publication.
   * @param target - Owned target with a previously unused basename in the Session root.
   * @param content - UTF-8 file contents, up to the Session text limit.
   * @param expected - Optional creation intent. Replacement requires a different transaction guarantee.
   * @param signal - Cancellation before publication.
   * @param policy - Session permission policy for the call.
   * @returns The created file's revision and diff basis.
   */
  async writeText(
    target: FsTarget, content: string, expected?: FsWriteIntent, signal?: AbortSignal, policy?: SandboxExecutionPolicy,
  ): Promise<FsWriteOutcome> {
    const path = this.processPath(target)
    if (posix.dirname(path) !== this.authority.root || (policy?.mode ?? this.defaultMode) === 'read-only'
      || expected?.kind === 'replaceIfVersion') throw linuxScopeDenied()
    if (Buffer.byteLength(content, 'utf8') > TEXT_LIMIT) throw wholeLimit()
    const active = this.active(signal)
    await this.verify(active)
    using root = this.paths.root(this.authority.root)
    this.checkRoot(root)
    await using file = await open(root.handlePath, O_TMPFILE | constants.O_RDWR, 0o600).catch((cause: unknown) => {
      throw linuxScopeDenied(cause)
    })
    await file.writeFile(content, 'utf8')
    await file.sync()
    await this.verify(active)
    using current = this.paths.root(this.authority.root)
    this.checkRoot(current)
    active.throwIfAborted()
    if (!this.paths.publishNewFile(file.fd, current, posix.basename(path))) {
      throw new FsError('The new Session file needs an unused destination.', 'FS_NOT_OBSERVED')
    }
    return {
      operation: 'create',
      version: versionOf(fstatSync(file.fd, { bigint: true })),
      before: null,
      after: content.replace(/\r\n|\r/gu, '\n'),
    }
  }

  readonly editText = unsupported
  readonly patchText = unsupported
  readonly deleteFile = unsupported
  readonly moveFile = unsupported

  private async pollWatch(
    previous: WatchSample, sample: () => Promise<WatchSample>, changed: (error?: Error) => void,
    active: AbortSignal, stopped: AbortSignal,
  ): Promise<void> {
    while (true) {
      let current: WatchSample
      try {
        await delay(WATCH_INTERVAL_MS, undefined, { signal: active, ref: false })
        current = await sample()
        active.throwIfAborted()
        if (current.directory !== previous.directory) throw linuxScopeDenied()
      } catch (error: unknown) {
        if (!stopped.aborted) changed(linuxScopeDenied(error))
        return
      }
      if (current.version !== previous.version) changed()
      previous = current
    }
  }

  private async sampleWatch(container: FsTarget, name: string | undefined, signal: AbortSignal): Promise<WatchSample> {
    const path = this.processPath(container)
    const snapshot = await this.withEntry(container, signal, async (entry, info) => {
      if (!info.isDirectory()) throw linuxScopeDenied()
      const directory = identityOf(info)
      if (name === undefined) {
        const children = await this.directoryEntries(entry, path, signal)
        return { directory, version: JSON.stringify([versionOf(info), ...children.map(child => [child.name, child.version])]) }
      }
      using watched = this.paths.entry(entry, name)
      const file = watched?.stat()
      if (file !== undefined && (!file.isFile() || !permitted(file))) throw linuxScopeDenied()
      return { directory, version: file === undefined ? undefined : versionOf(file) }
    })
    signal.throwIfAborted()
    if (snapshot === undefined) throw linuxScopeDenied()
    return snapshot
  }

  private async directoryEntries(entry: LinuxPath, path: string, signal: AbortSignal): Promise<FsDirEntry[]> {
    const result: FsDirEntry[] = []
    for (const rawName of await readdir(entry.handlePath, { encoding: 'buffer' })) {
      signal.throwIfAborted()
      const name = rawName.toString('utf8')
      if (!Buffer.from(name).equals(rawName)) continue
      try {
        using child = this.paths.entry(entry, name)
        const childInfo = child?.stat()
        if (childInfo === undefined || !permitted(childInfo)) continue
        result.push({ ...metadata(childInfo), name, target: this.target(posix.join(path, name)) })
      } catch (error: unknown) {
        if (!(error instanceof FsError) || error.code !== 'FS_SANDBOX_DENIED') throw error
      }
    }
    return result.sort((left, right) => left.name.localeCompare(right.name))
  }

  private inside(path: string): boolean {
    return path === this.authority.root || path.startsWith(this.authority.root + '/')
  }

  private target(path: string): FsTarget {
    const target = Object.freeze({ displayPath: path, targetKey: FsTargetKey(path) })
    this.targets.set(target, path)
    return target
  }

  private active(signal?: AbortSignal): AbortSignal {
    return signal === undefined ? this.authority.signal : AbortSignal.any([signal, this.authority.signal])
  }

  private async verify(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted()
    await this.authority.verify(signal)
    signal.throwIfAborted()
  }

  private checkRoot(root: LinuxPath): void {
    const info = root.stat()
    if (!info.isDirectory() || info.dev.toString() !== this.identity.device || inodeOf(info).toString() !== this.identity.inode
      || info.birthtimeNs.toString() !== this.identity.birthtimeNs) throw linuxScopeDenied()
  }

  private async withEntry<T>(
    target: FsTarget, signal: AbortSignal | undefined,
    operation: (entry: LinuxPath, info: BigIntStats, active: AbortSignal) => Promise<T>,
  ): Promise<T | undefined> {
    const active = this.active(signal)
    const path = posix.relative(this.authority.root, this.processPath(target)) || '.'
    await this.verify(active)
    using root = this.paths.root(this.authority.root)
    this.checkRoot(root)
    using entry = this.paths.entry(root, path)
    const info = entry?.stat()
    if (info !== undefined && !permitted(info)) throw linuxScopeDenied()
    const result = entry === undefined || info === undefined ? undefined : await operation(entry, info, active)
    await this.verify(active)
    using currentRoot = this.paths.root(this.authority.root)
    this.checkRoot(currentRoot)
    using current = this.paths.entry(currentRoot, path)
    if (current === undefined) {
      if (entry !== undefined) throw stale()
      return undefined
    }
    const actual = current.stat()
    if (info === undefined || !permitted(actual) || versionOf(actual) !== versionOf(info)) throw stale()
    return result
  }

  private async readFile<T>(
    target: FsTarget, signal: AbortSignal | undefined,
    operation: (file: FileHandle, info: BigIntStats, active: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const active = this.active(signal)
    const result = await this.withEntry(target, active, async (entry, info) => {
      if (!info.isFile()) throw new FsError('The Session path is not a regular file.', 'FS_NOT_REGULAR_FILE')
      await using file = await open(entry.handlePath, constants.O_RDONLY | constants.O_NONBLOCK)
      active.throwIfAborted()
      if (versionOf(await file.stat({ bigint: true })) !== versionOf(info)) throw stale()
      const value = await operation(file, info, active)
      if (versionOf(await file.stat({ bigint: true })) !== versionOf(info)) throw stale()
      return value
    })
    active.throwIfAborted()
    if (result === undefined) throw new FsError('The Session file was not found.', 'FS_NOT_FOUND')
    return result
  }
}
