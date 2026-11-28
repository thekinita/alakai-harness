/**
 * Shared path resolution and regular-file validation for model-facing read tools.
 * @module @alakai-harness/alakai-tool-fs/src/read-target
 */

import type { Context } from '@deepseek-ai/cordis'
import { FsError } from '@alakai-harness/alakai-fs'
import type { FsInfo, FsTarget, SessionFileReader } from '@alakai-harness/alakai-fs'
import type { ToolExecution } from '@alakai-harness/alakai-tools'
import { sessionResolveOptions } from './session-cwd.ts'

/**
 * Resolve a model-supplied path, observe absence, and require a regular file.
 * @param ctx - the plugin context providing filesystem resolution and observation events.
 * @param exec - the current tool execution, including the owning Agent and cancellation.
 * @param requestedPath - the raw path supplied to the tool.
 * @returns the chosen reader, resolved target, and its single stat result.
 */
export async function resolveRegularReadTarget(
  ctx: Context,
  exec: ToolExecution,
  requestedPath: string,
): Promise<{ reader: SessionFileReader; target: FsTarget; info: FsInfo }> {
  const scoped = exec.agent === undefined ? undefined : ctx.fs.sessionReader(exec.agent)
  const reader = scoped ?? ctx.fs
  const options = scoped === undefined ? await sessionResolveOptions(ctx, exec) : { signal: exec.signal }
  const target = await reader.resolve(requestedPath, options)
  const info = await reader.stat(target, exec.signal)
  if (info === undefined) {
    ctx.emit('fs/observed', target, { kind: 'absent' }, exec)
    throw new FsError(`cannot read "${target.displayPath}": not found`, 'FS_NOT_FOUND')
  }
  if (info.type !== 'file') {
    throw new FsError(`cannot read "${target.displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
  }
  return { reader, target, info }
}
