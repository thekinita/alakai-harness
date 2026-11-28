/** Search over targets minted by the verified Session filesystem. */
import type { Context } from '@deepseek-ai/cordis'
import type { SessionFileReader, FsTarget } from '@alakai-harness/alakai-fs'
import type { ToolExecution } from '@alakai-harness/alakai-tools'
import { posix, relative } from 'node:path'
import { SearchError } from './search-core.ts'

/**
 * Resolve the caller's scoped reader, or enforce admission before ordinary path discovery.
 * @param ctx - Host service context.
 * @param exec - current tool execution.
 * @returns the Session reader when attached.
 */
export function sessionSearchReader(ctx: Context, exec: ToolExecution): SessionFileReader | undefined {
  if (exec.agent === undefined) return undefined
  const reader = ctx.get('fs')?.sessionReader(exec.agent)
  if (reader === undefined) ctx.get('agents')?.assertExecutionAvailable()
  return reader
}

/**
 * Share one byte budget across traversal, file reads, and retained results.
 * @param limit - deployment search budget.
 * @returns charge function reporting the remaining allowance.
 */
export function scopedSearchBudget(limit: number): (charge: number) => number {
  let remaining = limit
  return charge => {
    remaining -= charge
    if (remaining <= 0) {
      throw new SearchError('Session search exceeded its budget. Narrow the path or pattern.', 'SEARCH_RAW_OUTPUT_OVERFLOW')
    }
    return remaining
  }
}

/** Regular file and its path relative to the Session root. */
export interface ScopedSearchFile {
  readonly target: FsTarget
  readonly path: string
}

/**
 * Traverse verified directories, yielding only targets from the selected reader.
 * @param reader - the caller's Session filesystem.
 * @param requested - optional directory or regular file to search.
 * @param signal - operation cancellation.
 * @param charge - charge for traversal work.
 * @param excluded - directory names that are never traversed.
 * @returns Session-relative regular file targets in stable traversal order.
 */
export async function* scopedSearchFiles(
  reader: SessionFileReader, requested: string | undefined, signal: AbortSignal,
  charge: (bytes: number) => number, excluded: readonly string[],
): AsyncIterable<ScopedSearchFile> {
  const root = await reader.resolve('.', { signal })
  const start = requested === undefined ? root : await reader.resolve(requested, { signal })
  const workspace = reader.processPath(root)
  const pathOf = (target: FsTarget): string => relative(workspace, reader.processPath(target)).replaceAll('\\', '/')
  if (pathOf(start).split('/').some(segment => excluded.includes(segment))) return
  const info = await reader.stat(start, signal)
  if (info?.type === 'file') {
    yield { target: start, path: pathOf(start) }
    return
  }
  if (info?.type !== 'directory') throw new SearchError('The Session search path is unavailable.', 'SEARCH_FAILED')
  const directories = [start]
  for (let directory = directories.pop(); directory !== undefined; directory = directories.pop()) {
    for (const entry of await reader.listDir(directory, signal)) {
      signal.throwIfAborted()
      const path = pathOf(entry.target)
      charge(Buffer.byteLength(path, 'utf8') + 1)
      if (entry.type === 'directory' && !excluded.includes(entry.name)) directories.push(entry.target)
      if (entry.type === 'file') yield { target: entry.target, path }
    }
  }
}

/**
 * Apply a positive path or basename glob to a Session-relative path.
 * @param path - forward-slash relative path.
 * @param pattern - positive glob supplied by a search tool.
 * @returns whether to include the file.
 */
export function matchesScopedGlob(path: string, pattern: string): boolean {
  return posix.matchesGlob(pattern.includes('/') ? path : posix.basename(path), pattern)
}
