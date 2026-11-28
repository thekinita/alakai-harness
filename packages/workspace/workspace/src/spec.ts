/**
 * The workspace domain declaration: record schema and the `defineDomain` spec
 * the registry opens. The zod schema validates the shipped format at the
 * durability boundary and is the direct source of a future RPC wire projection.
 * @module @alakai-harness/alakai-workspace/src/spec
 */

import { z } from 'zod'
import { brandString } from '@alakai-harness/alakai-brand'
import type { SessionId } from '@alakai-harness/alakai-session'
import { defineDomain, domainTable } from '@alakai-harness/alakai-storage-domain'
import type { ProjectId, WorkspaceId } from './types.ts'

/** Workspace id schema at the durable boundary; branding has no runtime representation. */
const workspaceId = z.string().transform(value => value as WorkspaceId)

const sessionId = z.string().transform(value => brandString<SessionId>(value))

/**
 * Durable shape of one workspace record. `path` is the `fs.realpath` canon
 * stamped at create; `sessionIds` is the ordered ownership account (array
 * order is display order); timestamps are ISO-8601 strings.
 */
export const workspaceRecord = z.object({
  path: z.string(),
  title: z.string(),
  sessionIds: z.array(sessionId),
  createdAt: z.string(),
  updatedAt: z.string(),
})

/** One stored workspace record, inferred from {@link workspaceRecord}. */
export type WorkspaceRecord = z.infer<typeof workspaceRecord>

/**
 * Recoverable two-write mutation marker. The marker is persisted before the
 * record/order pair can diverge, so startup can distinguish an interrupted
 * registry operation from unexplained medium corruption.
 */
const workspacePendingMutation = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('create'), workspaceId }),
  z.object({ operation: z.literal('delete'), workspaceId }),
])

/**
 * Durable registry state. `initialized` distinguishes a valid empty registry
 * from one that still needs the header-only history bootstrap;
 * `workspaceIds` is the authoritative display order. `archivedSessionIds` is
 * the registry-global archive set layered over workspace accounting: an
 * archived session keeps its `sessionIds` slot (unarchiving must restore the
 * position), so the set never participates in the one-owner accounting
 * invariant. `pinnedSessionIds` is the registry-global pin set in pin order
 * (most recently pinned first); pinning and archival are mutually
 * exclusive, so archiving drops the session's pin. Both session sets are
 * defaulted so records written before the fields parse unchanged.
 */
export const workspaceDomainState = z.object({
  initialized: z.boolean(),
  /** First-use Workspace identity, retained after its registration is deleted. */
  defaultWorkspaceId: workspaceId.optional(),
  workspaceIds: z.array(workspaceId),
  archivedSessionIds: z.array(sessionId).default([]),
  pinnedSessionIds: z.array(sessionId).default([]),
  pendingMutation: workspacePendingMutation.optional(),
})

/** Durable registry state inferred from {@link workspaceDomainState}. */
export type WorkspaceDomainState = z.infer<typeof workspaceDomainState>

/**
 * The workspace domain spec: one `workspaces` table keyed by
 * {@link WorkspaceId} plus the bootstrap/order singleton. The registry opens
 * this through `ctx.storage.domain`; the spec object is the single source of
 * the domain's identity, version, and schemas.
 */
export const workspaceDomainSpec = defineDomain({
  name: 'workspace',
  version: 2,
  global: {
    schema: workspaceDomainState,
    initial: { initialized: false, workspaceIds: [], archivedSessionIds: [], pinnedSessionIds: [] },
  },
  tables: { workspaces: domainTable<WorkspaceId, WorkspaceRecord>(workspaceRecord) },
})

const directoryIdentity = z.object({
  device: z.string().regex(/^[0-9]+$/),
  inode: z.string().regex(/^[1-9][0-9]*$/),
  birthtimeNs: z.string().regex(/^[1-9][0-9]*$/),
})

const projectRegistration = z.object({
  id: z.uuid().transform(value => brandString<ProjectId>(value)),
  path: z.string(),
  identity: directoryIdentity,
  createdAt: z.iso.datetime(),
})

const workspaceProjectsRecord = z.object({
  rootIdentity: directoryIdentity,
  projects: z.array(projectRegistration),
})

/** Durable identity and registrations for a Workspace whose root the Host has verified. */
export type WorkspaceProjectsRecord = z.infer<typeof workspaceProjectsRecord>

/** Separate project records keep the existing Workspace account and Session media unchanged. */
export const workspaceProjectsDomainSpec = defineDomain({
  name: 'workspace_projects',
  version: 1,
  tables: { projects: domainTable<WorkspaceId, WorkspaceProjectsRecord>(workspaceProjectsRecord) },
})

const bindingFields = { workspaceId, root: z.string(), identity: directoryIdentity }

const sessionPlacement = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('workspace'), ...bindingFields }),
  z.object({ kind: z.literal('project'), ...bindingFields, projectId: projectRegistration.shape.id }),
])

/** Session reservations survive separately from Workspace order and Session logs. */
export const workspaceSessionScopesDomainSpec = defineDomain({
  name: 'workspace_session_scopes',
  version: 1,
  tables: { bindings: domainTable<SessionId, z.infer<typeof sessionPlacement>>(sessionPlacement) },
})
