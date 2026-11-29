import { link, mkdir, mkdtemp, open, readFile, rename, rm, stat, symlink, truncate, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { FsTargetKey } from '@alakai-harness/alakai-fs'
import SandboxPolicyService from '@alakai-harness/alakai-sandbox-policy'
import SessionProjectionRegistry from '@alakai-harness/alakai-session-projection'
import { expect, it, onTestFinished, vi } from 'vitest'
import { SandboxedFileSystem } from '../src/index.ts'
import { LinuxPath, LinuxPathAccess } from '../src/linux-path-access.ts'

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  return { ...real, open: vi.fn(real.open) }
})

const linux = it.runIf(process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch))

async function fixture() {
  const scratch = await mkdtemp(join(tmpdir(), 'alakai-linux-session-reader-'))
  onTestFinished(() => rm(scratch, { recursive: true, force: true }))
  const root = join(scratch, 'project-a')
  const other = join(scratch, 'project-b')
  await mkdir(root)
  await mkdir(other)
  const inside = join(root, 'sample.txt')
  const exterior = join(other, 'sample.txt')
  await writeFile(inside, 'пример\n')
  await writeFile(exterior, 'sibling-secret')
  const info = await stat(root, { bigint: true })
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SandboxPolicyService, { mode: 'danger-full-access', workspaceRoot: scratch })
  await ctx.plugin(SandboxedFileSystem, { cwd: scratch })
  const owner = {}
  const lifetime = new AbortController()
  const verify = vi.fn(async (signal: AbortSignal) => signal.throwIfAborted())
  ctx.fs.bindSessionReader(owner, {
    root,
    rootIdentity: { device: String(info.dev), inode: String(BigInt.asUintN(64, info.ino)), birthtimeNs: String(info.birthtimeNs) },
    signal: lifetime.signal,
    verify,
  })
  const reader = ctx.fs.sessionReader(owner)
  if (reader === undefined) throw new Error('Expected an isolated Session reader')
  return { ctx, root, other, inside, exterior, lifetime, reader, verify }
}

