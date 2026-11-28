/** Win32 directory and regular-file leases used by the Session filesystem. */
import { requireKoffi } from './koffi.ts'
import type { NativePtr } from './ffi.ts'

interface FileBindings {
  logicalDrives(): number
  open(path: string, access: number, share: number, security: null, creation: number, flags: number, template: null): NativePtr | null
  info(handle: NativePtr, output: Buffer): number
  infoEx(handle: NativePtr, kind: number, output: Buffer, length: number): number
  close(handle: NativePtr): number
  lastError(): number
  setInfo(handle: NativePtr, kind: number, info: Buffer, length: number): number
  write(handle: NativePtr, content: Buffer, length: number, written: Buffer, overlapped: null): number
  flush(handle: NativePtr): number
  truncate(handle: NativePtr): number
}

interface TransactionBindings {
  create(security: null, uow: null, options: number, isolation: number, flags: number, timeout: number, description: null): NativePtr | null
  commit(handle: NativePtr): number
  open(
    path: string, access: number, share: number, security: null, creation: number, flags: number, template: null,
    transaction: NativePtr, miniVersion: null, extension: null,
  ): NativePtr | null
}

let bindings: FileBindings | undefined
let transactionBindings: TransactionBindings | undefined

function fileBindings(): FileBindings {
  if (bindings !== undefined) return bindings
  const library = requireKoffi().load('kernel32.dll')
  bindings = {
    logicalDrives: library.func('GetLogicalDrives', 'uint32', []),
    open: library.func('CreateFileW', 'void*', ['str16', 'uint32', 'uint32', 'void*', 'uint32', 'uint32', 'void*']),
    info: library.func('GetFileInformationByHandle', 'int', ['void*', 'void*']),
    infoEx: library.func('GetFileInformationByHandleEx', 'int', ['void*', 'int', 'void*', 'uint32']),
    close: library.func('CloseHandle', 'int', ['void*']),
    lastError: library.func('GetLastError', 'uint32', []),
    setInfo: library.func('SetFileInformationByHandle', 'int', ['void*', 'int', 'void*', 'uint32']),
    write: library.func('WriteFile', 'int', ['void*', 'void*', 'uint32', 'void*', 'void*']),
    flush: library.func('FlushFileBuffers', 'int', ['void*']),
    truncate: library.func('SetEndOfFile', 'int', ['void*']),
  }
  return bindings
}

function fileTransactions(): TransactionBindings {
  if (transactionBindings !== undefined) return transactionBindings
  const koffi = requireKoffi()
  const manager = koffi.load('ktmw32.dll')
  transactionBindings = {
    create: manager.func('CreateTransaction', 'void*', ['void*', 'void*', 'uint32', 'uint32', 'uint32', 'uint32', 'str16']),
    commit: manager.func('CommitTransaction', 'int', ['void*']),
    open: koffi.load('kernel32.dll').func('CreateFileTransactedW', 'void*', [
      'str16', 'uint32', 'uint32', 'void*', 'uint32', 'uint32', 'void*', 'void*', 'void*', 'void*',
    ]),
  }
  return transactionBindings
}

const FILE_LIST_DIRECTORY = 0x0001
const GENERIC_READ = 0x80000000
const GENERIC_READ_WRITE = 0xc0000000
const FILE_SHARE_READ = 0x0001
const FILE_SHARE_WRITE = 0x0002
const OPEN_EXISTING = 3
const OPEN_PLAIN_ENTRY = 0x02200000 // BACKUP_SEMANTICS and OPEN_REPARSE_POINT
const DIRECTORY_ATTRIBUTE = 0x0010
const REPARSE_ATTRIBUTE = 0x0400
const FILE_INFORMATION_BYTES = 52
const FILE_BASIC_INFO = 0
const FILE_BASIC_INFORMATION_BYTES = 40
const WINDOWS_EPOCH = 116444736000000000n
const LINKS_OFFSET = 40
const CREATE_NEW = 1
const GENERIC_WRITE_DELETE = 0x40010000
const GENERIC_READ_WRITE_DELETE = 0xc0010000
const FILE_RENAME_INFO = 3
const FILE_DISPOSITION_INFO = 4
const ERROR_FILE_EXISTS = 80
const ERROR_ALREADY_EXISTS = 183

