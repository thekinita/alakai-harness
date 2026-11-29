/** Host-owned strict Session checkpoints stored outside scoped project roots. */
import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, realpath } from 'node:fs/promises'
import { posix, win32 } from 'node:path'
import { WorkspaceIsolationUnavailableError } from '@alakai-harness/alakai-agent'
import type { StrictWorkspaceHistory } from '@alakai-harness/alakai-agent'
import { writeFileAtomic } from '@alakai-harness/alakai-atomic-write'
import type { SessionId } from '@alakai-harness/alakai-session'

const DIRECTORY = 'strict-session-journals'

function contains(root: string, path: string): boolean {
  const relative = win32.relative(root, path)
  return relative === '' || (!win32.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..\\'))
}

/** Resume records live in Harness home, outside every root admitted by the provider. */
export class StrictSessionJournal implements StrictWorkspaceHistory {
  constructor(protected readonly home: string, private readonly paths = posix) {}

  async load(sessionId: SessionId): Promise<string | undefined> {
    const filename = await this.filename(sessionId)
    try {
      const info = await lstat(filename)
      if (!info.isFile() || info.nlink !== 1 || info.size !== 65) return undefined
      const text = await readFile(filename, 'utf8')
      return /^[0-9a-f]{64}\n$/u.test(text) ? text.slice(0, -1) : undefined
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return undefined
      throw error
    }
  }

  async legacyRecord(sessionId: SessionId): Promise<'session' | 'directory' | 'absent'> {
    let directory: string
    try {
      directory = await this.directory(false)
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return 'absent'
      throw error
    }
    try {
      await lstat(this.paths.join(directory, this.key(sessionId)))
      return 'session'
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return 'directory'
      throw error
    }
  }

  async save(sessionId: SessionId, fingerprint: string): Promise<void> {
    await writeFileAtomic(await this.filename(sessionId), `${fingerprint}\n`, { mode: 0o600, dirMode: 0o700 })
  }

  protected async directory(create = true): Promise<string> {
    const home = await realpath(this.home)
    const directory = this.paths.join(home, DIRECTORY)
    if (create) await mkdir(directory, { recursive: true, mode: 0o700 })
    if (!(await lstat(directory)).isDirectory() || this.paths.relative(directory, await realpath(directory)) !== '') {
      throw new WorkspaceIsolationUnavailableError()
    }
    return directory
  }

  private async filename(sessionId: SessionId): Promise<string> {
    return this.paths.join(await this.directory(), this.key(sessionId))
  }

  private key(sessionId: SessionId): string {
    return createHash('sha256').update(sessionId).digest('hex')
  }
}

/** Windows checkpoint placement also requires an explicitly denied volume. */
export class WindowsStrictSessionJournal extends StrictSessionJournal {
  constructor(home: string) { super(home, win32) }

  /**
   * Keep each granted Workspace or Project disjoint from trusted Host data.
   * @param root - canonical Session directory verified by Workspace placement.
   * @param deniedVolumes - volume roots denied by native containment.
   */
  async verifyScope(root: string, deniedVolumes: readonly string[]): Promise<void> {
    const home = await realpath(this.home)
    if (contains(root, home) || contains(home, root)
      || !deniedVolumes.some(volume => win32.relative(volume, win32.parse(home).root) === '')) {
      throw new WorkspaceIsolationUnavailableError()
    }
    await this.directory()
  }
}
