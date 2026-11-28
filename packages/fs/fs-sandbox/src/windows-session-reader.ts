/** Windows Session file operations over pinned directory ancestors and single-link files. */
import { randomUUID } from 'node:crypto'
import { watch as watchDirectory } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { win32 } from 'node:path'
import { pathToFileURL } from 'node:url'
import { FsError, FsTargetKey, FsVersion } from '@alakai-harness/alakai-fs'
import type { FsDeleteOutcome, FsDirEntry, FsEditOutcome, FsEditRequest, FsInfo, FsMoveOutcome, FsTarget, FsWriteIntent, FsWriteOutcome, SessionFileReader, SessionReadAuthority } from '@alakai-harness/alakai-fs'
import { applyLiteralEdit, decodeEditBasis, patchFileText, restoreLineEndings } from '@alakai-harness/alakai-fs-local'
import type { SandboxExecutionPolicy, SandboxMode } from '@alakai-harness/alakai-sandbox'
import { pinWindowsFileEntry, publishWindowsNewFile, replaceWindowsFileStream, transactWindowsFileNames } from '@alakai-harness/alakai-win32-process'
import type { WindowsFileRevision } from '@alakai-harness/alakai-win32-process'

function deny(cause?: unknown): FsError {
  return new FsError('The verified Session filesystem cannot access this path.', 'FS_SANDBOX_DENIED', { cause })
}

function stalePath(path: string): FsError {
  return new FsError(`The Session file "${path}" changed since it was observed.`, 'FS_STALE_VERSION')
}

function checkedPath(value: string, cwd?: string): string {
  const input = value.replaceAll('/', '\\')
  const drivePath = /^[a-z]:\\/iu.test(input)
  if (!drivePath && (cwd === undefined || input.startsWith('\\') || input.includes(':'))) throw deny()
  const components = (drivePath ? input.slice(3) : input).split('\\').filter(part => part !== '' && part !== '.')
  for (const part of components) {
    if (/[<>:"|?*~\x00-\x1f]/u.test(part) || /[. ]$/u.test(part)
      || /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[0-9¹²³]|LPT[0-9¹²³])(?:[ .]|$)/iu.test(part)) throw deny()
  }
  return drivePath ? win32.normalize(input) : win32.resolve(cwd ?? '', input)
}

function within(root: string, path: string): boolean {
  return path === root || path.startsWith(root + '\\')
}

function fileVersion(value: WindowsFileRevision): FsVersion {
  return FsVersion(`${value.volume}:${value.file}:${value.size}:${value.modifiedNs}:${value.changedNs}`)
}

