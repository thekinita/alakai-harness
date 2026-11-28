/**
 * Public consumer types for Workspace registrations and scope requests.
 * @module @alakai-harness/alakai-workspace/src/types
 */

import type { Branded } from '@alakai-harness/alakai-brand'
import type { SessionId } from '@alakai-harness/alakai-session/types'
import type { TypertResource } from '@alakai-harness/alakai-typert-protocol'

/**
 * Identifies one workspace record. A generated uuid, never the path: path
 * normalization rewrites paths, and a reference anchor must stay stable.
 */
export type WorkspaceId = Branded<'WorkspaceId'>

/** Identifies a manually registered project directory within one Workspace. */
export type ProjectId = Branded<'ProjectId'>

/** Durable project metadata. Use scope resolution to verify current filesystem state. */
export interface WorkspaceProject {
  /** Stable registration id. */
  readonly id: ProjectId
  /** Owning Workspace. */
  readonly workspaceId: WorkspaceId
  /** Canonical Host directory path at registration. */
  readonly path: string
  /** ISO-8601 creation instant. */
  readonly createdAt: string
}

/** Select the Workspace directory itself or a project registered within that Workspace. */
export type WorkspaceScopeRequest =
  | { readonly kind: 'workspace'; readonly workspaceId: WorkspaceId }
  | { readonly kind: 'project'; readonly workspaceId: WorkspaceId; readonly projectId: ProjectId }

/** Refusal reasons for project registration and scope resolution. */
export type WorkspaceScopeRefusal =
  | 'workspace-not-found'
  | 'project-not-found'
  | 'invalid-path'
  | 'outside-workspace'
  | 'workspace-root'
  | 'unavailable'
  | 'alias'
  | 'mount'
  | 'identity-unavailable'
  | 'identity-changed'

/** Host filesystem identity, encoded in decimal to retain the full precision of stat values. */
export interface WorkspaceDirectoryIdentity {
  readonly device: string
  readonly inode: string
  readonly birthtimeNs: string
}

/**
 * A Host observation of the requested scope. A consumer must revalidate at
 * access time through its execution provider before granting access.
 */
export type VerifiedWorkspaceScope = WorkspaceScopeRequest & {
  readonly root: string
  readonly identity: WorkspaceDirectoryIdentity
}

/** Why a Session cannot enter or keep a verified placement. */
export type SessionPlacementRefusal = WorkspaceScopeRefusal | 'already-reserved' | 'attach-failed' | 'not-attached'

/** A placement reserved for a fresh Session before its log is created. */
export interface PreparedSessionPlacement {
  /** Immutable Host observation. It grants no filesystem or execution access. */
  readonly scope: VerifiedWorkspaceScope
  /**
   * Commit placement by adding the new Session to its Workspace account.
   * @param signal - Cancellation before the durable account write starts.
   * @returns after membership is durable. A failed write leaves the reservation unavailable for activation.
   */
  attach(signal?: AbortSignal): Promise<void>
}

declare module '@alakai-harness/alakai-typert-protocol' {
  interface TypertResourceMap {
    /** One Workspace; the Workspace Controller registers its default `workspaceId` wire field. */
    workspace: TypertResource<WorkspaceId>
  }

  interface RemoteErrorDetailsMap {
    /** No registration carries that Workspace identity. */
    'workspace/not-found': { readonly workspaceId: WorkspaceId }
  }
}

/**
 * Activity families a `workspace/session-activity` listener may report. This
 * package declares none: each provider merges its own key from a module both
 * its Host and Client faces import, so a consumer that renders the families
 * sees exactly the keys its program compiled and falls through to a generic
 * description for any other. The shipped providers merge `turn` (the Agent
 * registry), `job` (the job registry seam), `subagent` (the Subagent
 * runtime), and `schedule` (the Schedule plugin).
 */
export interface SessionActivityKindMap {}

/** One activity family key. */
export type SessionActivityKind = keyof SessionActivityKindMap

