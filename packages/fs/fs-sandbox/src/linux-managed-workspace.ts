/** Exclusive owner of a dedicated Linux service account's private workspace storage. */
import { mkdirSync, type BigIntStats } from 'node:fs'
import { posix } from 'node:path'
import { LinuxPathAccess, linuxScopeDenied, type LinuxPath } from './linux-path-access.ts'

const STAGING_NAME = '.alakai-mutation-staging'

function sameDirectory(left: BigIntStats, right: BigIntStats): boolean {
  return right.isDirectory() && left.dev === right.dev && left.ino === right.ino && left.birthtimeNs === right.birthtimeNs
}

/** Serializes writes across overlapping Session grants in one privately owned backing tree. */
export class LinuxManagedWorkspace {
  private readonly paths = LinuxPathAccess.prepare()
  private readonly uid: bigint
  private readonly locked: LinuxPath
  private readonly stagingIdentity: BigIntStats
  private readonly lifetime = new AbortController()
  private tail = Promise.resolve()
  private closing: Promise<void> | undefined

  constructor(readonly root: string) {
    const uid = process.geteuid?.()
    if (uid === undefined || uid === 0 || process.getuid?.() !== uid
      || !posix.isAbsolute(root) || root === '/' || posix.normalize(root) !== root
      || root.endsWith('/') || root.includes('\0') || !root.isWellFormed()) throw linuxScopeDenied()
    this.uid = BigInt(uid)
    this.verifyAncestors()
    using selected = this.paths.root(root)
    this.checkPrivateDirectory(selected.stat())
    this.locked = this.paths.lockDirectory(selected)
    try {
      try {
        mkdirSync(`${this.locked.handlePath}/${STAGING_NAME}`, { mode: 0o700 })
      } catch (error: unknown) {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
      }
      using staging = this.paths.entry(this.locked, STAGING_NAME)
      if (staging === undefined) throw linuxScopeDenied()
      this.stagingIdentity = staging.stat()
      this.checkPrivateDirectory(this.stagingIdentity)
    } catch (error: unknown) {
      this.locked[Symbol.dispose]()
      throw error
    }
  }

  /** Abort queued/current writes and release the inode lock after they quiesce. */
  close(): Promise<void> {
    this.lifetime.abort(linuxScopeDenied())
    this.closing ??= this.tail.then(() => { this.locked[Symbol.dispose]() })
    return this.closing
  }

  /**
   * Check a canonical path against the backing tree.
   * @param path - absolute filesystem path.
   * @returns Whether the path names the backing directory or an entry within it.
   */
  contains(path: string): boolean {
    return path === this.root || path.startsWith(this.root + '/')
  }

  /**
   * Open a scope beneath the managed root, excluding private staging and mount crossings.
   * @param path - canonical absolute Session root.
   * @returns An owned descriptor for the checked Session root.
   */
  sessionRoot(path: string): LinuxPath {
    this.verify()
    const relative = posix.relative(this.root, path)
    if (relative === '' || !this.contains(path) || relative.split('/')[0] === STAGING_NAME) throw linuxScopeDenied()
    return this.directory(this.locked, relative)
  }

  /**
   * Open a directory and check every path component's ownership and write mode.
   * @param root - held directory within the backing tree.
   * @param path - directory path relative to the held root.
   * @returns An owned descriptor for the checked directory.
   */
  directory(root: LinuxPath, path: string): LinuxPath {
    let prefix = ''
    for (const name of path.split('/')) {
      prefix = posix.join(prefix, name)
      using candidate = this.paths.entry(root, prefix)
      const info = candidate?.stat()
      if (info === undefined || !info.isDirectory()) throw linuxScopeDenied()
      this.verifyEntry(info)
    }
    const directory = this.paths.entry(root, path)
    if (directory === undefined) throw linuxScopeDenied()
    return directory
  }

  /** Recheck the pathname, lock owner and permissions before a filesystem commit. */
  verify(): void {
    this.lifetime.signal.throwIfAborted()
    using current = this.paths.root(this.root)
    const info = current.stat()
    this.checkPrivateDirectory(info)
    if (!sameDirectory(this.locked.stat(), info)) throw linuxScopeDenied()
  }

  /**
   * Reject entries that could have been provisioned as writable by another account.
   * @param info - metadata of the opened filesystem entry.
   */
  verifyEntry(info: BigIntStats): void {
    if (info.uid !== this.uid || (info.mode & 0o022n) !== 0n) throw linuxScopeDenied()
  }

  /**
   * Open the private staging directory on the same mount as the managed files.
   * @returns An owned descriptor for the checked staging directory.
   */
  staging(): LinuxPath {
    const directory = this.paths.entry(this.locked, STAGING_NAME)
    if (directory === undefined) throw linuxScopeDenied()
    try {
      const info = directory.stat()
      this.checkPrivateDirectory(info)
      if (!sameDirectory(this.stagingIdentity, info)) throw linuxScopeDenied()
      return directory
    } catch (error: unknown) {
      directory[Symbol.dispose]()
      throw error
    }
  }

  /**
   * Queue a cancellable mutation behind all writes made by this provider.
   * @param signal - cancellation for the pending operation.
   * @param operation - exclusive mutation with request and provider cancellation.
   * @returns The result after the mutation leaves the queue.
   */
  async mutate<T>(signal: AbortSignal, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const active = AbortSignal.any([signal, this.lifetime.signal])
    active.throwIfAborted()
    const pending = this.tail.then(async () => {
      active.throwIfAborted()
      this.verify()
      return operation(active)
    })
    this.tail = pending.then(() => undefined, () => undefined)
    return pending
  }

  private checkPrivateDirectory(info: BigIntStats): void {
    this.verifyEntry(info)
    if (!info.isDirectory() || (info.mode & 0o7777n) !== 0o700n) throw linuxScopeDenied()
  }

  private verifyAncestors(): void {
    let ancestor = posix.dirname(this.root)
    while (true) {
      using held = this.paths.root(ancestor)
      const info = held.stat()
      const writableByOthers = (info.mode & 0o022n) !== 0n
      if (!info.isDirectory() || (info.uid !== 0n && info.uid !== this.uid)
        || (writableByOthers && (info.mode & 0o1000n) === 0n)) throw linuxScopeDenied()
      if (ancestor === '/') return
      ancestor = posix.dirname(ancestor)
    }
  }
}
