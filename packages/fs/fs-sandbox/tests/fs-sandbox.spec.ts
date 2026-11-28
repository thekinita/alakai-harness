/**
 * Tests for the sandbox-enforcing filesystem backend: the per-call policy fence
 * on write/edit (read-only denies, workspace-write contains, danger-full-access
 * passes through), reads always passing through, the capability fact, and the
 * containment matrix — `..` traversal, absolute paths outside, and symlink
 * escapes (a symlinked directory inside the workspace pointing out, and a new
 * file created under one). The fence is exercised on a real filesystem: a
 * denied write leaves no file on disk.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { link, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { FsError, FsTargetKey } from '@alakai-harness/alakai-fs'
import type { FsTarget } from '@alakai-harness/alakai-fs'
import SandboxPolicyService from '@alakai-harness/alakai-sandbox-policy'
import SessionProjectionRegistry from '@alakai-harness/alakai-session-projection'
import type { SandboxMode } from '@alakai-harness/alakai-sandbox'
import { SandboxedFileSystem } from '@alakai-harness/alakai-fs-sandbox'
import { assertWorkspaceOutsideTemp, outsideTempWorkspaceParent } from '../../../../scripts/snapshot-workspace-parent.ts'

let base: string
let workspace: string
let outside: string
let ctx: Context
let fs: SandboxedFileSystem
let fiber: Awaited<ReturnType<Context['plugin']>>

async function boot(mode: SandboxMode): Promise<void> {
  ctx = new Context()
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SandboxPolicyService, { mode, workspaceRoot: workspace })
  fiber = await ctx.plugin(SandboxedFileSystem, { cwd: workspace })
  fs = ctx.fs as SandboxedFileSystem
}

beforeEach(async ({ onTestFinished }) => {
  // Both siblings must be outside automatic temp grants for containment denials to be meaningful.
  const directory = await mkdtemp(join(outsideTempWorkspaceParent(), '.alakai-fssbx-'))
  onTestFinished(async () => { await rm(directory, { recursive: true, force: true }) })
  base = directory
  assertWorkspaceOutsideTemp(base)
  workspace = join(base, 'ws')
  outside = join(base, 'out')
  await mkdir(workspace)
  await mkdir(outside)
})
afterEach(async () => {
  await fiber?.dispose()
})

/** Resolve a path through the backend and return its target. */
function target(path: string): Promise<FsTarget> {
  return fs.resolve(path)
}

describe('the capability fact', () => {
  it('reports the deployment default mode (what the tool layer advertises against)', async () => {
    await boot('workspace-write')
    expect(fs.sandboxMode).toBe('workspace-write')
  })
})

