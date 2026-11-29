/**
 * Host observations of canonical Workspace and project directory identities.
 * This module owns registration-time path checks. Execution providers must
 * verify the actual object they access.
 * @module
 */

import { constants, type BigIntStats } from 'node:fs'
import fs, { access, lstat, opendir, readFile, realpath, stat } from 'node:fs/promises'
import { join, normalize, parse, sep } from 'node:path'
import { fullyQualifiedWorkspacePath } from './paths.ts'
import type { WorkspaceDirectoryIdentity, WorkspaceScopeRefusal } from './types.ts'

/** A scope request the Host could not confirm. The reason is safe to project to clients. */
export class WorkspaceScopeError extends Error {
  /**
   * @param reason - Machine-readable refusal.
   * @param options - Original cause for Host diagnostics, when available.
   */
  constructor(readonly reason: WorkspaceScopeRefusal, options?: ErrorOptions) {
    super(`Workspace scope refused: ${reason}`, options)
    this.name = 'WorkspaceScopeError'
  }
}

interface ObservedDirectory {
  readonly path: string
  readonly identity: WorkspaceDirectoryIdentity
}

interface ScopeObservation {
  readonly workspace: ObservedDirectory
  readonly root: ObservedDirectory
}

const isWindows = process.platform === 'win32'

/** Whether this Host has a supported directory identity implementation. */
export const supportsWorkspaceScopeInspection = isWindows || process.platform === 'linux' || process.platform === 'darwin'

function scopePath(path: string): string {
  if (!fullyQualifiedWorkspacePath(path) || path.includes('\0')) {
    throw new WorkspaceScopeError('invalid-path')
  }
  if (isWindows && (!/^[A-Za-z]:[\\/]/.test(path) || path.slice(2).includes(':'))) {
    throw new WorkspaceScopeError('invalid-path')
  }
  const components = isWindows ? path.split(/[\\/]/) : path.split('/')
  if (components.includes('..')) throw new WorkspaceScopeError('invalid-path')
  const normalized = normalize(path)
  return normalized.length === parse(normalized).root.length
    ? normalized
    : normalized.replace(isWindows ? /[\\/]+$/ : /\/+$/, '')
}

const directSpelling = (path: string): string => isWindows ? path.toLowerCase() : path

function isDescendant(parent: string, child: string, separator = sep): boolean {
  const prefix = parent.endsWith(separator) ? parent : parent + separator
  return child !== parent && child.startsWith(prefix)
}

/**
 * Compare filesystem identity without converting stat values to lossy numbers.
 * @param left - Previously observed directory identity.
 * @param right - Directory identity to compare.
 * @returns Whether the two observations carry the same identity.
 */
export function sameDirectoryIdentity(left: WorkspaceDirectoryIdentity, right: WorkspaceDirectoryIdentity): boolean {
  return left.device === right.device && left.inode === right.inode && left.birthtimeNs === right.birthtimeNs
}

function directoryIdentity(info: BigIntStats): WorkspaceDirectoryIdentity {
  // Node exposes Linux's unsigned inode through a signed 64-bit BigInt field.
  const inode = process.platform === 'linux' ? BigInt.asUintN(64, info.ino) : info.ino
  if (info.dev < 0n || inode <= 0n || info.birthtimeNs <= 0n) {
    throw new WorkspaceScopeError('identity-unavailable')
  }
  return { device: info.dev.toString(), inode: inode.toString(), birthtimeNs: info.birthtimeNs.toString() }
}

async function inspectDirectory(path: string): Promise<ObservedDirectory> {
  const noFollow = await lstat(path, { bigint: true })
  if (noFollow.isSymbolicLink()) throw new WorkspaceScopeError('alias')
  if (!noFollow.isDirectory()) throw new WorkspaceScopeError('unavailable')
  if (isWindows) {
    // libuv only classifies drive-letter junctions as symbolic links.
    // Opening without and with reparse processing exposes volume mount changes.
    const followed = await stat(path, { bigint: true })
    if (noFollow.dev !== followed.dev) throw new WorkspaceScopeError('mount')
    if (!followed.isDirectory() || noFollow.ino !== followed.ino || noFollow.birthtimeNs !== followed.birthtimeNs) {
      throw new WorkspaceScopeError('alias')
    }
  }
  const canonical = await realpath(path)
  if (directSpelling(canonical) !== directSpelling(path)) throw new WorkspaceScopeError('alias')
  return { path: canonical, identity: directoryIdentity(noFollow) }
}

