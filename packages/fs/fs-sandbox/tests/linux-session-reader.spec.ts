import { chmod, link, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, symlink, truncate, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { FsTargetKey } from '@alakai-harness/alakai-fs'
import SandboxPolicyService from '@alakai-harness/alakai-sandbox-policy'
import SessionProjectionRegistry from '@alakai-harness/alakai-session-projection'
import { expect, it, onTestFinished, vi } from 'vitest'
import { SandboxedFileSystem } from '../src/index.ts'
import { LinuxManagedWorkspace } from '../src/linux-managed-workspace.ts'
import { LinuxPath, LinuxPathAccess } from '../src/linux-path-access.ts'

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  return { ...real, open: vi.fn(real.open) }
})

const linux = it.runIf(process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch))

async function fixture(managed = false) {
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
  await ctx.plugin(SandboxedFileSystem, { cwd: scratch, ...managed ? { linuxManagedRoot: scratch } : {} })
  function bindReader() {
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
    return { lifetime, reader, verify }
  }
  return { ctx, scratch, root, other, inside, exterior, bindReader, ...bindReader() }
}

const managedLinux = it.runIf(process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch) && process.geteuid?.() !== 0)

managedLinux('serializes scoped writers, checks both move guards, and refuses raw writes to managed storage', async () => {
  const { ctx, scratch, root, inside, exterior, reader, bindReader } = await fixture(true)
  const editor = bindReader().reader
  const source = await reader.resolve('sample.txt')
  const editorTarget = await editor.resolve('sample.txt')
  const initial = await reader.stat(source)
  if (initial === undefined) throw new Error('Expected an initial file revision')
  const updates = await Promise.allSettled([
    editor.editText(editorTarget, { oldString: 'пример', newString: 'editor', replaceAll: false }, { version: initial.version }),
    reader.editText(source, { oldString: 'пример', newString: 'agent', replaceAll: false }, { version: initial.version }),
  ])
  expect(updates[0]).toMatchObject({ status: 'fulfilled', value: { before: 'пример\n', after: 'editor\n' } })
  expect(updates[1]).toMatchObject({ status: 'rejected', reason: { code: 'FS_STALE_VERSION' } })
  expect(() => new LinuxManagedWorkspace(scratch)).toThrow(expect.objectContaining({ code: 'FS_SANDBOX_DENIED' }))
  await expect(ctx.fs.writeText(await ctx.fs.resolve(inside), 'raw write')).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  expect(ctx.fs.processPathFromHostPath(inside)).toBeUndefined()
  await expect(reader.deleteFile(source, undefined, undefined, { mode: 'read-only', workspaceRoot: root }))
    .rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await expect(readFile(inside, 'utf8')).resolves.toBe('editor\n')

  const protectedVersion = await reader.stat(source)
  if (protectedVersion === undefined) throw new Error('Expected an updated source revision')
  await mkdir(join(root, 'nested'))
  const destination = await reader.resolve('nested/target.txt')
  const created = await reader.writeText(destination, 'destination\r\n', { kind: 'createIfAbsent' })
  await expect(reader.moveFile(source, destination, {
    expectedSource: { version: initial.version },
    expectedDestination: { kind: 'replaceIfVersion', version: created.version },
  })).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  await expect(reader.moveFile(source, destination, {
    expectedSource: { version: protectedVersion.version },
    expectedDestination: { kind: 'replaceIfVersion', version: initial.version },
  })).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  await expect(reader.readText(source)).resolves.toBe('editor\n')
  await expect(reader.readText(destination)).resolves.toBe('destination\r\n')

  await symlink(exterior, join(root, 'alias.txt'))
  await link(exterior, join(root, 'hard.txt'))
  for (const name of ['alias.txt', 'hard.txt']) {
    const alias = await reader.resolve(name)
    await expect(reader.moveFile(source, alias, {})).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    await expect(reader.moveFile(alias, destination, {})).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  }
  await expect(readFile(exterior, 'utf8')).resolves.toBe('sibling-secret')
  await expect(reader.moveFile(source, destination, {
    expectedSource: { version: protectedVersion.version },
    expectedDestination: { kind: 'replaceIfVersion', version: created.version },
  })).resolves.toMatchObject({ sourceDeleted: true, sourceBefore: 'editor\n',
    destination: { operation: 'update', before: 'destination\n', after: 'editor\n' } })
  await expect(reader.stat(source)).resolves.toBeUndefined()
  const moved = await reader.stat(destination)
  if (moved === undefined) throw new Error('Expected the committed destination revision')
  await expect(reader.deleteFile(destination, { version: created.version })).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  await expect(reader.deleteFile(destination, { version: moved.version })).resolves.toEqual({ before: 'editor\n' })
  await expect(reader.stat(destination)).resolves.toBeUndefined()
})

