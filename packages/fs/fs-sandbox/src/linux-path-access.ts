/** Linux descriptor-relative lookup for the verified Session reader. */
import { closeSync, constants as fsConstants, fstatSync, openSync, statfsSync, type BigIntStats } from 'node:fs'
import { endianness } from 'node:os'
import { constants } from 'node:os'
import { createLazyRequire } from '@alakai-harness/alakai-lazy-require'
import { FsError } from '@alakai-harness/alakai-fs'

const requireKoffi = createLazyRequire<typeof import('koffi')['default']>('koffi', import.meta.url)
const OPENAT2 = 437 // Linux x86-64 and AArch64 syscall tables.
const AT_FDCWD = -100
const AT_SYMLINK_FOLLOW = 0x400
const O_PATH = 0x200000
const O_CLOEXEC = 0x80000
const NO_XDEV = 0x01
const NO_MAGICLINKS = 0x02
const NO_SYMLINKS = 0x04
const BENEATH = 0x08
const PROC_SUPER_MAGIC = 0x9fa0

/**
 * Describe a refusal without projecting native paths to the caller.
 * @param cause - Host diagnostic, when available.
 * @returns A structured filesystem sandbox refusal.
 */
export function linuxScopeDenied(cause?: unknown): FsError {
  return new FsError('The verified Linux Session filesystem cannot access this path.', 'FS_SANDBOX_DENIED', { cause })
}

/** Owns an O_PATH descriptor until the enclosing operation disposes it. */
export class LinuxPath implements Disposable {
  constructor(readonly fd: number) {}

  /** Procfs path for opening the held object after verifying its type and identity. */
  get handlePath(): string { return `/proc/self/fd/${this.fd}` }

  /**
   * Read metadata for the exact object held by this descriptor.
   * @returns Stat fields without losing inode or timestamp precision.
   */
  stat(): BigIntStats { return fstatSync(this.fd, { bigint: true }) }

  [Symbol.dispose](): void { closeSync(this.fd) }
}

/** Only O_PATH lookups use this binding. Payload opens consume the verified descriptor. */
export class LinuxPathAccess {
  private readonly koffi = requireKoffi()
  private readonly libc = this.koffi.load(null)
  private readonly syscall = this.libc.func('syscall', 'long', ['long', '...'])
  private readonly linkat = this.libc.func('int linkat(int from, const char *source, int to, const char *name, int flags)')
  private readonly flock = this.libc.func('int flock(int fd, int operation)')
  private readonly renameat = this.libc.func('int renameat(int sourceFd, const char *source, int destFd, const char *dest)')
  private readonly unlinkat = this.libc.func('int unlinkat(int fd, const char *name, int flags)')

  /**
   * Probe the Linux syscall and procfs before accepting a Session reader.
   * @returns Descriptor lookups for this Host, after the probe succeeds.
   */
  static prepare(): LinuxPathAccess {
    try {
      if (process.platform !== 'linux' || (process.arch !== 'x64' && process.arch !== 'arm64') || endianness() !== 'LE'
        || statfsSync('/proc/self/fd').type !== PROC_SUPER_MAGIC) throw linuxScopeDenied()
      const access = new LinuxPathAccess()
      using probe = access.root('/proc')
      if (!probe.stat().isDirectory()) throw linuxScopeDenied()
      return access
    } catch (cause: unknown) {
      throw linuxScopeDenied(cause)
    }
  }

  /**
   * Open a root candidate without following aliases. The caller verifies its identity.
   * @param path - Canonical absolute path recorded by the placement authority.
   * @returns A descriptor that the caller owns through verification and lookup.
   */
  root(path: string): LinuxPath {
    const opened = this.open(AT_FDCWD, path, NO_MAGICLINKS | NO_SYMLINKS)
    if (opened === undefined) throw linuxScopeDenied()
    return opened
  }