/**
 * Enumerate the DOS drive roots visible to the current Windows Host.
 * @returns the roots in drive-letter order.
 */
export function listWindowsDriveRoots(): string[] {
  if (process.platform !== 'win32') throw new Error('Windows drive enumeration is unavailable.')
  const mask = fileBindings().logicalDrives()
  if (mask === 0) throw new Error('Windows could not enumerate its drive roots.')
  return Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').flatMap((letter, index) =>
    (mask & (1 << index)) === 0 ? [] : [`${letter}:\\`])
}

function valid(handle: NativePtr | null): handle is NativePtr {
  return handle !== null && BigInt.asIntN(process.arch === 'ia32' ? 32 : 64, handle) !== -1n
}

function checkedEntry(api: FileBindings, handle: NativePtr, directory: boolean): Buffer {
  const data = Buffer.alloc(FILE_INFORMATION_BYTES)
  if (api.info(handle, data) === 0) throw new Error('Win32 could not inspect the pinned filesystem entry.')
  const attributes = data.readUInt32LE()
  if ((attributes & REPARSE_ATTRIBUTE) !== 0 || ((attributes & DIRECTORY_ATTRIBUTE) !== 0) !== directory
    || (!directory && data.readUInt32LE(LINKS_OFFSET) !== 1)) {
    throw new Error('The filesystem entry has no supported plain identity.')
  }
  return data
}

/**
 * Open an existing non-reparse directory or a single-link regular file.
 * Directory leases exclude rename and deletion. File leases also exclude external writes.
 * The caller must already hold its parent leases.
 * @param path - checked absolute DOS path.
 * @param directory - whether the target must be a directory.
 * @returns cleanup, or undefined only for a missing entry.
 */
export function pinWindowsFileEntry(path: string, directory: boolean): (() => void) | undefined {
  if (process.platform !== 'win32') throw new Error('Win32 file leases are unavailable.')
  const api = fileBindings()
  const handle = api.open(
    path, directory ? FILE_LIST_DIRECTORY : GENERIC_READ,
    directory ? FILE_SHARE_READ | FILE_SHARE_WRITE : FILE_SHARE_READ,
    null, OPEN_EXISTING, OPEN_PLAIN_ENTRY, null,
  )
  if (!valid(handle)) {
    const code = api.lastError()
    if (code === 2 || code === 3) return undefined
    throw new Error(`Win32 could not pin the filesystem entry (${code}).`)
  }
  const release = (): void => {
    if (api.close(handle) === 0) throw new Error('Win32 could not release the filesystem entry.')
  }
  try {
    checkedEntry(api, handle, directory)
    return release
  } catch (error: unknown) {
    try {
      release()
    } catch (cleanupError: unknown) {
      throw new AggregateError([error, cleanupError], 'Win32 filesystem validation and cleanup failed.')
    }
    throw error
  }
}

/** Identity and timestamps of a regular file observed through its transactional handle. */
export interface WindowsFileRevision {
  readonly volume: number
  readonly file: bigint
  readonly size: bigint
  readonly modifiedNs: bigint
  readonly changedNs: bigint
}

function revision(api: FileBindings, handle: NativePtr): WindowsFileRevision {
  const file = checkedEntry(api, handle, false)
  const times = Buffer.alloc(FILE_BASIC_INFORMATION_BYTES)
  if (api.infoEx(handle, FILE_BASIC_INFO, times, times.length) === 0) {
    throw new Error('Win32 could not read the transactional file timestamps.')
  }
  const uint64 = (high: number, low: number): bigint => BigInt(file.readUInt32LE(high)) << 32n | BigInt(file.readUInt32LE(low))
  const timestamp = (offset: number): bigint => (times.readBigInt64LE(offset) - WINDOWS_EPOCH) * 100n
  return {
    volume: file.readUInt32LE(28),
    file: uint64(44, 48),
    size: uint64(32, 36),
    modifiedNs: timestamp(16),
    changedNs: timestamp(24),
  }
}