function releaseAll(leases: Array<() => void>): void {
  const errors: unknown[] = []
  for (const release of leases.splice(0).reverse()) {
    try {
      release()
    } catch (error: unknown) {
      errors.push(error)
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, 'Session filesystem leases could not be released.')
}

/** Windows file operations over a verified Session placement. */
export class WindowsSessionReader implements SessionFileReader {
  private readonly root: string
  private readonly targets = new WeakMap<FsTarget, string>()

  constructor(
    private readonly local: SessionFileReader,
    private readonly authority: SessionReadAuthority,
    private readonly defaultMode: SandboxMode,
    private readonly editMaxBytes: number,
  ) {
    if (process.platform !== 'win32') throw deny()
    this.root = checkedPath(authority.root)
    if (this.root === win32.parse(this.root).root) throw deny()
  }

  /**
   * Resolve a path inside the verified Session directory.
   * @param value - absolute path or path relative to the selected working directory.
   * @param options - caller's working directory and cancellation signal.
   * @returns an opaque target owned by this reader.
   */
  async resolve(value: string, options?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget> {
    const signal = this.operationSignal(options?.signal)
    signal.throwIfAborted()
    const cwd = options?.cwd === undefined ? this.root : checkedPath(options.cwd)
    const path = checkedPath(value, cwd)
    if (!within(this.root, cwd) || !within(this.root, path)) throw deny()
    await this.authority.verify(signal)
    signal.throwIfAborted()
    return this.target(path)
  }

  private target(path: string): FsTarget {
    const target = { targetKey: FsTargetKey(path), displayPath: path }
    this.targets.set(target, path)
    return Object.freeze(target)
  }

  processPath(target: FsTarget): string {
    this.authority.signal.throwIfAborted()
    const path = this.targets.get(target)
    if (path === undefined) throw deny()
    return path
  }

  fileUrl(target: FsTarget): string {
    return pathToFileURL(this.processPath(target)).href
  }

  contains(parent: FsTarget, child: FsTarget): boolean {
    return within(this.processPath(parent), this.processPath(child))
  }

  async stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined> {
    return this.readPinned(target, signal, async (path, active) => this.local.stat(path, active), true)
  }

  /**
   * Inspect a Session path without following an unverified filesystem entry.
   * @param path - path to inspect.
   * @param options - working directory for relative paths.
   * @param signal - caller's cancellation signal.
   * @returns file information, or undefined when the entry is missing.
   */
  async lstat(path: string, options?: { cwd?: string }, signal?: AbortSignal): Promise<FsInfo | undefined> {
    const target = await this.resolve(path, { ...options, ...signal === undefined ? {} : { signal } })
    return this.stat(target, signal)
  }

  async readText(target: FsTarget, signal?: AbortSignal): Promise<string> {
    const readPinnedText = this.authority.readPinnedText
    const result = await this.readPinned(target, signal, readPinnedText === undefined
      ? (path, active) => this.local.readText(path, active)
      : (path, active) => readPinnedText(path.targetKey, active))
    if (result === undefined) throw new FsError('Session file is missing.', 'FS_NOT_FOUND')
    return result
  }

  async streamText(target: FsTarget, signal?: AbortSignal): Promise<AsyncIterable<string>> {
    const active = this.operationSignal(signal)
    return this.readStream(target, active)
  }

  private async *readStream(target: FsTarget, signal: AbortSignal): AsyncIterable<string> {
    if (this.authority.readPinnedText !== undefined) {
      yield await this.readText(target, signal)
      return
    }
    const leases: Array<() => void> = []
    try {
      const pinned = await this.pin(target, signal, leases, false)
      if (pinned === undefined) throw new FsError('Session file is missing.', 'FS_NOT_FOUND')
      for await (const part of await this.local.streamText(pinned, signal)) {
        await this.authority.verify(signal)
        signal.throwIfAborted()
        yield part
      }
      await this.authority.verify(signal)
      signal.throwIfAborted()
    } finally {
      releaseAll(leases)
    }
  }

  /**
   * Read a pinned file with a caller-supplied byte limit.
   * @param target - opaque target returned by this reader.
   * @param signal - caller's cancellation signal.
   * @param limit - maximum number of bytes to read.
   * @returns bytes returned by the file provider.
   */
  async readBytes(target: FsTarget, signal: AbortSignal | undefined, limit: number): Promise<Uint8Array> {
    const result = await this.readPinned(target, signal, (path, active) => this.local.readBytes(path, active, limit))
    if (result === undefined) throw new FsError('Session file is missing.', 'FS_NOT_FOUND')
    return result
  }

  async readByteRange(target: FsTarget, range: { offset: number; length: number }, signal?: AbortSignal): Promise<Uint8Array> {
    const result = await this.readPinned(target, signal, (path, active) => this.local.readByteRange(path, range, active))
    if (result === undefined) throw new FsError('Session file is missing.', 'FS_NOT_FOUND')
    return result
  }

  async listDir(target: FsTarget, signal?: AbortSignal): Promise<FsDirEntry[]> {
    const active = this.operationSignal(signal)
    const path = this.processPath(target)
    const leases: Array<() => void> = []
    try {
      await this.verify(active)
      this.pinDirectory(path, leases)
      await this.verify(active)
      const entries = await readdir(path, { withFileTypes: true })
      await this.verify(active)
      return entries.flatMap((entry): FsDirEntry[] => {
        if (!entry.isFile() && !entry.isDirectory()) return []
        const child = win32.join(path, entry.name)
        try {
          checkedPath(child)
        } catch (error: unknown) {
          if (!(error instanceof FsError)) throw error
          return []
        }
        return [{ name: entry.name, type: entry.isFile() ? 'file' : 'directory', target: this.target(child) }]
      }).sort((a, b) => a.name.localeCompare(b.name))
    } finally {
      releaseAll(leases)
    }
  }

  async watch(target: FsTarget, changed: (error?: Error) => void, signal: AbortSignal): Promise<() => Promise<void>> {
    const active = this.operationSignal(signal)
    const path = this.processPath(target)
    const directory = (await this.stat(target, active))?.type === 'directory'
    const root = directory ? path : win32.dirname(path)
    const leases: Array<() => void> = []
    try {
      this.pinDirectory(root, leases)
      await this.verify(active)
      const watcher = watchDirectory(root, { signal: active })
      let closed = false
      let closeFailure: unknown
      let pending: Promise<void> | undefined
      const notify = (error?: Error): void => {
        try {
          changed(error)
        } catch (cause: unknown) {
          closeFailure ??= cause
          watcher.close()
        }
      }
      const revoke = (): void => {
        watcher.close()
        if (!signal.aborted) notify(deny(this.authority.signal.reason))
      }
      const cleanup = (): void => {
        if (closed) return
        closed = true
        this.authority.signal.removeEventListener('abort', revoke)
        try {
          releaseAll(leases)
        } catch (cause: unknown) {
          closeFailure ??= cause
          if (!signal.aborted && !this.authority.signal.aborted) notify(deny(cause))
        }
      }
      this.authority.signal.addEventListener('abort', revoke, { once: true })
      watcher.once('close', cleanup)
      watcher.on('error', (error: Error) => {
        watcher.close()
        if (!active.aborted) notify(error)
      })
      watcher.on('change', (_event, filename) => {
        if (closed || active.aborted || pending !== undefined) return
        if (!directory && filename !== null && filename !== win32.basename(path)) return
        pending = this.verify(active).then(() => {
          if (!closed) notify()
        }, (error: unknown) => {
          watcher.close()
          if (!active.aborted) notify(error instanceof Error ? error : deny(error))
        }).finally(() => { pending = undefined })
      })
      return async () => {
        watcher.close()
        cleanup()
        await pending
        if (closeFailure !== undefined) throw closeFailure
      }
    } catch (error: unknown) {
      releaseAll(leases)
      throw error
    }
  }

  /**
   * Publish a confined text write under the applicable Session permission mode.
   * @param target - opaque target returned by this reader.
   * @param content - text to publish.
   * @param expected - optional existence or version precondition.
   * @param signal - caller's cancellation signal.
   * @param policy - trusted execution policy for this write.
   * @returns the resulting version and available diff basis.
   */
  async writeText(
    target: FsTarget, content: string, expected?: FsWriteIntent, signal?: AbortSignal, policy?: SandboxExecutionPolicy,
  ): Promise<FsWriteOutcome> {
    const active = this.operationSignal(signal)
    const path = this.mutationPath(target, policy)
    const leases: Array<() => void> = []
    try {
      await this.verify(active)
      const parent = win32.dirname(path)
      this.pinDirectory(parent, leases)
      await this.verify(active)
      const after = content.replace(/\r\n|\r/gu, '\n')
      if (expected?.kind === 'replaceIfVersion') {
        const updated = await replaceWindowsFileStream(
          path, Buffer.from(content, 'utf8'), active,
          current => fileVersion(current) === expected.version, () => this.verify(active),
        ).catch((cause: unknown) => {
          active.throwIfAborted()
          if (cause instanceof FsError) throw cause
          throw new FsError('The verified Session filesystem could not replace this file transactionally.', 'FS_SANDBOX_DENIED', { cause })
        })
        if (updated === undefined) throw new FsError('The Session file changed since it was observed.', 'FS_STALE_VERSION')
        return { operation: 'update', version: fileVersion(updated), before: null, after }
      }
      const version = await publishWindowsNewFile(
        win32.join(parent, `.alakai-${randomUUID()}.tmp`), path, Buffer.from(content, 'utf8'), active,
        () => this.verify(active),
        async () => {
          const entry = await this.local.stat({ displayPath: path, targetKey: FsTargetKey(path) })
          if (entry === undefined) throw new FsError('The Session file was published but its version is unavailable.', 'FS_IO_ERROR')
          return entry.version
        },
      )
      if (version === undefined) throw new FsError('A new Session file needs an unused destination.', 'FS_NOT_OBSERVED')
      return { operation: 'create', version, before: null, after }
    } finally {
      releaseAll(leases)
    }
  }

  /**
   * Replace literal text in the observed revision through the scoped transaction.
   * @param target - opaque target returned by this reader.
   * @param edit - literal search and replacement rules.
   * @param expected - observed revision to require before matching.
   * @param signal - cancellation before the transaction commits.
   * @param policy - the calling Session's permission preset and execution policy.
   * @returns the committed revision and LF-normalized diff basis.
   */
  async editText(
    target: FsTarget, edit: FsEditRequest, expected?: { version: FsVersion }, signal?: AbortSignal, policy?: SandboxExecutionPolicy,
  ): Promise<FsEditOutcome> {
    return this.transformText(target, expected, signal, policy, (path, before) =>
      applyLiteralEdit(before, edit.oldString, edit.newString, edit.replaceAll, path, this.editMaxBytes).content)
  }

  async patchText(
    target: FsTarget, hunks: Parameters<SessionFileReader['patchText']>[1], expected?: { version: FsVersion },
    signal?: AbortSignal, sandboxPolicy?: SandboxExecutionPolicy,
  ): Promise<FsEditOutcome> {
    return this.transformText(target, expected, signal, sandboxPolicy, (path, before) => patchFileText(path, before, hunks))
  }

  async deleteFile(
    target: FsTarget, expected?: { version: FsVersion }, signal?: AbortSignal, sandboxPolicy?: SandboxExecutionPolicy,
  ): Promise<FsDeleteOutcome> {
    const path = this.mutationPath(target, sandboxPolicy)
    const original = await this.readBasis(target, expected, signal, false)
    if (original === undefined) throw stalePath(path)
    await this.transactNames(path, original.version, undefined, signal)
    return { before: original.text?.content ?? null }
  }

  async moveFile(
    source: FsTarget, destination: FsTarget, options: Parameters<SessionFileReader['moveFile']>[2],
    signal?: AbortSignal, sandboxPolicy?: SandboxExecutionPolicy,
  ): Promise<FsMoveOutcome> {
    const sourcePath = this.mutationPath(source, sandboxPolicy)
    const destinationPath = this.mutationPath(destination, sandboxPolicy)
    if (sourcePath.toLowerCase() === destinationPath.toLowerCase()) {
      throw new FsError(`cannot move "${sourcePath}" to itself`, 'FS_SAME_TARGET')
    }
    const original = await this.requireText(source, options.expectedSource, signal)
    const intent = options.expectedDestination
    const expected = intent?.kind === 'replaceIfVersion' ? intent : undefined
    const existing = await this.readBasis(destination, expected, signal, false)
    if (expected !== undefined && existing === undefined) throw stalePath(destinationPath)
    if (intent?.kind === 'createIfAbsent' && existing !== undefined) {
      throw new FsError(`The Session destination "${destinationPath}" is occupied.`, 'FS_NOT_OBSERVED')
    }
    const after = options.hunks === undefined ? original.content : patchFileText(sourcePath, original.content, options.hunks)
    const result = await this.transactNames(sourcePath, original.version, {
      path: destinationPath, content: this.encodeText(after, original.lineEndings),
      ...(existing === undefined ? {} : { matches: (current: WindowsFileRevision) => fileVersion(current) === existing.version }),
    }, signal)
    if (result.kind !== 'moved') throw new Error('The Windows move did not return a destination revision.')
    return { sourceBefore: original.content, sourceDeleted: true, destination: {
      operation: existing === undefined ? 'create' : 'update', version: fileVersion(result.revision), before: existing?.text?.content ?? null, after,
    } }
  }

  private async transactNames(
    path: string, observed: FsVersion, destination: Parameters<typeof transactWindowsFileNames>[1], signal?: AbortSignal,
  ) {
    const active = this.operationSignal(signal)
    const leases: Array<() => void> = []
    try {
      await this.verify(active)
      this.pinDirectory(win32.dirname(path), leases)
      if (destination !== undefined) this.pinDirectory(win32.dirname(destination.path), leases)
      await this.verify(active)
      const result = await transactWindowsFileNames(path, destination, active,
        current => fileVersion(current) === observed, () => this.verify(active)).catch((cause: unknown) => {
        active.throwIfAborted()
        if (cause instanceof FsError) throw cause
        throw new FsError('The verified Session filesystem could not commit the file operation transactionally.', 'FS_IO_ERROR', { cause })
      })
      if (result.kind === 'stale-source') throw stalePath(path)
      if (result.kind === 'stale-destination' && destination !== undefined) throw stalePath(destination.path)
      return result
    } finally {
      releaseAll(leases)
    }
  }

  private async transformText(
    target: FsTarget, expected: { version: FsVersion } | undefined, signal: AbortSignal | undefined,
    policy: SandboxExecutionPolicy | undefined, transform: (path: string, before: string) => string,
  ): Promise<FsEditOutcome> {
    const path = this.mutationPath(target, policy)
    const original = await this.requireText(target, expected, signal)
    const after = transform(path, original.content)
    const content = this.encodeText(after, original.lineEndings).toString('utf8')
    const update = await this.writeText(target, content, { kind: 'replaceIfVersion', version: original.version }, signal, policy)
    return { version: update.version, before: original.content, after }
  }

  private encodeText(content: string, lineEndings: ReturnType<typeof decodeEditBasis>['lineEndings']): Buffer {
    const stored = restoreLineEndings(content, lineEndings)
    if (Buffer.byteLength(stored) > this.editMaxBytes) throw new FsError('The changed file would exceed the Session file size limit.', 'FS_TOO_LARGE')
    return Buffer.from(stored, 'utf8')
  }

  private async requireText(target: FsTarget, expected: { version: FsVersion } | undefined, signal: AbortSignal | undefined) {
    const original = await this.readBasis(target, expected, signal, true)
    if (original?.text === undefined) throw stalePath(target.displayPath)
    return { version: original.version, ...original.text }
  }

  private readBasis(target: FsTarget, expected: { version: FsVersion } | undefined, signal: AbortSignal | undefined, textRequired: boolean) {
    return this.readPinned(target, signal, async (pinned, active) => {
      const info = await this.local.stat(pinned, active)
      if (info === undefined || (expected !== undefined && info.version !== expected.version)) return undefined
      try {
        const bytes = await this.local.readBytes(pinned, active, this.editMaxBytes)
        return { version: info.version, text: decodeEditBasis(bytes, pinned.displayPath) }
      } catch (error: unknown) {
        if (!textRequired && error instanceof FsError && (error.code === 'FS_TOO_LARGE' || error.code === 'FS_NOT_TEXT')) {
          return { version: info.version, text: undefined }
        }
        throw error
      }
    })
  }

  private mutationPath(target: FsTarget, policy: SandboxExecutionPolicy | undefined): string {
    const path = this.processPath(target)
    if ((policy?.mode ?? this.defaultMode) === 'read-only' || path === this.root) throw deny()
    return path
  }

  private async verify(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted()
    await this.authority.verify(signal)
    signal.throwIfAborted()
  }

  private pinDirectory(path: string, leases: Array<() => void>): void {
    const volume = win32.parse(path).root
    let entry = volume
    const volumeLease = this.pinEntry(entry, true)
    if (volumeLease === undefined) throw new FsError('Session directory is missing.', 'FS_NOT_FOUND')
    leases.push(volumeLease)
    for (const component of path.slice(volume.length).split('\\').filter(Boolean)) {
      entry = win32.join(entry, component)
      const release = this.pinEntry(entry, true)
      if (release === undefined) throw new FsError('Session directory is missing.', 'FS_NOT_FOUND')
      leases.push(release)
    }
  }

  private operationSignal(signal?: AbortSignal): AbortSignal {
    return signal === undefined ? this.authority.signal : AbortSignal.any([signal, this.authority.signal])
  }

  private async readPinned<T>(
    target: FsTarget, signal: AbortSignal | undefined,
    operation: (resolved: FsTarget, active: AbortSignal) => Promise<T>, metadata = false,
  ): Promise<T | undefined> {
    const active = this.operationSignal(signal)
    const leases: Array<() => void> = []
    try {
      const pinned = await this.pin(target, active, leases, metadata)
      const result = pinned === undefined ? undefined : await operation(pinned, active)
      await this.authority.verify(active)
      active.throwIfAborted()
      return result
    } finally {
      releaseAll(leases)
    }
  }

  private async pin(target: FsTarget, signal: AbortSignal, leases: Array<() => void>, metadata: boolean): Promise<FsTarget | undefined> {
    const path = this.processPath(target)
    signal.throwIfAborted()
    await this.authority.verify(signal)
    signal.throwIfAborted()
    const volume = win32.parse(path).root
    const steps = path.slice(volume.length).split('\\')
    let entry = volume
    const volumeLease = this.pinEntry(volume, true)
    if (volumeLease === undefined) return undefined
    leases.push(volumeLease)
    for (const step of steps.slice(0, -1)) {
      entry = win32.join(entry, step)
      const release = this.pinEntry(entry, true)
      if (release === undefined) return undefined
      leases.push(release)
    }
    const directory = metadata && await lstat(path).then(entry => entry.isDirectory(), (error: unknown) => {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return false
      throw error
    })
    const release = this.pinEntry(path, directory)
    if (release === undefined) return undefined
    leases.push(release)
    await this.authority.verify(signal)
    signal.throwIfAborted()
    return this.local.resolve(path, { signal })
  }

  private pinEntry(path: string, directory: boolean): (() => void) | undefined {
    try {
      return pinWindowsFileEntry(path, directory)
    } catch (error: unknown) {
      throw deny(error)
    }
  }
}