  /**
   * Open only an entry beneath the held directory without crossing mounts or links.
   * @param root - Verified directory descriptor held throughout the lookup.
   * @param path - Path relative to the held root.
   * @returns An owned descriptor, or undefined when the entry is absent.
   */
  entry(root: LinuxPath, path: string): LinuxPath | undefined {
    return this.open(root.fd, path, NO_MAGICLINKS | NO_SYMLINKS | NO_XDEV | BENEATH)
  }

  /**
   * Publish a previously unnamed regular file into the held root, only if the name is unused.
   * @param fd - Owned descriptor of the fully written O_TMPFILE object.
   * @param root - Verified Session root whose directory entry is being created.
   * @param name - Single new filename under the root.
   * @returns Whether this call created the directory entry.
   */
  publishNewFile(fd: number, root: LinuxPath, name: string): boolean {
    if (this.linkat(AT_FDCWD, `/proc/self/fd/${fd}`, root.fd, name, AT_SYMLINK_FOLLOW) === 0) return true
    const errno = this.koffi.errno()
    if (errno === constants.errno.EEXIST) return false
    throw linuxScopeDenied(new Error(`linkat failed with errno ${errno}`))
  }

  /**
   * Acquire the exclusive provider lock on the exact backing directory inode.
   * @param directory - checked backing directory.
   * @returns An owned descriptor holding the lock until disposal.
   */
  lockDirectory(directory: LinuxPath): LinuxPath {
    const fd = openSync(directory.handlePath, fsConstants.O_DIRECTORY | fsConstants.O_RDONLY)
    const exclusiveWithoutWaiting = 2 | 4 // LOCK_EX | LOCK_NB
    if (this.flock(fd, exclusiveWithoutWaiting) === 0) return new LinuxPath(fd)
    const errno = this.koffi.errno()
    closeSync(fd)
    throw linuxScopeDenied(new Error(`The backing directory lock failed with errno ${errno}.`))
  }

  /**
   * Publish over an existing entry while the managed provider holds its mutation slot.
   * @param source - held staging directory.
   * @param name - basename of the staged file.
   * @param destination - held directory containing the existing entry.
   * @param replacement - checked basename to replace.
   */
  replaceFile(source: LinuxPath, name: string, destination: LinuxPath, replacement: string): void {
    if (this.renameat(source.fd, name, destination.fd, replacement) !== 0) {
      throw new FsError('The managed Linux filesystem could not publish the file.', 'FS_IO_ERROR',
        { cause: new Error(`renameat failed with errno ${this.koffi.errno()}`) })
    }
  }

  /**
   * Unlink a regular entry selected within the active managed mutation.
   * @param parent - held directory containing the file.
   * @param name - checked basename to unlink.
   * @param directory - when true the entry must be an empty directory.
   */
  removeFile(parent: LinuxPath, name: string, directory = false): void {
    if (this.unlinkat(parent.fd, name, directory ? 0x200 : 0) !== 0) { // AT_REMOVEDIR
      throw new FsError('The managed Linux filesystem could not remove the file.', 'FS_IO_ERROR',
        { cause: new Error(`unlinkat failed with errno ${this.koffi.errno()}`) })
    }
  }

  private open(directory: number, path: string, resolution: number): LinuxPath | undefined {
    // struct open_how has three little-endian __u64 fields: flags, mode, resolve.
    const how = Buffer.alloc(24)
    how.writeUInt32LE(O_PATH | O_CLOEXEC, 0)
    how.writeUInt32LE(resolution, 16)
    const descriptor = Number(this.syscall(OPENAT2, 'int', directory, 'str', path, 'void *', how, 'size_t', how.length))
    if (descriptor >= 0) return new LinuxPath(descriptor)
    const errno = this.koffi.errno()
    if (errno === constants.errno.ENOENT) return undefined
    throw linuxScopeDenied(new Error(`openat2 failed with errno ${errno}`))
  }
}
