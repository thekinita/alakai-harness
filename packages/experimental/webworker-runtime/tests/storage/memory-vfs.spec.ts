/**
 * The identity, timestamp, link, mutation, and durability-sink guarantees
 * MemoryVfs owes its consumers, asserted directly rather than through the
 * `node:fs` bridge.
 *
 * `alakai-fs-local` builds a version token from `dev:ino:size:mtimeNs:ctimeNs` and
 * refuses a write whose token moved since it read. Two properties carry that:
 * `ino` identifies the entry at a path, and `mtimeMs` moves on every write. The
 * timestamp cases freeze the clock, because these writes are in memory and two
 * revisions routinely land in the same millisecond — a real-clock test passes
 * whether or not the strict increment exists.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryVfs } from '../../src/storage/memory.ts'
import type { VfsBigIntStats, VfsMutation, VfsMutationSink, VfsStats } from '../../src/storage/types.ts'

const identity = (vfs: MemoryVfs, path: string): bigint =>
  (vfs.statSync(path, { bigint: true }) as VfsBigIntStats).ino

const linkCount = (vfs: MemoryVfs, path: string): bigint =>
  (vfs.statSync(path, { bigint: true }) as VfsBigIntStats).nlink

const modified = (vfs: MemoryVfs, path: string): number => (vfs.statSync(path) as VfsStats).mtimeMs

afterEach(() => { vi.restoreAllMocks() })

describe('entry identity', () => {
  it('distinguishes paths and holds each identity across repeated stats', () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/one.txt', 'one')
    vfs.seed('/alakai/two.txt', 'two')
    const first = identity(vfs, '/alakai/one.txt')
    expect(identity(vfs, '/alakai/two.txt')).not.toBe(first)
    expect(identity(vfs, '/alakai/one.txt')).toBe(first)
  })

  it('forgets the identities under a directory removed as a subtree', () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/skills/git/SKILL.md', '# git\n')
    const before = identity(vfs, '/alakai/skills/git/SKILL.md')
    vfs.rmSync('/alakai/skills', { recursive: true })
    vfs.seed('/alakai/skills/git/SKILL.md', '# git rebuilt\n')
    expect(identity(vfs, '/alakai/skills/git/SKILL.md')).not.toBe(before)
  })

  it('moves the source identity when a file replaces another path', () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/from.txt', 'moved')
    vfs.seed('/alakai/to.txt', 'replaced')
    const [source, destination] = [identity(vfs, '/alakai/from.txt'), identity(vfs, '/alakai/to.txt')]
    vfs.renameSync('/alakai/from.txt', '/alakai/to.txt')
    const renamed = identity(vfs, '/alakai/to.txt')
    expect(vfs.readFileSync('/alakai/to.txt', 'utf8')).toBe('moved')
    expect([renamed === source, renamed === destination]).toEqual([true, false])
  })
})

describe('modification time', () => {
  it('hydrates explicit metadata without confusing timestamps with permission bits', () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/restored', 'value', { mode: 0o600, mtimeMs: 1_600_000_000_000 })
    vfs.seedDirectory('/alakai/restored-directory', { mode: 0o700, mtimeMs: 1_600_000_000_001 })
    const stats = vfs.statSync('/alakai/restored') as VfsStats
    const directory = vfs.statSync('/alakai/restored-directory') as VfsStats
    expect([stats.mode & 0o777, stats.mtimeMs]).toEqual([0o600, 1_600_000_000_000])
    expect([directory.mode & 0o777, directory.mtimeMs]).toEqual([0o700, 1_600_000_000_001])
  })

  it('advances on every write even while the clock stands still', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/log.jsonl', 'first\n')
    const seeded = modified(vfs, '/alakai/log.jsonl')
    vfs.writeFileSync('/alakai/log.jsonl', 'second\n')
    const written = modified(vfs, '/alakai/log.jsonl')
    vfs.appendFileSync('/alakai/log.jsonl', 'third\n')
    const appended = modified(vfs, '/alakai/log.jsonl')
    vfs.truncateSync('/alakai/log.jsonl', 6)
    const truncated = modified(vfs, '/alakai/log.jsonl')
    expect([written > seeded, appended > written, truncated > appended]).toEqual([true, true, true])
    // One millisecond per revision: the increment is the minimum that separates
    // two tokens, not a coarser bump that would skew a real timestamp.
    expect(truncated - seeded).toBe(3)
  })

  it('takes the clock once the clock has passed the entry', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/log.jsonl', 'first\n')
    clock.mockReturnValue(1_700_000_005_000)
    vfs.writeFileSync('/alakai/log.jsonl', 'second\n')
    expect(modified(vfs, '/alakai/log.jsonl')).toBe(1_700_000_005_000)
  })

  it('extends truncation with zero bytes', async () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/file', new Uint8Array([1, 2]))
    vfs.truncateSync('/alakai/file', 5)
    expect([...vfs.readFileSync('/alakai/file') as Uint8Array]).toEqual([1, 2, 0, 0, 0])
    const handle = vfs.open('/alakai/file', 'r+')
    await handle.truncate(7)
    expect([...vfs.readFileSync('/alakai/file') as Uint8Array]).toEqual([1, 2, 0, 0, 0, 0, 0])
  })

  it('advances a directory only when its immediate entry set changes', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    const vfs = new MemoryVfs()
    vfs.seedDirectory('/alakai/workspace')
    const empty = modified(vfs, '/alakai/workspace')
    vfs.writeFileSync('/alakai/workspace/file.txt', 'one')
    const created = modified(vfs, '/alakai/workspace')
    vfs.writeFileSync('/alakai/workspace/file.txt', 'two')
    const rewritten = modified(vfs, '/alakai/workspace')
    vfs.rmSync('/alakai/workspace/file.txt')
    const removed = modified(vfs, '/alakai/workspace')
    expect([created > empty, rewritten === created, removed > rewritten]).toEqual([true, true, true])
  })
})

describe('mutation publication', () => {
  it('publishes only committed runtime changes and keeps image seeding silent', () => {
    const vfs = new MemoryVfs()
    const mutations: VfsMutation[] = []
    vfs.subscribe((mutation) => { mutations.push(mutation) })
    vfs.seed('/alakai/seeded.txt', 'seeded')
    expect(mutations).toEqual([])
    vfs.writeFileSync('/alakai/seeded.txt', 'changed')
    vfs.mkdirSync('/alakai/created')
    vfs.chmodSync('/alakai/created', 0o700)
    vfs.renameSync('/alakai/seeded.txt', '/alakai/renamed.txt')
    vfs.rmSync('/alakai/created', { recursive: true })
    expect(mutations.map(mutation => ({
      kind: mutation.kind,
      path: mutation.path,
      ...mutation.kind === 'write' ? { entryChanged: mutation.entryChanged } : {},
      ...mutation.kind === 'chmod' ? { mode: mutation.mode } : {},
    }))).toEqual([
      { kind: 'write', path: '/alakai/seeded.txt', entryChanged: false },
      { kind: 'mkdir', path: '/alakai/created' },
      { kind: 'chmod', path: '/alakai/created', mode: 0o700 },
      { kind: 'remove', path: '/alakai/seeded.txt' },
      { kind: 'write', path: '/alakai/renamed.txt', entryChanged: true },
      { kind: 'remove', path: '/alakai/created' },
    ])
    const renamed = mutations[4]
    expect(renamed?.kind === 'write' && new TextDecoder().decode(renamed.bytes)).toBe('changed')
    expect(() => { vfs.writeFileSync('/missing/file', 'no') }).toThrow(/ENOENT/)
    expect(mutations).toHaveLength(6)
  })

  it('contains a faulty observer and lets disposal stop later notifications', () => {
    const vfs = new MemoryVfs()
    vfs.seedDirectory('/alakai')
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const first = vfs.subscribe(() => { throw new Error('observer failed') })
    const seen: string[] = []
    const second = vfs.subscribe((mutation) => { seen.push(mutation.path) })
    vfs.writeFileSync('/alakai/one', '1')
    first()
    second()
    vfs.writeFileSync('/alakai/two', '2')
    expect(seen).toEqual(['/alakai/one'])
    expect(reported).toHaveBeenCalledOnce()
  })

  it('feeds the same complete mutations to a durable sink and live subscribers', async () => {
    const recorded: VfsMutation[] = []
    let flushes = 0
    const sink: VfsMutationSink = {
      record: (mutation) => { recorded.push(mutation) },
      flush: async () => { flushes += 1 },
    }
    const vfs = new MemoryVfs({ sink })
    vfs.seedDirectory('/alakai')
    const observed: VfsMutation[] = []
    vfs.subscribe((mutation) => { observed.push(mutation) })
    vfs.writeFileSync('/alakai/log', 'a')
    vfs.appendFileSync('/alakai/log', 'bc')
    await vfs.flush()
    expect(observed).toEqual(recorded)
    expect(observed[0]).toBe(recorded[0])
    expect(recorded[0]).toMatchObject({ kind: 'write', path: '/alakai/log', mode: 0o644, entryChanged: true })
    expect(recorded[1]).toMatchObject({ kind: 'write', path: '/alakai/log', mode: 0o644, entryChanged: false, appendedFrom: 1 })
    expect(recorded[1]?.kind === 'write' && new TextDecoder().decode(recorded[1].bytes)).toBe('abc')
    expect(flushes).toBe(1)
  })

  it('publishes descriptor writes at the file identity current path', () => {
    const mutations: VfsMutation[] = []
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/source', 'old')
    const descriptor = vfs.openFileSync('/alakai/source', 'r+')
    vfs.subscribe((mutation) => { mutations.push(mutation) })
    vfs.renameSync('/alakai/source', '/alakai/destination')
    mutations.length = 0
    descriptor.write(0, new TextEncoder().encode('new'))
    expect(mutations.map(mutation => mutation.path)).toEqual(['/alakai/destination'])
    expect(vfs.readFileSync('/alakai/destination', 'utf8')).toBe('new')
    vfs.unlinkSync('/alakai/destination')
    mutations.length = 0
    descriptor.write(0, new TextEncoder().encode('detached'))
    expect(mutations).toEqual([])
    expect(new TextDecoder().decode(descriptor.read(0, descriptor.stat().size))).toBe('detached')
  })

  it('reports the path identity through a BigInt file handle stat', async () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/session.lock', '')
    const handle = vfs.open('/alakai/session.lock', 'w')
    const held = await handle.stat({ bigint: true }) as VfsBigIntStats
    const current = vfs.statSync('/alakai/session.lock', { bigint: true }) as VfsBigIntStats

    expect([held.dev, held.ino]).toEqual([current.dev, current.ino])
    await handle.chmod(0o600)
    expect((vfs.statSync('/alakai/session.lock') as VfsStats).mode & 0o777).toBe(0o600)
    await handle.close()
  })

  it('decomposes a directory rename into replayable destination state', () => {
    const recorded: VfsMutation[] = []
    const vfs = new MemoryVfs({
      sink: { record: (mutation) => { recorded.push(mutation) }, flush: () => Promise.resolve() },
    })
    vfs.seedDirectory('/alakai/staging/nested', { mode: 0o700 })
    vfs.seed('/alakai/staging/nested/file', 'value', { mode: 0o600 })
    vfs.renameSync('/alakai/staging', '/alakai/published')

    expect(recorded.map(mutation => [mutation.kind, mutation.path])).toEqual([
      ['remove', '/alakai/staging'],
      ['mkdir', '/alakai/published'],
      ['mkdir', '/alakai/published/nested'],
      ['write', '/alakai/published/nested/file'],
    ])
    expect(recorded[3]).toMatchObject({ kind: 'write', mode: 0o600, entryChanged: true })
    expect(recorded[3]?.kind === 'write' && new TextDecoder().decode(recorded[3].bytes)).toBe('value')
  })
})

describe('directory rename', () => {
  it('rejects file, non-empty directory, and missing-parent destinations before mutation', () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/source/nested/file', 'source')
    vfs.seed('/alakai/file', 'destination')
    vfs.seed('/alakai/non-empty/child', 'destination')
    const mutations: VfsMutation[] = []
    vfs.subscribe((mutation) => { mutations.push(mutation) })

    expect(() => { vfs.renameSync('/alakai/source', '/alakai/file') })
      .toThrow(expect.objectContaining({ code: 'ENOTDIR' }))
    expect(() => { vfs.renameSync('/alakai/source', '/alakai/non-empty') })
      .toThrow(expect.objectContaining({ code: 'ENOTEMPTY' }))
    expect(() => { vfs.renameSync('/alakai/source', '/missing/destination') })
      .toThrow(expect.objectContaining({ code: 'ENOENT' }))

    expect(vfs.readFileSync('/alakai/source/nested/file', 'utf8')).toBe('source')
    expect(vfs.readFileSync('/alakai/file', 'utf8')).toBe('destination')
    expect(vfs.readFileSync('/alakai/non-empty/child', 'utf8')).toBe('destination')
    expect(mutations).toEqual([])
  })

  it('replaces an empty directory with the source subtree', () => {
    const vfs = new MemoryVfs()
    vfs.seedDirectory('/alakai/source/nested', { mode: 0o700 })
    vfs.seed('/alakai/source/nested/file', 'source')
    vfs.seedDirectory('/alakai/destination', { mode: 0o711 })

    vfs.renameSync('/alakai/source', '/alakai/destination')

    expect(vfs.existsSync('/alakai/source')).toBe(false)
    expect(vfs.readFileSync('/alakai/destination/nested/file', 'utf8')).toBe('source')
    expect((vfs.statSync('/alakai/destination') as VfsStats).mode & 0o777).toBe(0o755)
    expect((vfs.statSync('/alakai/destination/nested') as VfsStats).mode & 0o777).toBe(0o700)
  })
})

describe('hard links', () => {
  it('shares identity, bytes, and mode until one name is removed', () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/session.jsonl', 'committed\n')
    vfs.linkSync('/alakai/session.jsonl', '/alakai/session-latest.jsonl')
    vfs.linkSync('/alakai/session-latest.jsonl', '/alakai/session-archive.jsonl')
    expect(identity(vfs, '/alakai/session-latest.jsonl')).toBe(identity(vfs, '/alakai/session.jsonl'))
    expect(linkCount(vfs, '/alakai/session.jsonl')).toBe(3n)
    expect(vfs.readFileSync('/alakai/session-latest.jsonl', 'utf8')).toBe('committed\n')
    const changedPaths: string[] = []
    vfs.subscribe((mutation) => { changedPaths.push(mutation.path) })
    vfs.appendFileSync('/alakai/session.jsonl', 'appended\n')
    expect(changedPaths).toEqual([
      '/alakai/session.jsonl',
      '/alakai/session-latest.jsonl',
      '/alakai/session-archive.jsonl',
    ])
    expect(vfs.readFileSync('/alakai/session.jsonl', 'utf8')).toBe('committed\nappended\n')
    expect(vfs.readFileSync('/alakai/session-latest.jsonl', 'utf8')).toBe('committed\nappended\n')
    vfs.chmodSync('/alakai/session-latest.jsonl', 0o600)
    expect((vfs.statSync('/alakai/session.jsonl') as VfsStats).mode & 0o777).toBe(0o600)
    vfs.unlinkSync('/alakai/session-latest.jsonl')
    expect(linkCount(vfs, '/alakai/session.jsonl')).toBe(2n)
    vfs.unlinkSync('/alakai/session-archive.jsonl')
    expect(linkCount(vfs, '/alakai/session.jsonl')).toBe(1n)
    expect(vfs.readFileSync('/alakai/session.jsonl', 'utf8')).toBe('committed\nappended\n')
  })

  it('treats rename between names of the same node as a no-op', () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/source', 'value')
    vfs.linkSync('/alakai/source', '/alakai/alias')
    const mutations: VfsMutation[] = []
    vfs.subscribe((mutation) => { mutations.push(mutation) })

    vfs.renameSync('/alakai/source', '/alakai/alias')

    expect(vfs.readFileSync('/alakai/source', 'utf8')).toBe('value')
    expect(vfs.readFileSync('/alakai/alias', 'utf8')).toBe('value')
    expect(linkCount(vfs, '/alakai/source')).toBe(2n)
    expect(mutations).toEqual([])
  })

  it('retargets linked names through file replacement and directory moves', () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/replacement', 'replacement')
    vfs.seed('/alakai/target', 'old')
    vfs.linkSync('/alakai/target', '/alakai/target-alias')
    const replaced = vfs.openFileSync('/alakai/target', 'r+')
    vfs.renameSync('/alakai/replacement', '/alakai/target')
    const mutations: VfsMutation[] = []
    vfs.subscribe((mutation) => { mutations.push(mutation) })

    replaced.write(0, new TextEncoder().encode('changed'))
    expect(mutations.map(mutation => mutation.path)).toEqual(['/alakai/target-alias'])
    expect(vfs.readFileSync('/alakai/target', 'utf8')).toBe('replacement')
    expect(vfs.readFileSync('/alakai/target-alias', 'utf8')).toBe('changed')
    expect(linkCount(vfs, '/alakai/target-alias')).toBe(1n)

    vfs.seed('/alakai/tree/file', 'tree')
    vfs.linkSync('/alakai/tree/file', '/alakai/outside')
    const moved = vfs.openFileSync('/alakai/tree/file', 'r+')
    vfs.renameSync('/alakai/tree', '/alakai/moved')
    mutations.length = 0
    moved.write(0, new TextEncoder().encode('moved'))
    expect(mutations.map(mutation => mutation.path)).toEqual(['/alakai/outside', '/alakai/moved/file'])
    expect(linkCount(vfs, '/alakai/moved/file')).toBe(2n)

    vfs.rmSync('/alakai/moved', { recursive: true })
    mutations.length = 0
    moved.write(0, new TextEncoder().encode('kept!'))
    expect(mutations.map(mutation => mutation.path)).toEqual(['/alakai/outside'])
    expect(vfs.readFileSync('/alakai/outside', 'utf8')).toBe('kept!')
    expect(linkCount(vfs, '/alakai/outside')).toBe(1n)
  })

  it('rejects renaming a file over an existing directory', () => {
    const vfs = new MemoryVfs()
    vfs.seed('/alakai/file', 'value')
    vfs.seedDirectory('/alakai/directory')
    expect(() => { vfs.renameSync('/alakai/file', '/alakai/directory') }).toThrow(expect.objectContaining({ code: 'EISDIR' }))
    expect(vfs.readFileSync('/alakai/file', 'utf8')).toBe('value')
    expect(vfs.statSync('/alakai/directory').isDirectory()).toBe(true)
  })
})