linux('reads and lists verified entries and excludes the sibling, links, and forged targets', async () => {
  const { ctx, root, inside, exterior, reader, verify } = await fixture()
  await link(exterior, join(root, 'hard-alias'))
  await symlink(exterior, join(root, 'symlink'))
  await mkdir(join(root, 'subdir'))
  const target = await reader.resolve('sample.txt')
  const dir = await reader.resolve('.')
  const text = Buffer.from('пример\n')
  expect(reader.contains(dir, target)).toBe(true)
  expect(reader.fileUrl(target)).toBe(pathToFileURL(inside).href)
  await expect(reader.stat(target)).resolves.toMatchObject({ type: 'file', size: text.length })
  await expect(reader.readText(target)).resolves.toBe(text.toString())
  await expect(reader.readBytes(target, undefined, text.length)).resolves.toEqual(text)
  await expect(reader.readBytes(target, undefined, text.length - 1)).rejects.toMatchObject({ code: 'FS_TOO_LARGE' })
  await expect(reader.readByteRange(target, { offset: 1, length: 3 })).resolves.toEqual(text.subarray(1, 4))
  let streamed = ''
  for await (const chunk of await reader.streamText(target)) streamed += chunk
  expect(streamed).toBe(text.toString())
  expect((await reader.listDir(dir)).map(entry => entry.name)).toEqual(['sample.txt', 'subdir'])
  await expect(reader.lstat('missing')).resolves.toBeUndefined()
  await expect(reader.lstat('sample.txt', { cwd: root }, new AbortController().signal)).resolves.toMatchObject({ type: 'file' })
  await expect(reader.resolve('../project-b/sample.txt')).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await expect(reader.resolve(exterior)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  for (const alias of ['hard-alias', 'symlink']) {
    const denied = await reader.resolve(alias)
    await expect(reader.stat(denied)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    await expect(reader.readText(denied)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  }
  const forged = { displayPath: inside, targetKey: FsTargetKey(inside) }
  await expect(reader.readText(forged)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  expect(() => ctx.fs.bindSessionReader({}, { root, signal: new AbortController().signal, verify }))
    .toThrow(expect.objectContaining({ code: 'FS_SANDBOX_DENIED' }))
})

linux('bounds byte windows and rejects incompatible or missing content', async () => {
  const { root, reader } = await fixture()
  await writeFile(join(root, 'binary'), Buffer.from([0, 1]))
  await writeFile(join(root, 'bad-utf8'), Buffer.from([0xff]))
  const text = await reader.resolve('sample.txt')
  const directory = await reader.resolve('.')
  const missing = await reader.resolve('missing')
  await expect(reader.readText(await reader.resolve('binary'))).rejects.toMatchObject({ code: 'FS_NOT_TEXT' })
  await expect(reader.readText(await reader.resolve('bad-utf8'))).rejects.toMatchObject({ code: 'FS_NOT_TEXT' })
  await expect(reader.readBytes(text, undefined, -1)).rejects.toMatchObject({ code: 'FS_TOO_LARGE' })
  await expect(reader.readByteRange(text, { offset: -1, length: 1 })).rejects.toMatchObject({ code: 'FS_TOO_LARGE' })
  await expect(reader.readByteRange(text, { offset: 100, length: 1 })).resolves.toHaveLength(0)
  await expect(reader.readText(directory)).rejects.toMatchObject({ code: 'FS_NOT_REGULAR_FILE' })
  await expect(reader.listDir(text)).rejects.toMatchObject({ code: 'FS_NOT_DIRECTORY' })
  await expect(reader.listDir(missing)).rejects.toMatchObject({ code: 'FS_NOT_FOUND' })
  await expect(reader.readText(missing)).rejects.toMatchObject({ code: 'FS_NOT_FOUND' })
  const invalidName = Buffer.concat([Buffer.from(root + '/'), Buffer.from([0xff])])
  await writeFile(invalidName, 'invalid filename')
  try {
    expect((await reader.listDir(directory)).map(entry => entry.name)).toEqual(['bad-utf8', 'binary', 'sample.txt'])
  } finally {
    await unlink(invalidName)
  }
})

linux('refuses a substituted root even when the surrounding membership check succeeds', async () => {
  const { root, other, reader, verify } = await fixture()
  const target = await reader.resolve('sample.txt')
  const moved = other + '-original'
  verify.mockImplementationOnce(async () => {
    await rename(root, moved)
    await rename(other, root)
  })
  await expect(reader.readText(target)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await rename(root, other)
  await rename(moved, root)
  await expect(reader.readText(target)).resolves.toBe('пример\n')
})

linux('withholds buffered content after a target substitution or authority revocation', async () => {
  const { inside, lifetime, reader, verify } = await fixture()
  const target = await reader.resolve('sample.txt')
  verify.mockImplementationOnce(async signal => signal.throwIfAborted()).mockImplementationOnce(async () => {
    await rename(inside, inside + '.earlier')
    await writeFile(inside, 'updated content')
  })
  await expect(reader.readText(target)).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  await expect(reader.readText(target)).resolves.toBe('updated content')
  const revoked = new Error('Session membership revoked during the read')
  verify.mockImplementationOnce(async signal => signal.throwIfAborted()).mockImplementationOnce(async () => {
    lifetime.abort(revoked)
  })
  await expect(reader.readText(target)).rejects.toBe(revoked)
})

linux('invalidates an observation when a file is removed before it can be returned', async () => {
  const { inside, reader, verify } = await fixture()
  const target = await reader.resolve('sample.txt')
  verify.mockImplementationOnce(async signal => signal.throwIfAborted()).mockImplementationOnce(async () => {
    await rm(inside)
  })
  await expect(reader.stat(target)).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  await expect(reader.stat(target)).resolves.toBeUndefined()
})

linux('refuses to prepare on a Host without verified Linux path lookup', async () => {
  const { root, inside } = await fixture()
  expect(() => LinuxPathAccess.prepare().root(join(root, 'missing'))).toThrow(expect.objectContaining({ code: 'FS_SANDBOX_DENIED' }))
  const arch = Object.getOwnPropertyDescriptor(process, 'arch')!
  try {
    Object.defineProperty(process, 'arch', { ...arch, value: 'ia32' })
    expect(() => LinuxPathAccess.prepare()).toThrow(expect.objectContaining({ code: 'FS_SANDBOX_DENIED' }))
  } finally {
    Object.defineProperty(process, 'arch', arch)
  }
  using probe = vi.spyOn(LinuxPath.prototype, 'stat').mockReturnValueOnce(await stat(inside, { bigint: true }))
  expect(() => LinuxPathAccess.prepare()).toThrow(expect.objectContaining({ code: 'FS_SANDBOX_DENIED' }))
  expect(probe).toHaveBeenCalledOnce()
})

linux('preserves metadata for sizes beyond the exact number range and surfaces unexpected listing failures', async () => {
  const { reader } = await fixture()
  const target = await reader.resolve('sample.txt')
  const directory = await reader.resolve('.')
  const realStat = LinuxPath.prototype.stat
  using inspect = vi.spyOn(LinuxPath.prototype, 'stat').mockImplementation(function (this: LinuxPath) {
    const info = Reflect.apply(realStat, this, []) as ReturnType<LinuxPath['stat']>
    if (info.isFile()) info.size = BigInt(Number.MAX_SAFE_INTEGER) + 1n
    return info
  })
  const result = await reader.stat(target)
  expect(result).toMatchObject({ type: 'file' })
  expect(result?.size).toBeUndefined()
  expect(inspect).toHaveBeenCalled()

  const failure = new Error('Unexpected entry lookup failure')
  const entry = LinuxPathAccess.prototype.entry
  using lookup = vi.spyOn(LinuxPathAccess.prototype, 'entry').mockImplementation(function (this: LinuxPathAccess, root, path) {
    if (path === 'sample.txt') throw failure
    return Reflect.apply(entry, this, [root, path]) as ReturnType<LinuxPathAccess['entry']>
  })
  await expect(reader.listDir(directory)).rejects.toBe(failure)
  expect(lookup).toHaveBeenCalled()
})

linux('rejects file changes at payload reopen and after a partial read', async () => {
  const { inside, reader } = await fixture()
  const target = await reader.resolve('sample.txt')
  const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  const mockedOpen = vi.mocked(open)
  mockedOpen.mockImplementationOnce(async (path, flags, mode) => {
    await writeFile(inside, 'changed before opening the payload')
    return real.open(path, flags, mode)
  })
  await expect(reader.readText(target)).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  const truncateOnFirstRead = async (...args: Parameters<typeof real.open>) => {
    const file = await real.open(...args)
    vi.spyOn(file, 'read').mockImplementationOnce(async () => {
      await truncate(inside, 0)
      return { bytesRead: 0, buffer: Buffer.alloc(0) }
    })
    return file
  }
  mockedOpen.mockImplementationOnce(truncateOnFirstRead)
  await expect(reader.readBytes(target, undefined, 100)).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  await writeFile(inside, 'fixture for byte-range read')
  mockedOpen.mockImplementationOnce(truncateOnFirstRead)
  await expect(reader.readByteRange(target, { offset: 0, length: 2 })).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
})

linux('keeps writes and watches unavailable even under wider ordinary permission', async () => {
  const { inside, reader } = await fixture()
  const target = await reader.resolve('sample.txt')
  const destination = await reader.resolve('new.txt')
  const denied = { code: 'FS_SANDBOX_DENIED' }
  await expect(reader.watch(target, () => {}, new AbortController().signal)).rejects.toMatchObject(denied)
  await expect(reader.writeText(target, 'changed')).rejects.toMatchObject(denied)
  await expect(reader.deleteFile(target)).rejects.toMatchObject(denied)
  await expect(reader.moveFile(target, destination, {})).rejects.toMatchObject(denied)
  expect(await readFile(inside, 'utf8')).toBe('пример\n')
  await expect(reader.stat(destination)).resolves.toBeUndefined()
})