async function inspectChain(path: string, parent: ObservedDirectory | undefined): Promise<ObservedDirectory> {
  const start = parent?.path ?? parse(path).root
  const suffix = path.slice(start.length).split(sep).filter(part => part !== '')
  let current = parent ?? await inspectDirectory(start)
  for (const part of suffix) {
    const next = await inspectDirectory(join(current.path, part))
    if (parent !== undefined && next.identity.device !== parent.identity.device) {
      throw new WorkspaceScopeError('mount')
    }
    current = next
  }
  return current
}

async function verifyLinuxMounts(workspace: string, project: string): Promise<void> {
  let data: string
  try {
    data = await readFile('/proc/self/mountinfo', 'utf8')
  } catch (error) {
    throw new WorkspaceScopeError('identity-unavailable', { cause: error })
  }
  checkLinuxMounts(data, workspace, project)
}

/**
 * Refuse nested Linux mounts, including same-device bind mounts.
 * @param data - Contents of the current process's mountinfo file.
 * @param workspace - Canonical Workspace path.
 * @param project - Canonical project path below the Workspace.
 */
export function checkLinuxMounts(data: string, workspace: string, project: string): void {
  const mountPoints = data.trimEnd().split('\n').map((line) => {
    const encoded = line.split(' ')[4]
    if (encoded === undefined || !encoded.startsWith('/')) throw new WorkspaceScopeError('identity-unavailable')
    return encoded.replace(/\\([0-7]{3})/g, (_, digits: string) => String.fromCharCode(Number.parseInt(digits, 8)))
  })
  if (mountPoints.some(path => isDescendant(workspace, path, '/') && (path === project || isDescendant(path, project, '/')))) {
    throw new WorkspaceScopeError('mount')
  }
}

async function inspectScope(workspacePath: string, projectPath: string | undefined): Promise<ScopeObservation> {
  const workspace = await inspectChain(workspacePath, undefined)
  if (projectPath === undefined) return { workspace, root: workspace }
  const start = directSpelling(workspace.path)
  const target = directSpelling(projectPath)
  if (start !== target && !isDescendant(start, target)) throw new WorkspaceScopeError('outside-workspace')

  // Resolve the requested spelling before walking it from the canonical parent.
  // In a case-sensitive Windows directory, a case-folded match can name a sibling.
  const project = await realpath(projectPath)
  if (project === workspace.path) throw new WorkspaceScopeError('workspace-root')
  if (!isDescendant(workspace.path, project)) throw new WorkspaceScopeError('outside-workspace')
  const root = await inspectChain(projectPath, workspace)
  if (root.path !== project || sameDirectoryIdentity(workspace.identity, root.identity)) {
    throw new WorkspaceScopeError('alias')
  }
  if (process.platform === 'linux') await verifyLinuxMounts(workspace.path, root.path)
  return { workspace, root }
}

async function verifyReadable(observation: ObservedDirectory): Promise<void> {
  if (!isWindows) {
    await access(observation.path, constants.R_OK | constants.X_OK)
    await using directory = await fs.open(observation.path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
    const actual = await directory.stat({ bigint: true })
    if (!sameDirectoryIdentity(observation.identity, directoryIdentity(actual))) {
      throw new WorkspaceScopeError('identity-changed')
    }
    return
  }
  const directory = await opendir(observation.path, { bufferSize: 1 })
  try {
    await directory.read()
  } finally {
    await directory.close()
  }
}

const sameObservation = (left: ObservedDirectory, right: ObservedDirectory): boolean =>
  left.path === right.path && sameDirectoryIdentity(left.identity, right.identity)

/**
 * Observe the registered Workspace and an optional project as ordinary,
 * readable directories. An inconsistent observation refuses the request.
 * @param workspacePath - Canonical path from the durable Workspace record.
 * @param projectPath - Requested project path. Omit to observe the Workspace root.
 * @returns Last observations of the Workspace and selected root.
 */
export async function verifyScopeDirectories(
  workspacePath: string,
  projectPath: string | undefined,
): Promise<ScopeObservation> {
  if (!supportsWorkspaceScopeInspection) throw new WorkspaceScopeError('identity-unavailable')
  const workspace = scopePath(workspacePath)
  const project = projectPath === undefined ? undefined : scopePath(projectPath)
  try {
    const before = await inspectScope(workspace, project)
    await verifyReadable(before.workspace)
    if (project !== undefined) await verifyReadable(before.root)
    const after = await inspectScope(workspace, project)
    if (!sameObservation(before.workspace, after.workspace) || !sameObservation(before.root, after.root)) {
      throw new WorkspaceScopeError('identity-changed')
    }
    return after
  } catch (error) {
    if (error instanceof Error && 'code' in error) {
      throw new WorkspaceScopeError('unavailable', { cause: error })
    }
    throw error
  }
}