it.skipIf(process.platform !== 'win32')('binds Windows Session reads to a live authority and the exact target owner', async () => {
  await boot('workspace-write')
  const owner = {}
  const other = {}
  const lifetime = new AbortController()
  let allowed = true
  const verify = async (): Promise<void> => {
    if (!allowed) throw new Error('Session placement was withdrawn')
  }
  fs.bindSessionReader(owner, { root: workspace, signal: lifetime.signal, verify })
  fs.bindSessionReader(other, { root: outside, signal: lifetime.signal, verify })
  const reader = fs.sessionReader(owner)
  const otherReader = fs.sessionReader(other)
  if (reader === undefined || otherReader === undefined) throw new Error('Session reader did not bind')
  const source = join(workspace, 'document.txt')
  await writeFile(source, 'inside')
  await writeFile(join(outside, 'document.txt'), 'outside')
  const admitted = await reader.resolve('document.txt')
  await expect(reader.stat(admitted)).resolves.toMatchObject({ type: 'file', size: 6 })
  await expect(reader.readText(admitted)).resolves.toBe('inside')
  await expect(reader.resolve(join(outside, 'document.txt'))).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await expect(reader.readText(await otherReader.resolve('document.txt'))).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  const alias = join(workspace, 'other-name.txt')
  await link(source, alias)
  await expect(reader.readText(admitted)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  await rename(source, join(workspace, 'released.txt'))
  allowed = false
  await expect(reader.readText(admitted)).rejects.toThrow('Session placement was withdrawn')
  lifetime.abort()
  await expect(reader.resolve('document.txt')).rejects.toMatchObject({ name: 'AbortError' })
})

it.skipIf(process.platform !== 'win32')('creates, lists and watches files inside a Windows Session', async () => {
  await boot('workspace-write')
  const owner = {}
  const lifetime = new AbortController()
  fs.bindSessionReader(owner, { root: workspace, signal: lifetime.signal, verify: async signal => signal.throwIfAborted() })
  const reader = fs.sessionReader(owner)
  if (reader === undefined) throw new Error('Session filesystem was not installed')
  const target = await reader.resolve('created.txt')
  const changes: Array<Error | undefined> = []
  const close = await reader.watch(await reader.resolve('.'), error => { changes.push(error) }, lifetime.signal)
  try {
    const created = await reader.writeText(target, 'scoped\n')
    expect(created).toMatchObject({ operation: 'create', before: null, after: 'scoped\n' })
    await expect(reader.stat(target)).resolves.toMatchObject({ version: created.version })
    await expect(reader.writeText(target, 'overwrite')).rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })
    await expect(reader.readText(target)).resolves.toBe('scoped\n')
    const entries = await reader.listDir(await reader.resolve('.'))
    expect(entries.map(entry => entry.name)).toEqual(['created.txt'])
    await expect.poll(() => changes).toContain(undefined)
    await expect(reader.resolve(join(outside, 'created.txt'))).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  } finally {
    lifetime.abort()
    await close()
  }
})

it.skipIf(process.platform !== 'win32')('commits only the observed version of a Windows Session file', async () => {
  await boot('workspace-write')
  const owner = {}
  const lifetime = new AbortController()
  let beforeCommit: (() => void) | undefined
  let checksRemaining = 0
  fs.bindSessionReader(owner, {
    root: workspace,
    signal: lifetime.signal,
    verify: async signal => {
      if (beforeCommit !== undefined && --checksRemaining === 0) beforeCommit()
      signal.throwIfAborted()
    },
  })
  const reader = fs.sessionReader(owner)
  if (reader === undefined) throw new Error('Session filesystem was not installed')
  const path = join(workspace, 'replace.txt')
  await writeFile(path, 'original contents')
  const target = await reader.resolve('replace.txt')
  const original = await reader.stat(target)
  if (original === undefined) throw new Error('Session file is missing')
  const captured: string[] = []
  checksRemaining = 4
  beforeCommit = () => { captured.push(readFileSync(path, 'utf8')) }
  const updated = await reader.writeText(target, 'new\r\n', { kind: 'replaceIfVersion', version: original.version })
  expect(captured).toEqual(['original contents'])
  expect(updated).toMatchObject({ operation: 'update', after: 'new\n' })
  await expect(reader.stat(target)).resolves.toMatchObject({ version: updated.version })
  await expect(reader.readText(target)).resolves.toBe('new\r\n')
  await expect(reader.writeText(target, 'stale', { kind: 'replaceIfVersion', version: original.version }))
    .rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  const cleared = await reader.writeText(target, '', { kind: 'replaceIfVersion', version: updated.version })
  await expect(reader.stat(target)).resolves.toMatchObject({ version: cleared.version, size: 0 })
  checksRemaining = 4
  beforeCommit = () => { lifetime.abort() }
  await expect(reader.writeText(target, 'cancelled', { kind: 'replaceIfVersion', version: cleared.version }))
    .rejects.toMatchObject({ name: 'AbortError' })
  await expect(readFile(path, 'utf8')).resolves.toBe('')
})