function writeCompleteStream(api: FileBindings, handle: NativePtr, content: Buffer): void {
  if (content.length > 0) {
    const count = Buffer.alloc(4)
    if (api.write(handle, content, content.length, count, null) === 0 || count.readUInt32LE() !== content.length) {
      throw new Error('Win32 could not write the complete replacement stream.')
    }
  }
  if (api.truncate(handle) === 0) throw new Error('Win32 could not set the replacement stream length.')
}

/**
 * Commit a new default-stream value with the original entry's identity and security descriptor.
 * TxF must support the pinned directory's volume. There is no nonatomic fallback.
 * @param path - checked absolute file path with all parent directory leases held.
 * @param content - complete replacement bytes.
 * @param signal - cancellation before the transaction commits.
 * @param matches - test the observed revision under the transactional write lock.
 * @param authorize - revalidate the authority before starting the write and committing.
 * @returns the committed revision, or undefined if the file is missing or its revision differs.
 */
export async function replaceWindowsFileStream(
  path: string, content: Buffer, signal: AbortSignal,
  matches: (current: WindowsFileRevision) => boolean, authorize: () => Promise<void>,
): Promise<WindowsFileRevision | undefined> {
  const api = fileBindings()
  const transactions = fileTransactions()
  const transaction = transactions.create(null, null, 0, 0, 0, 0, null)
  if (!valid(transaction)) throw new Error(`Win32 could not start a file transaction (${api.lastError()}).`)
  try {
    const handle = transactions.open(path, GENERIC_READ_WRITE, FILE_SHARE_READ, null, OPEN_EXISTING, OPEN_PLAIN_ENTRY,
      null, transaction, null, null)
    if (!valid(handle)) {
      const code = api.lastError()
      if (code === 2 || code === 3) return undefined
      throw new Error(`Win32 could not lock the file for replacement (${code}).`)
    }
    let updated: WindowsFileRevision
    try {
      if (!matches(revision(api, handle))) return undefined
      await authorize()
      signal.throwIfAborted()
      writeCompleteStream(api, handle, content)
      await authorize()
      signal.throwIfAborted()
      updated = revision(api, handle)
    } finally {
      if (api.close(handle) === 0) throw new Error('Win32 could not release the transactional file handle.')
    }
    if (transactions.commit(transaction) === 0) throw new Error(`Win32 could not commit the file transaction (${api.lastError()}).`)
    return updated
  } finally {
    if (api.close(transaction) === 0) throw new Error('Win32 could not release the file transaction.')
  }
}

/** A guarded destination write in the source removal transaction. */
export interface WindowsFileMoveDestination {
  readonly path: string
  readonly content: Buffer
  /** Omit the predicate to require an unused destination. */
  readonly matches?: (current: WindowsFileRevision) => boolean
}

/** Result of a guarded removal or a move that publishes bytes and removes the source together. */
export type WindowsFileNameMutation =
  | { kind: 'stale-source' | 'stale-destination' }
  | { kind: 'deleted' }
  | { kind: 'moved'; revision: WindowsFileRevision }

/**
 * Commit source removal and the optional destination write in one NTFS transaction.
 * @param source - absolute regular file with its parent directory chain pinned by the caller.
 * @param destination - optional guarded destination with its parent directory chain pinned by the caller.
 * @param signal - cancellation before commit.
 * @param matches - verify the source revision while its native handle is locked.
 * @param authorize - verify current authority before changing the transaction and again before commit.
 * @returns the failing revision guard or the committed result.
 */
