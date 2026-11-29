/** Descriptor-verified filesystem operations for one Linux Session. */
import { randomUUID } from 'node:crypto'
import { constants, fstatSync, mkdirSync, type BigIntStats } from 'node:fs'
import { open, readdir, type FileHandle } from 'node:fs/promises'
import { posix } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { FsError, FsTargetKey, FsVersion } from '@alakai-harness/alakai-fs'
import type {
  FsDeleteOutcome, FsDirEntry, FsEditOutcome, FsEditRequest, FsInfo, FsMoveOutcome, FsTarget, FsWriteIntent, FsWriteOutcome,
  ManagedProcessFiles, SessionFileReader, SessionReadAuthority,
} from '@alakai-harness/alakai-fs'
import { applyLiteralEdit, decodeEditBasis, patchFileText, restoreLineEndings } from '@alakai-harness/alakai-fs-local'
import type { SandboxExecutionPolicy, SandboxMode } from '@alakai-harness/alakai-sandbox'
import type { LinuxManagedWorkspace } from './linux-managed-workspace.ts'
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

interface WatchSample {
  readonly directory: string
  readonly version: string | undefined
}

interface ManagedEntry {
  readonly path: string
  readonly parent: LinuxPath
  readonly parentIdentity: string
  readonly name: string
  readonly info: BigIntStats | undefined
  readonly allowDirectory: boolean
}

type EditBasis = ReturnType<typeof decodeEditBasis>

function requireObservedFile(info: BigIntStats | undefined, expected?: { version: FsVersion }): BigIntStats {
  if (info === undefined || (expected !== undefined && expected.version !== versionOf(info))) throw stale()
  return info
}