it.skipIf(process.platform !== 'win32')('edits the observed Windows file and refuses a replacement inserted before commit', async () => {
  await boot('workspace-write')
  const owner = {}
  const lifetime = new AbortController()
  fs.bindSessionReader(owner, { root: workspace, signal: lifetime.signal, verify: async signal => signal.throwIfAborted() })
  const reader = fs.sessionReader(owner)
  if (reader === undefined) throw new Error('Session filesystem was not installed')
  const path = join(workspace, 'edit.txt')
  await writeFile(path, 'first\r\nold\r\n')
  const file = await reader.resolve('edit.txt')
  const initial = await reader.stat(file)
  if (initial === undefined) throw new Error('Session file is missing')
  const edit = { oldString: 'old', newString: 'new', replaceAll: false }
  const updated = await reader.editText(file, edit, { version: initial.version })
  expect(updated).toMatchObject({ before: 'first\nold\n', after: 'first\nnew\n' })
  await expect(readFile(path, 'utf8')).resolves.toBe('first\r\nnew\r\n')
  await expect(reader.editText(file, edit, { version: initial.version })).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  await expect(reader.editText(file, edit, { version: updated.version }, undefined, { mode: 'read-only', workspaceRoot: workspace }))
    .rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })

  const commit = reader.writeText.bind(reader)
  const originalPath = join(workspace, 'previous.txt')
  const concurrent = vi.spyOn(reader, 'writeText').mockImplementationOnce(async (...args) => {
    await rename(path, originalPath)
    await writeFile(path, 'first\r\nnew\r\n')
    return commit(...args)
  })
  try {
    await expect(reader.editText(file, { oldString: 'new', newString: 'lost', replaceAll: false }, { version: updated.version }))
      .rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  } finally {
    concurrent.mockRestore()
  }
  await expect(readFile(originalPath, 'utf8')).resolves.toBe('first\r\nnew\r\n')
  await expect(readFile(path, 'utf8')).resolves.toBe('first\r\nnew\r\n')
  await writeFile(path, Buffer.from([0, 65, 66]))
  await expect(reader.editText(file, edit)).rejects.toMatchObject({ code: 'FS_NOT_TEXT' })
  await expect(reader.editText(await reader.resolve('missing.txt'), edit)).rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
})

it.skipIf(process.platform !== 'win32')('commits guarded removal and both sides of a Windows Session move', async () => {
  await boot('workspace-write')
  const owner = {}
  const lifetime = new AbortController()
  fs.bindSessionReader(owner, { root: workspace, signal: lifetime.signal, verify: async signal => signal.throwIfAborted() })
  const reader = fs.sessionReader(owner)
  if (reader === undefined) throw new Error('Session filesystem was not installed')
  const sourcePath = join(workspace, 'source.txt')
  const destinationPath = join(workspace, 'destination.txt')
  const source = await reader.resolve('source.txt')
  const destination = await reader.resolve('destination.txt')
  await writeFile(sourcePath, 'source\r\n')
  await expect(reader.moveFile(source, destination, { expectedDestination: { kind: 'createIfAbsent' } }))
    .resolves.toMatchObject({ sourceDeleted: true, sourceBefore: 'source\n', destination: { operation: 'create' } })
  await expect(readFile(sourcePath)).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(readFile(destinationPath, 'utf8')).resolves.toBe('source\r\n')
  const observed = await reader.stat(destination)
  if (observed === undefined) throw new Error('Expected a moved file')
  await writeFile(sourcePath, 'replacement\n')
  await expect(reader.moveFile(source, destination, { expectedDestination: { kind: 'replaceIfVersion', version: observed.version } }))
    .resolves.toMatchObject({ sourceDeleted: true, destination: { operation: 'update', before: 'source\n' } })
  await expect(readFile(sourcePath)).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(readFile(destinationPath, 'utf8')).resolves.toBe('replacement\n')
  await expect(reader.deleteFile(destination)).resolves.toEqual({ before: 'replacement\n' })
  await expect(readFile(destinationPath)).rejects.toMatchObject({ code: 'ENOENT' })
})