managedLinux('refuses untrusted metadata and discards an unpublished write when the Session is revoked', async () => {
  const { root, scratch, inside, reader, verify, lifetime } = await fixture(true)
  const target = await reader.resolve('sample.txt')
  const before = await reader.stat(target)
  if (before === undefined) throw new Error('Expected the initial file revision')
  await chmod(root, 0o777)
  await expect(reader.deleteFile(target)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await chmod(root, 0o755)

  const denied = new Error('membership withdrawn')
  verify.mockImplementationOnce(async () => {}).mockImplementationOnce(async () => {
    lifetime.abort(denied)
  })
  await expect(reader.writeText(target, 'should stay unpublished', { kind: 'replaceIfVersion', version: before.version }))
    .rejects.toBe(denied)
  await expect(readFile(inside, 'utf8')).resolves.toBe('пример\n')
  await expect(readdir(join(scratch, '.alakai-mutation-staging'))).resolves.toEqual([])
})

managedLinux('leaves the moved directory and its replacement untouched when the parent changes before publication', async () => {
  const { root, scratch, reader, verify } = await fixture(true)
  const nested = join(root, 'nested')
  const displaced = join(root, 'displaced')
  await mkdir(nested)
  await writeFile(join(nested, 'target.txt'), 'original')
  const target = await reader.resolve('nested/target.txt')
  const before = await reader.stat(target)
  if (before === undefined) throw new Error('Expected the original file revision')
  verify.mockImplementationOnce(async () => {}).mockImplementationOnce(async () => {
    await rename(nested, displaced)
    await mkdir(nested)
    await writeFile(join(nested, 'target.txt'), 'replacement')
  })
  await expect(reader.writeText(target, 'should stay unpublished', { kind: 'replaceIfVersion', version: before.version }))
    .rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  await expect(readFile(join(displaced, 'target.txt'), 'utf8')).resolves.toBe('original')
  await expect(readFile(join(nested, 'target.txt'), 'utf8')).resolves.toBe('replacement')
  await expect(readdir(join(scratch, '.alakai-mutation-staging'))).resolves.toEqual([])
})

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

linux('refuses unsupported mutations and leaves occupied root names untouched', async () => {
  const { inside, reader } = await fixture()
  const target = await reader.resolve('sample.txt')
  const destination = await reader.resolve('new.txt')
  const denied = { code: 'FS_SANDBOX_DENIED' }
  const original = await reader.stat(target)
  if (original === undefined) throw new Error('Fixture file disappeared')
  await expect(reader.writeText(target, 'changed', { kind: 'replaceIfVersion', version: original.version }))
    .rejects.toMatchObject(denied)
  await expect(reader.writeText(target, 'changed')).rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })
  await expect(reader.deleteFile(target)).rejects.toMatchObject(denied)
  await expect(reader.moveFile(target, destination, {})).rejects.toMatchObject(denied)
  expect(await readFile(inside, 'utf8')).toBe('пример\n')
  await expect(reader.stat(destination)).resolves.toBeUndefined()
})

