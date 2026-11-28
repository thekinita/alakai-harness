/**
 * Resolution options for filesystem calls in the Session's current directory.
 * Non-agent calls leave directory defaults to the filesystem provider.
 * @module @alakai-harness/alakai-tool-fs/session-cwd
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@alakai-harness/alakai-agent'
import { FsError } from '@alakai-harness/alakai-fs'
import type { ToolExecution } from '@alakai-harness/alakai-tools'
import type {} from '@alakai-harness/alakai-working-directory'

/**
 * Resolve the current directory and cancellation for a filesystem call.
 * @param ctx - context containing the working-directory service.
 * @param exec - tool execution supplying the agent and cancellation.
 * @returns filesystem resolution options for this call.
 * @throws WorkspaceIsolationUnavailableError when a strict Session lacks verified filesystem authority.
 */
export async function sessionResolveOptions(
  ctx: Context,
  exec: ToolExecution,
): Promise<{ cwd?: string; signal?: AbortSignal }> {
  if (exec.agent !== undefined) ctx.get('agents')?.assertExecutionAvailable(exec.agent)
  if (exec.agent !== undefined && ctx.get('fs')?.sessionReader(exec.agent) !== undefined) {
    throw new FsError('This operation requires a verified Session filesystem implementation.', 'FS_SANDBOX_DENIED')
  }
  const cwd = exec.agent === undefined
    ? undefined
    : await ctx.workingDirectory.ensure(exec.agent, exec.signal)
  return { ...cwd !== undefined ? { cwd } : {}, signal: exec.signal }
}