export async function transactWindowsFileNames(
  source: string, destination: WindowsFileMoveDestination | undefined, signal: AbortSignal,
  matches: (current: WindowsFileRevision) => boolean, authorize: () => Promise<void>,
): Promise<WindowsFileNameMutation> {
  const api = fileBindings()
  const transactions = fileTransactions()
  const transaction = transactions.create(null, null, 0, 0, 0, 0, null)
  if (!valid(transaction)) throw new Error(`Win32 could not start a file transaction (${api.lastError()}).`)
  try {
    const handle = transactions.open(source, GENERIC_READ_WRITE_DELETE, 0, null, OPEN_EXISTING, OPEN_PLAIN_ENTRY,
      null, transaction, null, null)
    if (!valid(handle)) {
      const code = api.lastError()
      if (code === 2 || code === 3) return { kind: 'stale-source' }
      throw new Error(`Win32 could not lock the source (${code}).`)
    }
    let outcome: WindowsFileNameMutation = { kind: 'deleted' }
    try {
      if (!matches(revision(api, handle))) return { kind: 'stale-source' }
      await authorize()
      signal.throwIfAborted()
      if (destination !== undefined) {
        const target = transactions.open(destination.path, GENERIC_READ_WRITE, 0, null,
          destination.matches === undefined ? CREATE_NEW : OPEN_EXISTING, OPEN_PLAIN_ENTRY, null, transaction, null, null)
        if (!valid(target)) {
          const code = api.lastError()
          if (code === 2 || code === 3 || code === ERROR_FILE_EXISTS || code === ERROR_ALREADY_EXISTS) return { kind: 'stale-destination' }
          throw new Error(`Win32 could not lock the destination (${code}).`)
        }
        try {
          const current = revision(api, target)
          if (destination.matches !== undefined && !destination.matches(current)) return { kind: 'stale-destination' }
          writeCompleteStream(api, target, destination.content)
          outcome = { kind: 'moved', revision: revision(api, target) }
        } finally {
          if (api.close(target) === 0) throw new Error('Win32 could not close the transactional destination.')
        }
      }
      if (api.setInfo(handle, FILE_DISPOSITION_INFO, Buffer.from([1]), 1) === 0) {
        throw new Error(`Win32 could not mark the transactional source for removal (${api.lastError()}).`)
      }
    } finally {
      if (api.close(handle) === 0) throw new Error('Win32 could not close the transactional source.')
    }
    await authorize()
    signal.throwIfAborted()
    if (transactions.commit(transaction) === 0) throw new Error(`Win32 could not commit the file transaction (${api.lastError()}).`)
    return outcome
  } finally {
    if (api.close(transaction) === 0) throw new Error('Win32 could not release the file transaction.')
  }
}

/**
 * Publish a fully written new file by its staging handle without replacing a destination entry.
 * Both paths must be in the same pinned directory and must be checked by the caller.
 * @param staging - unique staging name next to the destination.
 * @param destination - intended absolute file path.
 * @param content - complete file bytes.
 * @param signal - cancellation before publication.
 * @param authorize - final scope check before atomic publication.
 * @param committed - capture the committed version before releasing exclusive access.
 * @returns the captured value, or undefined if the name is already occupied.
 */
export async function publishWindowsNewFile<T>(
  staging: string, destination: string, content: Buffer,
  signal: AbortSignal, authorize: () => Promise<void>, committed: () => Promise<T>,
): Promise<T | undefined> {
  const api = fileBindings()
  const handle = api.open(staging, GENERIC_WRITE_DELETE, 0, null, CREATE_NEW, OPEN_PLAIN_ENTRY, null)
  if (!valid(handle)) throw new Error(`Win32 could not create the staging entry (${api.lastError()}).`)
  let published = false
  try {
    if (content.length > 0) {
      const written = Buffer.alloc(4)
      if (api.write(handle, content, content.length, written, null) === 0 || written.readUInt32LE() !== content.length) {
        throw new Error('Win32 could not write the complete staging entry.')
      }
    }
    if (api.flush(handle) === 0) throw new Error('Win32 could not flush the staging entry.')
    const name = Buffer.from(destination + '\0', 'utf16le')
    const lengthOffset = process.arch === 'ia32' ? 8 : 16
    const rename = Buffer.alloc(lengthOffset + 4 + name.length)
    rename.writeUInt32LE(name.length - 2, lengthOffset)
    name.copy(rename, lengthOffset + 4)
    await authorize()
    signal.throwIfAborted()
    if (api.setInfo(handle, FILE_RENAME_INFO, rename, rename.length) === 0) {
      const code = api.lastError()
      if (code === ERROR_FILE_EXISTS || code === ERROR_ALREADY_EXISTS) return undefined
      throw new Error(`Win32 could not publish the new file (${code}).`)
    }
    published = true
    return await committed()
  } finally {
    const deletePending = !published && api.setInfo(handle, FILE_DISPOSITION_INFO, Buffer.from([1]), 1) === 0
    const closeFailed = api.close(handle) === 0
    if (deletePending || closeFailed) throw new Error('Win32 could not clean up the file handle.')
  }
}