linux('publishes exactly one root creation and honors the Session permission mode', async () => {
  const { root, reader, exterior } = await fixture()
  const target = await reader.resolve('new.txt')
  const nested = join(root, 'nested')
  await mkdir(nested)
  const signal = new AbortController().signal
  await expect(reader.writeText(target, 'read only', undefined, signal, { mode: 'read-only', workspaceRoot: root }))
    .rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await expect(reader.writeText(await reader.resolve('nested/new.txt'), 'nested outside this operation'))
    .rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await expect(reader.resolve(exterior)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  const outcomes = await Promise.allSettled(['first', 'second'].map(content => reader.writeText(target, content, { kind: 'createIfAbsent' })))
  const created = outcomes.find(outcome => outcome.status === 'fulfilled')
  const refused = outcomes.find(outcome => outcome.status === 'rejected')
  expect(created?.value).toMatchObject({ operation: 'create', before: null })
  expect(refused?.reason).toMatchObject({ code: 'FS_NOT_OBSERVED' })
  await expect(reader.readText(target)).resolves.toBe(created?.value.after)
  await expect(reader.stat(target)).resolves.toMatchObject({ version: created?.value.version })
  const info = await stat(join(root, 'new.txt'))
  expect(info.nlink).toBe(1)
  expect(info.mode & 0o777).toBe(0o600)
})

linux('leaves staging unnamed when the grant or root changes before publication', async () => {
  const { root, other, reader, verify, lifetime } = await fixture()
  const target = await reader.resolve('new.txt')
  const held = other + '-earlier'
  verify.mockImplementationOnce(async signal => signal.throwIfAborted()).mockImplementationOnce(async () => {
    await rename(root, held)
    await rename(other, root)
  })
  await expect(reader.writeText(target, 'staged bytes')).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await expect(stat(join(held, 'new.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(stat(join(root, 'new.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
  await rename(root, other)
  await rename(held, root)
  const reason = new Error('Workspace grant revoked before publication')
  verify.mockImplementationOnce(async signal => signal.throwIfAborted()).mockImplementationOnce(async () => lifetime.abort(reason))
  await expect(reader.writeText(target, 'staged bytes')).rejects.toBe(reason)
  await expect(stat(join(root, 'new.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
})

linux('refuses unsupported publication and oversized staging without creating a directory entry', async () => {
  const { root, reader } = await fixture()
  const target = await reader.resolve('new.txt')
  await expect(reader.writeText(target, 'x'.repeat(32 * 1024 * 1024 + 1))).rejects.toMatchObject({ code: 'FS_TOO_LARGE' })
  const failure = Object.assign(new Error('Unnamed files are unavailable'), { code: 'EOPNOTSUPP' })
  vi.mocked(open).mockRejectedValueOnce(failure)
  await expect(reader.writeText(target, 'cannot stage')).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED', cause: failure })
  const paths = LinuxPathAccess.prepare()
  using directory = paths.root(root)
  expect(() => paths.publishNewFile(-1, directory, 'new.txt')).toThrow(expect.objectContaining({ code: 'FS_SANDBOX_DENIED' }))
  await expect(reader.stat(target)).resolves.toBeUndefined()
})

linux('reports updates and stops a file watch when the verified parent is replaced', async () => {
  const { root, reader } = await fixture()
  const folder = join(root, 'nested')
  const watched = join(folder, 'watch.txt')
  await mkdir(folder)
  const target = await reader.resolve('nested/watch.txt')
  const created = Promise.withResolvers<Error | undefined>()
  const refused = Promise.withResolvers<Error | undefined>()
  const callback = vi.fn<(error?: Error) => void>().mockImplementationOnce(created.resolve).mockImplementationOnce(refused.resolve)
  const stop = await reader.watch(target, callback, new AbortController().signal)
  onTestFinished(stop)
  await writeFile(watched, 'created inside the project')
  await expect(created.promise).resolves.toBeUndefined()
  await rename(folder, join(root, 'old'))
  await mkdir(folder)
  await writeFile(watched, 'contents of replacement parent')
  await expect(refused.promise).resolves.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await stop()
  expect(callback.mock.calls).toEqual([[], [expect.objectContaining({ code: 'FS_SANDBOX_DENIED' })]])
})

linux('observes direct file edits under a watched directory and ends on authority revocation', async () => {
  const { root, inside, lifetime, reader } = await fixture()
  const target = await reader.resolve(root)
  const changed = Promise.withResolvers<Error | undefined>()
  const revoked = Promise.withResolvers<Error | undefined>()
  const callback = vi.fn<(error?: Error) => void>().mockImplementationOnce(changed.resolve).mockImplementationOnce(revoked.resolve)
  const stop = await reader.watch(target, callback, new AbortController().signal)
  onTestFinished(stop)
  await writeFile(inside, 'longer bytes within the watched directory')
  await expect(changed.promise).resolves.toBeUndefined()
  lifetime.abort(new Error('Workspace grant withdrawn'))
  await expect(revoked.promise).resolves.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await stop()
  expect(callback).toHaveBeenCalledTimes(2)
})

linux('drains a canceled watch and surfaces a callback failure to the owner', async () => {
  const { inside, reader } = await fixture()
  const target = await reader.resolve('sample.txt')
  const signal = new AbortController()
  const changed = vi.fn()
  const stop = await reader.watch(target, changed, signal.signal)
  onTestFinished(stop)
  signal.abort()
  await stop()
  expect(changed).not.toHaveBeenCalled()

  const entered = Promise.withResolvers<undefined>()
  const failure = new Error('Workspace change callback failed')
  const stopFailed = await reader.watch(target, () => {
    entered.resolve(undefined)
    throw failure
  }, new AbortController().signal)
  onTestFinished(() => stopFailed().catch(() => undefined))
  await writeFile(inside, 'new content')
  await entered.promise
  await expect(stopFailed()).rejects.toBe(failure)
})

linux('refuses watches through a hard link or an unavailable parent directory', async () => {
  const { root, reader, exterior } = await fixture()
  await link(exterior, join(root, 'outside-link'))
  const signal = new AbortController().signal
  const callback = vi.fn()
  for (const path of ['outside-link', 'missing-folder/leaf']) {
    await expect(reader.watch(await reader.resolve(path), callback, signal)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  }
  expect(callback).not.toHaveBeenCalled()
})

linux('keeps an unchanged watch quiet and refuses a later directory or hard link at the watched name', async () => {
  const { root, exterior, reader, verify } = await fixture()
  for (const [name, reseat] of [
    ['future-directory', (path: string) => mkdir(path)],
    ['future-hard-link', (path: string) => link(exterior, path)],
  ] as const) {
    const target = await reader.resolve(name)
    const refused = Promise.withResolvers<Error | undefined>()
    const callback = vi.fn<(error?: Error) => void>(refused.resolve)
    const stop = await reader.watch(target, callback, new AbortController().signal)
    onTestFinished(stop)
    verify.mockClear()
    await vi.waitFor(() => expect(verify.mock.calls.length).toBeGreaterThanOrEqual(2))
    expect(callback).not.toHaveBeenCalled()
    await reseat(join(root, name))
    await expect(refused.promise).resolves.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    await stop()
    expect(callback).toHaveBeenCalledOnce()
  }
})

linux('refuses watch startup when its parent becomes a regular file after the first observation', async () => {
  const { root, reader, verify } = await fixture()
  const parent = join(root, 'changing-parent')
  await mkdir(parent)
  const target = await reader.resolve('changing-parent/leaf.txt')
  verify.mockImplementationOnce(async signal => signal.throwIfAborted())
    .mockImplementationOnce(async signal => signal.throwIfAborted())
    .mockImplementationOnce(async () => {
      await rm(parent, { recursive: true })
      await writeFile(parent, 'regular file instead of the once-verified directory')
    })
  await expect(reader.watch(target, () => {}, new AbortController().signal)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
})