/** One active item of a family that has per-item identity. */
export interface SessionActivityItem {
  /** Family-specific identity: a session id, a job id, or a schedule id. */
  readonly id: string
  /** Display label when the family carries one (a job label, a subagent label). */
  readonly label?: string
}

/**
 * One reason a session counts as active for archive admission. Families with
 * per-item identity list their items so a caller can name what must stop.
 */
export interface SessionActivity {
  readonly kind: SessionActivityKind
  /** Active items of the family; absent for a family without per-item identity (`turn`). */
  readonly items?: readonly SessionActivityItem[]
}

/**
 * One workspace: a stable id over an existing directory, a display title, and
 * an ordered candidate account of Sessions. Membership uses a Session's
 * reservation when present and the original working directory for legacy Sessions.
 */
export interface Workspace {
  /** Stable record id (generated uuid). */
  readonly id: WorkspaceId

  /**
   * Canonical directory path: the `fs.realpath` of the path given at create
   * time (trailing slashes, `..`, and symlinks all resolved). Never rewritten
   * afterwards, even when the directory disappears (see {@link status}).
   */
  readonly path: string

  /** Display title. Defaults to the final path segment, or a filesystem root's own spelling; duplicates are allowed. */
  readonly title: string

  /** ISO-8601 creation instant, stamped at create and never rewritten. */
  readonly createdAt: string

  /** ISO-8601 instant of the last durable mutation (create counts as one). */
  readonly updatedAt: string

  /**
   * Accounted Sessions in manually owned order: a new Session is
   * prepended at attach, explicit reordering goes through
   * `insertSessionBefore`, and activity never reorders. The durable candidate
   * account is filtered synchronously: missing headers, mismatched reservations,
   * and invalid or mismatched legacy cwd values are never returned. A legacy cwd
   * whose realpath or directory stat fails with ENOENT preserves an existing
   * candidate, including a dangling symlink; other filesystem failures do not.
   * A subsequent mutation prunes filtered candidates, not missing-directory
   * candidates. This does not admit new sessions or recreate directories.
   */
  readonly sessionIds: readonly SessionId[]

  /**
   * Replace the display title durably.
   * @param title - New title; any string, duplicates across workspaces allowed.
   * @returns resolution after durability.
   */
  setTitle(title: string): Promise<void>

  /**
   * Prepend an unreserved Session to this Workspace's candidate account. An already
   * accounted id resolves without writing, aside from the durable
   * filtered-candidate prune every accepted mutation performs. A new id's
   * live or persisted
   * header cwd must resolve to an existing directory equal to {@link path};
   * unknown ids, missing or invalid cwd values, and mismatches reject without
   * writing.
   * @param sessionId - The session to record.
   * @returns resolution after durability.
   */
  attachSession(sessionId: SessionId): Promise<void>

  /**
   * Move an accounted session within the manual order, DOM-insertBefore-like:
   * with an anchor the session lands before it, without one it appends to the
   * end. Only the moved id changes position. A session or anchor absent from
   * the account rejects without writing; a move to the current position
   * resolves without writing, aside from the durable filtered-candidate
   * prune every accepted mutation performs; decided on the domain write
   * chain.
   * @param sessionId - The accounted session to move.
   * @param beforeSessionId - Accounted anchor to insert before; omitted appends.
   * @returns resolution after durability.
   */
  insertSessionBefore(sessionId: SessionId, beforeSessionId?: SessionId): Promise<void>

  /**
   * Remove a session from this workspace's account. Idempotent: an id not on
   * the account resolves without writing, aside from the durable
   * filtered-candidate prune every accepted mutation performs; decided on
   * the domain write chain like attach. Never touches the session's own stored log.
   * @param sessionId - The session to remove.
   * @returns resolution after durability.
   */
  detachSession(sessionId: SessionId): Promise<void>

  /**
   * Live directory check, uncached: whether {@link path} currently exists and
   * is a directory. A missing directory never mutates the record — the
   * directory may only be temporarily moved.
   * @returns `'ok'` when the directory exists, `'missing-dir'` otherwise.
   */
  status(): Promise<'ok' | 'missing-dir'>
}