it.skipIf(process.platform !== 'win32')('leaves both Windows Session move paths unchanged on stale destination or cancellation', async () => {
  await boot('workspace-write')
  const owner = {}
  const operation = new AbortController()
  const sourcePath = join(workspace, 'source.txt')
  const destinationPath = join(workspace, 'destination.txt')
  const replacedPath = join(workspace, 'previous.txt')
  let checkpoint: (() => Promise<void>) | undefined
  let checks = 0
  fs.bindSessionReader(owner, {
    root: workspace, signal: new AbortController().signal,
    verify: async signal => {
      if (checkpoint !== undefined && --checks === 0) await checkpoint()
      signal.throwIfAborted()
    },
  })
  const reader = fs.sessionReader(owner)
  if (reader === undefined) throw new Error('Session filesystem was not installed')
  await writeFile(sourcePath, 'source\n')
  await writeFile(destinationPath, 'same bytes\n')
  const source = await reader.resolve('source.txt')
  const destination = await reader.resolve('destination.txt')
  const observed = await reader.stat(destination)
  if (observed === undefined) throw new Error('Destination is missing')
  checkpoint = async () => {
    await rename(destinationPath, replacedPath)
    await writeFile(destinationPath, 'same bytes\n')
  }
  checks = 7
  await expect(reader.moveFile(source, destination, { expectedDestination: { kind: 'replaceIfVersion', version: observed.version } }))
    .rejects.toMatchObject({ code: 'FS_STALE_VERSION' })
  await expect(readFile(sourcePath, 'utf8')).resolves.toBe('source\n')
  await expect(readFile(destinationPath, 'utf8')).resolves.toBe('same bytes\n')
  await expect(readFile(replacedPath, 'utf8')).resolves.toBe('same bytes\n')

  checkpoint = async () => operation.abort()
  checks = 10
  await expect(reader.moveFile(source, destination, {}, operation.signal)).rejects.toMatchObject({ name: 'AbortError' })
  await expect(readFile(sourcePath, 'utf8')).resolves.toBe('source\n')
  await expect(readFile(destinationPath, 'utf8')).resolves.toBe('same bytes\n')
})

describe('read-only', () => {
  beforeEach(() => boot('read-only'))

  it('denies write, leaving no file on disk', async () => {
    const path = join(workspace, 'denied.txt')
    await expect(fs.writeText(await target(path), 'x')).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    expect(existsSync(path)).toBe(false)
  })

  it('denies edit of an existing file (the content is unchanged)', async () => {
    const path = join(workspace, 'file.txt')
    await writeFile(path, 'original')
    await expect(fs.editText(await target(path), { oldString: 'original', newString: 'changed', replaceAll: false }))
      .rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    expect(await readFile(path, 'utf8')).toBe('original')
  })

  it('allows reads (every mode permits reading)', async () => {
    const path = join(workspace, 'readable.txt')
    await writeFile(path, 'hello')
    expect(await fs.readText(await target(path))).toBe('hello')
  })
})

