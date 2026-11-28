/**
 * Persists a verified Workspace root and its project registrations in one
 * record. WorkspaceRegistry serializes these operations with parent deletion.
 * @module
 */

import { randomUUID } from 'node:crypto'
import { brandString } from '@alakai-harness/alakai-brand'
import type { KvTable } from '@alakai-harness/alakai-storage-domain'
import { sameDirectoryIdentity, verifyScopeDirectories, WorkspaceScopeError } from './scope-paths.ts'
import type { WorkspaceProjectsRecord } from './spec.ts'
import type {
  ProjectId,
  VerifiedWorkspaceScope,
  Workspace,
  WorkspaceDirectoryIdentity,
  WorkspaceId,
  WorkspaceProject,
  WorkspaceScopeRequest,
} from './types.ts'

type ProjectRegistration = WorkspaceProjectsRecord['projects'][number]

function projectMetadata(workspaceId: WorkspaceId, registration: ProjectRegistration): WorkspaceProject {
  const { id, path, createdAt } = registration
  return { id, workspaceId, path, createdAt }
}

function verifyStoredIdentity(
  stored: WorkspaceDirectoryIdentity,
  observed: WorkspaceDirectoryIdentity,
): void {
  if (!sameDirectoryIdentity(stored, observed)) throw new WorkspaceScopeError('identity-changed')
}

/** Workspace project persistence. Only WorkspaceRegistry supplies registered parent entities. */
export class WorkspaceProjects {
  /** @param table - Durable per-Workspace project registrations. */
  constructor(private readonly table: KvTable<WorkspaceId, WorkspaceProjectsRecord>) {}

  /**
   * List project registrations for one Workspace.
   * @param workspaceId - Workspace whose registered projects are requested.
   * @returns Project metadata in registration order, including unavailable directories.
   */
  list(workspaceId: WorkspaceId): readonly WorkspaceProject[] {
    return this.table.get(workspaceId)?.projects.map(project => projectMetadata(workspaceId, project)) ?? []
  }

  /**
   * Verify and register a directory under an existing Workspace.
   * @param workspace - Registered parent Workspace.
   * @param path - Fully qualified candidate directory on the Host.
   * @returns The existing or newly committed project and whether it was created.
   */
  async add(workspace: Workspace, path: string): Promise<{ readonly project: WorkspaceProject; readonly created: boolean }> {
    const previous = this.table.get(workspace.id)
    const observed = await verifyScopeDirectories(workspace.path, path)
    if (previous !== undefined) verifyStoredIdentity(previous.rootIdentity, observed.workspace.identity)
    const projects = previous?.projects ?? []
    const existing = projects.find(project => project.path === observed.root.path)
    if (existing !== undefined) {
      verifyStoredIdentity(existing.identity, observed.root.identity)
      return { project: projectMetadata(workspace.id, existing), created: false }
    }
    if (projects.some(project => sameDirectoryIdentity(project.identity, observed.root.identity))) {
      throw new WorkspaceScopeError('alias')
    }
    const registration: ProjectRegistration = {
      id: brandString<ProjectId>(randomUUID()),
      path: observed.root.path,
      identity: observed.root.identity,
      createdAt: new Date().toISOString(),
    }
    await this.table.put(workspace.id, {
      rootIdentity: observed.workspace.identity,
      projects: [...projects, registration],
    })
    return { project: projectMetadata(workspace.id, registration), created: true }
  }

  /**
   * Verify the requested scope against its registered directory identities.
   * @param workspace - Registered parent Workspace selected by the request.
   * @param request - Scope selection with project lookup restricted to the parent.
   * @returns A live observation after matching previously recorded identities.
   */
  async resolve(workspace: Workspace, request: WorkspaceScopeRequest): Promise<VerifiedWorkspaceScope> {
    const previous = this.table.get(workspace.id)
    const project = request.kind === 'project'
      ? previous?.projects.find(project => project.id === request.projectId)
      : undefined
    if (request.kind === 'project' && project === undefined) throw new WorkspaceScopeError('project-not-found')
    const observed = await verifyScopeDirectories(workspace.path, project?.path)
    if (previous === undefined) {
      await this.table.put(workspace.id, { rootIdentity: observed.workspace.identity, projects: [] })
    } else {
      verifyStoredIdentity(previous.rootIdentity, observed.workspace.identity)
    }
    if (project !== undefined) {
      if (observed.root.path !== project.path) throw new WorkspaceScopeError('identity-changed')
      verifyStoredIdentity(project.identity, observed.root.identity)
    }
    const directory = { root: observed.root.path, identity: observed.root.identity }
    return request.kind === 'project'
      ? { kind: 'project', workspaceId: workspace.id, projectId: request.projectId, ...directory }
      : { kind: 'workspace', workspaceId: workspace.id, ...directory }
  }

  /**
   * Remove derived registrations after the parent deletion commits.
   * @param workspaceId - Deleted parent registration.
   * @returns Resolution after the project record is absent.
   */
  async remove(workspaceId: WorkspaceId): Promise<void> {
    await this.table.delete(workspaceId)
  }
}