function checkWriteIntent(info: BigIntStats | undefined, expected?: FsWriteIntent): void {
  if (expected?.kind === 'replaceIfVersion') requireObservedFile(info, expected)
  if (expected?.kind === 'createIfAbsent' && info !== undefined) {
    throw new FsError('The new Session file needs an unused destination.', 'FS_NOT_OBSERVED')
  }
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

  /** Byte-level operations for the broker; all mutations share the same managed writer. */
  readonly processFiles: ManagedProcessFiles = {
    reader: this,
    attributes: (target, signal) => this.withEntry(target, signal, async (_entry, info) => ({
      ...metadata(info), mode: Number(info.mode & 0o755n),
    })),
    write: (target, bytes, expected, mode, signal, policy) =>
      this.managedMutation([target], signal, policy, async (managed, [entry], active) => {
        checkWriteIntent(entry.info, expected)
        return this.publishManagedFile(managed, entry, bytes, BigInt(mode), [entry], active, version => version)
      }),
    mkdir: (target, signal, policy) =>
      this.managedMutation([target], signal, policy, async (managed, [entry], active) => {
        checkWriteIntent(entry.info, { kind: 'createIfAbsent' })
        await this.managedCommit(managed, [entry], active, () => {
          mkdirSync(`${entry.parent.handlePath}/${entry.name}`, { mode: 0o700 })
        })
      }, true),
    remove: (target, expected, directory, signal, policy) =>
      this.managedMutation([target], signal, policy, async (managed, [entry], active) => {
        const info = requireObservedFile(entry.info, { version: expected })
        if (info.isDirectory() !== directory) throw linuxScopeDenied()
        await this.managedCommit(managed, [entry], active, () => this.paths.removeFile(entry.parent, entry.name, directory))
      }, true),
    rename: (source, destination, expectedSource, expectedDestination, signal, policy) =>
      this.managedMutation([source, destination], signal, policy, async (managed, [from, to], active) => {
        requireObservedFile(from.info, { version: expectedSource })
        checkWriteIntent(to.info, expectedDestination)
        await this.managedCommit(managed, [from, to], active, () => this.paths.replaceFile(from.parent, from.name, to.parent, to.name))
      }, true),
  }

  constructor(
    private readonly authority: SessionReadAuthority,
    private readonly defaultMode: SandboxMode = 'read-only',
    private readonly managed?: LinuxManagedWorkspace,
    private readonly diffBasisMaxBytes = TEXT_LIMIT,
  ) {
    if (authority.rootIdentity === undefined || authority.readPinnedText !== undefined
      || !posix.isAbsolute(authority.root) || authority.root === '/' || posix.normalize(authority.root) !== authority.root
      || authority.root.endsWith('/') || !authority.root.isWellFormed() || authority.root.includes('\0')) throw linuxScopeDenied()
    this.identity = { ...authority.rootIdentity }
    this.paths = LinuxPathAccess.prepare()
    if (managed !== undefined) {
      using root = managed.sessionRoot(authority.root)
      this.checkRoot(root)
    }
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
   * Publish text in the managed workspace, or exclusively create an unused direct child in an ordinary root.
   * @param target - Reader-owned destination.
   * @param content - UTF-8 file contents, up to the Session text limit.
   * @param expected - Optional revision or create-if-absent guard.
   * @param signal - Cancellation before publication.
   * @param policy - Session permission policy for the call.
   * @returns The committed revision and diff basis.
   */
  async writeText(
    target: FsTarget, content: string, expected?: FsWriteIntent, signal?: AbortSignal, policy?: SandboxExecutionPolicy,
  ): Promise<FsWriteOutcome> {
    if (this.managed !== undefined) {
      return this.managedMutation([target], signal, policy, async (managed, [entry], active) => {
        checkWriteIntent(entry.info, expected)
        const before = Buffer.byteLength(content, 'utf8') < this.diffBasisMaxBytes ? await this.diffBasis(entry, active) : null
        const version = await this.publishManagedFile(managed, entry, content, entry.info?.mode, [entry], active, version => version)
        return { operation: entry.info === undefined ? 'create' : 'update', version, before, after: this.normalize(content) }
      })
    }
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

  editText(
    target: FsTarget, edit: FsEditRequest, expected?: { version: FsVersion }, signal?: AbortSignal,
    sandboxPolicy?: SandboxExecutionPolicy,
  ): Promise<FsEditOutcome> {
    return this.editManaged(target, expected, signal, sandboxPolicy,
      before => applyLiteralEdit(before, edit.oldString, edit.newString, edit.replaceAll, target.displayPath).content)
  }

  patchText(
    target: FsTarget, hunks: Parameters<SessionFileReader['patchText']>[1], expected?: { version: FsVersion },
    signal?: AbortSignal, sandboxPolicy?: SandboxExecutionPolicy,
  ): Promise<FsEditOutcome> {
    return this.editManaged(target, expected, signal, sandboxPolicy, before => patchFileText(target.displayPath, before, hunks))
  }

  deleteFile(
    target: FsTarget, expected?: { version: FsVersion }, signal?: AbortSignal, sandboxPolicy?: SandboxExecutionPolicy,
  ): Promise<FsDeleteOutcome> {
    return this.managedMutation([target], signal, sandboxPolicy, async (managed, [entry], active) => {
      requireObservedFile(entry.info, expected)
      const before = await this.diffBasis(entry, active)
      await this.managedCommit(managed, [entry], active, () => { this.paths.removeFile(entry.parent, entry.name) })
      return { before }
    })
  }

  moveFile(
    source: FsTarget, destination: FsTarget, options: Parameters<SessionFileReader['moveFile']>[2],
    signal?: AbortSignal, sandboxPolicy?: SandboxExecutionPolicy,
  ): Promise<FsMoveOutcome> {
    return this.managedMutation([source, destination], signal, sandboxPolicy, async (managed, [from, to], active) => {
      if (from.path === to.path) throw new FsError('The Session move requires distinct entries.', 'FS_SAME_TARGET')
      const sourceInfo = requireObservedFile(from.info, options.expectedSource)
      checkWriteIntent(to.info, options.expectedDestination)
      const original = await this.editBasis(from, sourceInfo, active)
      const after = options.hunks === undefined ? original.content : patchFileText(from.path, original.content, options.hunks)
      const content = restoreLineEndings(after, original.lineEndings)
      const before = Buffer.byteLength(content, 'utf8') < this.diffBasisMaxBytes ? await this.diffBasis(to, active) : null
      const sourceBefore = Buffer.byteLength(original.content, 'utf8') < this.diffBasisMaxBytes ? original.content : null
      return this.publishManagedFile(managed, to, content, sourceInfo.mode, [from, to], active, (version) => {
        const result = { sourceBefore, destination: { operation: to.info === undefined ? 'create' as const : 'update' as const,
          version, before, after } }
        try {
          this.paths.removeFile(from.parent, from.name)
          return { ...result, sourceDeleted: true }
        } catch (error: unknown) {
          if (!(error instanceof FsError)) throw error
          return { ...result, sourceDeleted: false, sourceFailure: { code: error.code, message: error.message } }
        }
      })
    })
  }

  private editManaged(
    target: FsTarget, expected: { version: FsVersion } | undefined, signal: AbortSignal | undefined,
    policy: SandboxExecutionPolicy | undefined, edit: (before: string) => string,
  ): Promise<FsEditOutcome> {
    return this.managedMutation([target], signal, policy, async (managed, [entry], active) => {
      const info = requireObservedFile(entry.info, expected)
      const original = await this.editBasis(entry, info, active)
      const after = edit(original.content)
      const version = await this.publishManagedFile(managed, entry, restoreLineEndings(after, original.lineEndings),
        info.mode, [entry], active, version => version)
      return { before: original.content, after, version }
    })
  }

  private async managedMutation<T, const Entries extends readonly FsTarget[]>(
    targets: Entries, signal: AbortSignal | undefined, policy: SandboxExecutionPolicy | undefined,
    operation: (managed: LinuxManagedWorkspace, entries: { [K in keyof Entries]: ManagedEntry }, active: AbortSignal) => Promise<T>,
    allowDirectory = false,
  ): Promise<T> {
    const managed = this.managed
    if (managed === undefined || (policy?.mode ?? this.defaultMode) === 'read-only') throw linuxScopeDenied()
    const paths = targets.map(target => this.processPath(target))
    return managed.mutate(this.active(signal), async (active) => {
      await this.verify(active)
      using root = managed.sessionRoot(this.authority.root)
      this.checkRoot(root)
      const descriptors: LinuxPath[] = []
      try {
        const entries = paths.map(path => this.openManagedEntry(managed, root, path, descriptors, allowDirectory))
        return await operation(managed, entries as { [K in keyof Entries]: ManagedEntry }, active)
      } finally {
        for (const descriptor of descriptors) descriptor[Symbol.dispose]()
      }
    })
  }

  private openManagedEntry(
    managed: LinuxManagedWorkspace, root: LinuxPath, path: string, descriptors: LinuxPath[], allowDirectory: boolean,
  ): ManagedEntry {
    const relative = posix.relative(this.authority.root, path)
    if (relative === '') throw linuxScopeDenied()
    const parent = managed.directory(root, posix.dirname(relative))
    descriptors.push(parent)
    const name = posix.basename(relative)
    using selected = this.paths.entry(parent, name)
    const info = selected?.stat()
    if (info !== undefined) {
      if (!info.isFile() && !(allowDirectory && info.isDirectory())) {
        throw new FsError('The Session target is not a regular file.', 'FS_NOT_REGULAR_FILE')
      }
      if (!permitted(info)) throw linuxScopeDenied()
      managed.verifyEntry(info)
    }
    return { path, parent, parentIdentity: identityOf(parent.stat()), name, info, allowDirectory }
  }

  private async managedCommit<T>(
    managed: LinuxManagedWorkspace, entries: readonly ManagedEntry[], signal: AbortSignal, commit: () => T,
  ): Promise<T> {
    await this.verify(signal)
    using root = managed.sessionRoot(this.authority.root)
    this.checkRoot(root)
    const descriptors: LinuxPath[] = []
    try {
      for (const entry of entries) {
        const current = this.openManagedEntry(managed, root, entry.path, descriptors, entry.allowDirectory)
        if (current.parentIdentity !== entry.parentIdentity
          || this.observedVersion(current.info) !== this.observedVersion(entry.info)) throw stale()
      }
      signal.throwIfAborted()
      return commit()
    } finally {
      for (const descriptor of descriptors) descriptor[Symbol.dispose]()
    }
  }

  private observedVersion(info: BigIntStats | undefined): FsVersion | undefined {
    return info === undefined ? undefined : versionOf(info)
  }

  private normalize(content: string): string { return content.replace(/\r\n/gu, '\n') }

  private async editBasis(entry: ManagedEntry, info: BigIntStats, signal: AbortSignal): Promise<EditBasis> {
    if (info.size > BigInt(TEXT_LIMIT)) throw wholeLimit()
    using selected = this.paths.entry(entry.parent, entry.name)
    if (selected === undefined || versionOf(selected.stat()) !== versionOf(info)) throw stale()
    await using file = await open(selected.handlePath, constants.O_RDONLY | constants.O_NONBLOCK)
    const bytes = await readWindow(file, 0, Number(info.size), signal)
    if (BigInt(bytes.length) !== info.size || versionOf(await file.stat({ bigint: true })) !== versionOf(info)) throw stale()
    return decodeEditBasis(bytes, entry.path)
  }

  private async diffBasis(entry: ManagedEntry, signal: AbortSignal): Promise<string | null> {
    if (entry.info === undefined || entry.info.size >= BigInt(this.diffBasisMaxBytes)) return null
    try {
      return (await this.editBasis(entry, entry.info, signal)).content
    } catch (error: unknown) {
      if (error instanceof FsError && (error.code === 'FS_NOT_TEXT' || error.code === 'FS_TOO_LARGE')) return null
      throw error
    }
  }

  private async publishManagedFile<T>(
    managed: LinuxManagedWorkspace, entry: ManagedEntry, content: string | Uint8Array, mode: bigint | undefined,
    entries: readonly ManagedEntry[], signal: AbortSignal, finish: (version: FsVersion) => T,
  ): Promise<T> {
    if ((typeof content === 'string' ? Buffer.byteLength(content, 'utf8') : content.byteLength) > TEXT_LIMIT) throw wholeLimit()
    using staging = managed.staging()
    await using file = await open(staging.handlePath, O_TMPFILE | constants.O_RDWR, 0o600).catch((cause: unknown) => {
      throw linuxScopeDenied(cause)
    })
    await file.writeFile(content, { encoding: 'utf8', signal })
    if (mode !== undefined) await file.chmod(Number(mode & 0o755n))
    await file.sync()
    return await this.managedCommit(managed, entries, signal, () => {
      if (entry.info === undefined) {
        if (!this.paths.publishNewFile(file.fd, entry.parent, entry.name)) throw stale()
      } else {
        const name = randomUUID()
        if (!this.paths.publishNewFile(file.fd, staging, name)) throw stale()
        try {
          this.paths.replaceFile(staging, name, entry.parent, entry.name)
        } catch (error: unknown) {
          try {
            this.paths.removeFile(staging, name)
          } catch (cleanup: unknown) {
            throw new FsError('The managed Session could not clean its private staging file.', 'FS_IO_ERROR',
              { cause: new AggregateError([error, cleanup]) })
          }
          throw error
        }
      }
      const version = versionOf(fstatSync(file.fd, { bigint: true }))
      return finish(version)
    })
  }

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
    using root = this.managed?.sessionRoot(this.authority.root) ?? this.paths.root(this.authority.root)
    this.checkRoot(root)
    using entry = this.paths.entry(root, path)
    const info = entry?.stat()
    if (info !== undefined && !permitted(info)) throw linuxScopeDenied()
    const result = entry === undefined || info === undefined ? undefined : await operation(entry, info, active)
    await this.verify(active)
    using currentRoot = this.managed?.sessionRoot(this.authority.root) ?? this.paths.root(this.authority.root)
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