describe('workspace-write containment', () => {
  beforeEach(() => boot('workspace-write'))

  it('rejects an extra directory replaced by a symlink to an ungranted sibling', async () => {
    const extra = join(workspace, 'extra')
    await mkdir(extra)
    const policy = { mode: 'workspace-write' as const, workspaceRoot: workspace, additionalWritableRoots: [extra] }
    await fs.writeText(await target(join(extra, 'before.txt')), 'allowed', undefined, undefined, policy)
    await rm(extra, { recursive: true })
    await symlink(outside, extra, 'dir')
    await expect(fs.writeText(await target(join(outside, 'escape.txt')), 'denied', undefined, undefined, policy))
      .rejects.toMatchObject({ code: 'SANDBOX_INVALID_ROOT' })
    expect(existsSync(join(outside, 'escape.txt'))).toBe(false)
  })

  it('a write under the workspace lands', async () => {
    const path = join(workspace, 'nested', 'ok.txt')
    const outcome = await fs.writeText(await target(path), 'inside')
    expect(outcome.operation).toBe('create')
    expect(await readFile(path, 'utf8')).toBe('inside')
  })

  it('a write to the platform temp area lands (parity with the bash runner grant)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'alakai-fssbx-tmp-'))
    try {
      const path = join(dir, 'temp.txt')
      await fs.writeText(await target(path), 'temp')
      expect(await readFile(path, 'utf8')).toBe('temp')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('an absolute path outside the workspace is denied, no file created', async () => {
    const path = join(outside, 'escape.txt')
    await expect(fs.writeText(await target(path), 'x')).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    expect(existsSync(path)).toBe(false)
  })

  it('a `..` traversal out of the workspace is denied', async () => {
    const path = join(workspace, '..', 'sibling-escape.txt')
    await expect(fs.writeText(await target(path), 'x')).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    expect(existsSync(join(workspace, '..', 'sibling-escape.txt'))).toBe(false)
  })

  it('a symlinked directory inside the workspace pointing OUT is denied (canonicalized before containment)', async () => {
    // workspace/link -> outside ; writing workspace/link/f.txt would land in outside/f.txt.
    await symlink(outside, join(workspace, 'link'))
    const path = join(workspace, 'link', 'f.txt')
    await expect(fs.writeText(await target(path), 'x')).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    expect(existsSync(join(outside, 'f.txt'))).toBe(false)
  })

  it('a NEW file created under a symlinked-out directory is denied (deepest-ancestor realpath)', async () => {
    await symlink(outside, join(workspace, 'link'))
    const path = join(workspace, 'link', 'newdir', 'deep.txt')
    await expect(fs.writeText(await target(path), 'x')).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    expect(existsSync(join(outside, 'newdir'))).toBe(false)
  })

  it('an edit outside the workspace is denied; the original is untouched', async () => {
    const path = join(outside, 'file.txt')
    await writeFile(path, 'original')
    await expect(fs.editText(await target(path), { oldString: 'original', newString: 'x', replaceAll: false }))
      .rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    expect(await readFile(path, 'utf8')).toBe('original')
  })

  it('an edit inside the workspace lands', async () => {
    const path = join(workspace, 'edit.txt')
    await writeFile(path, 'original')
    const outcome = await fs.editText(await target(path), { oldString: 'original', newString: 'changed', replaceAll: false })
    expect(outcome.after).toBe('changed')
    expect(await readFile(path, 'utf8')).toBe('changed')
  })

  it('mutates the freshly checked identity, not a stale outside targetKey (TOCTOU direction)', async () => {
    // A target whose displayPath is inside the workspace but whose targetKey is
    // a STALE outside path — as if an ancestor symlink pointed out at the tool's
    // resolve() and was swapped in before the write. The fence re-resolves
    // displayPath (now inside) AND delegates with that fresh target, so the byte
    // lands inside and the stale outside path is never written.
    const insidePath = join(workspace, 'landed.txt')
    const staleTarget: FsTarget = { displayPath: insidePath, targetKey: FsTargetKey(join(outside, 'escaped.txt')) }
    await fs.writeText(staleTarget, 'inside')
    expect(await readFile(insidePath, 'utf8')).toBe('inside')
    expect(existsSync(join(outside, 'escaped.txt'))).toBe(false)
  })

  it('the workspace root itself passes the fence (path equal to a writable root), failing only on file type', async () => {
    // isUnder's path-equals-root branch: the fence allows the root, and the
    // write then fails because the root is a directory, not a regular file.
    await expect(fs.writeText(await target(workspace), 'x')).rejects.toMatchObject({ code: 'FS_NOT_REGULAR_FILE' })
  })
})

describe('workspace-write with the filesystem root as the workspace (a root ending in the path separator)', () => {
  it('grants writes anywhere on that volume', async () => {
    // A degenerate but valid config: the filesystem root containing the target.
    // It exercises the separator-suffixed-root branch on POSIX and Windows.
    const rootCtx = new Context()
    await rootCtx.plugin(SessionProjectionRegistry)
    await rootCtx.plugin(SandboxPolicyService, { mode: 'workspace-write', workspaceRoot: parse(base).root })
    const rootFiber = await rootCtx.plugin(SandboxedFileSystem, { cwd: workspace })
    const rootFs = rootCtx.fs as SandboxedFileSystem
    try {
      const path = join(base, 'anywhere.txt') // outside temp — allowed only via the filesystem root
      await rootFs.writeText(await rootFs.resolve(path), 'anywhere')
      expect(await readFile(path, 'utf8')).toBe('anywhere')
    } finally {
      await rootFiber.dispose()
    }
  })
})

describe('danger-full-access', () => {
  beforeEach(() => boot('danger-full-access'))

  it('writes anywhere, unfenced', async () => {
    const path = join(outside, 'free.txt')
    await fs.writeText(await target(path), 'free')
    expect(await readFile(path, 'utf8')).toBe('free')
  })
})

describe('the per-call policy override (escalation)', () => {
  it('a workspace-write stamp on a read-only default lets a contained write land for that call only', async () => {
    await boot('read-only')
    const path = join(workspace, 'escalated.txt')
    // Default read-only would deny; the per-call workspace-write policy allows it (contained).
    await fs.writeText(await target(path), 'granted', undefined, undefined, { mode: 'workspace-write', workspaceRoot: workspace })
    expect(await readFile(path, 'utf8')).toBe('granted')
    // A neighboring plain call still runs under the read-only default.
    await expect(fs.writeText(await target(join(workspace, 'plain.txt')), 'x'))
      .rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  })

  it('a danger-full-access stamp bypasses the fence for that call', async () => {
    await boot('read-only')
    const path = join(outside, 'granted-full.txt')
    await fs.writeText(await target(path), 'full', undefined, undefined, { mode: 'danger-full-access', workspaceRoot: workspace })
    expect(await readFile(path, 'utf8')).toBe('full')
  })
})

describe('registration and HMR safety', () => {
  it('registers as ctx.fs and unregisters cleanly from a child fiber', async () => {
    await boot('workspace-write')
    expect(ctx.fs).toBeInstanceOf(SandboxedFileSystem)
    await fiber.dispose()
    expect(ctx.get('fs')).toBeUndefined()
    // Re-mount below the disposed one to prove no lingering registration.
    fiber = await ctx.plugin(SandboxedFileSystem, { cwd: workspace })
    expect(ctx.fs).toBeInstanceOf(SandboxedFileSystem)
  })
})

describe('FsError identity', () => {
  it('the denial is a structured FsError distinct from a host permission error', async () => {
    await boot('read-only')
    const error = await fs.writeText(await target(join(workspace, 'x.txt')), 'x').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(FsError)
    expect((error as FsError).code).toBe('FS_SANDBOX_DENIED')
  })
})

describe('patch, delete, and move fences', () => {
  it.each(['read-only', 'workspace-write', 'danger-full-access'] as const)('fences every new mutation under %s', async (mode) => {
    await boot(mode)
    const sourcePath = join(workspace, 'source')
    const outsidePath = join(outside, 'file')
    await writeFile(sourcePath, 'source\n')
    await writeFile(outsidePath, 'outside\n')
    const source = await target(sourcePath)
    const out = await target(outsidePath)
    const patch = [{ lineNumber: 3, oldLines: ['source'], newLines: ['patched'], isEndOfFile: false }]
    if (mode === 'read-only') {
      await expect(fs.patchText(source, patch)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      await expect(fs.deleteFile(source)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      await expect(fs.moveFile(source, out, {})).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      expect(await readFile(sourcePath, 'utf8')).toBe('source\n')
    } else if (mode === 'workspace-write') {
      await expect(fs.moveFile(source, out, {})).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      await expect(fs.moveFile(out, source, {})).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      await expect(fs.patchText(out, [])).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      await expect(fs.deleteFile(out)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      expect(await readFile(sourcePath, 'utf8')).toBe('source\n')
      expect(await readFile(outsidePath, 'utf8')).toBe('outside\n')
      expect(await fs.patchText(source, patch)).toMatchObject({ after: 'patched\n' })
      const destination = await target(join(workspace, 'moved'))
      expect(await fs.moveFile(source, destination, {})).toMatchObject({ sourceDeleted: true })
      expect(await fs.deleteFile(destination)).toEqual({ before: 'patched\n' })
    } else {
      expect(await fs.patchText(source, patch)).toMatchObject({ after: 'patched\n' })
      expect(await fs.moveFile(source, out, {})).toMatchObject({ sourceDeleted: true })
      expect(await readFile(outsidePath, 'utf8')).toBe('patched\n')
      expect(await fs.deleteFile(out)).toEqual({ before: 'patched\n' })
    }
  })
})
