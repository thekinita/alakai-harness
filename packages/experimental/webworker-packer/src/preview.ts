/** Node-side Session preparation for browser Preview data overlays. */

import { posix } from 'node:path'
import { isSessionFormatJsonObject, parseSessionFormatLogFilename, sessionFormatLogFilename } from '@alakai-harness/alakai-session-format'
import { createSessionFormatCatalogWithChildren, historicalSessionFormatCatalog, sessionFormatCatalog } from '@alakai-harness/alakai-session-format-catalog'
import { historicalChildCatalogSource } from '@alakai-harness/alakai-session-format-v3-to-v4'
import { encodeVfsOverlay, packVfsOverlay, type ImageTree, type PackOverlayResult } from './pack.ts'
import type { ImageFiles } from './transform-image.ts'

interface PreviewSession {
  readonly path: string
  readonly directory: string
  readonly id: string
  readonly version: number
  readonly bytes: Uint8Array
}

const OLD_SHOWCASE_ROOT = 'home/sessions/--dsh-workspace--/'
const SHOWCASE_ROOT = 'home/sessions/--alakai-workspace--/'
const SHOWCASE_CWD = '/alakai/workspace'

/**
 * Pack Preview data with strictly validated current Session successors prepared in Node.
 * The showcase's historical records keep their source files and use the current
 * directory layout in the generated archive. Future or malformed selected data refuses the pack.
 * @param trees - Ordered source trees under the Preview's home and workspace mounts.
 * @returns Deterministic overlay containing unchanged inputs and final current successors.
 */
export function packPreviewFixture(trees: readonly ImageTree[]): PackOverlayResult {
  const original = packVfsOverlay(trees)
  const files: ImageFiles = { ...original.files }
  const relocated = new Set<string>()
  const sources = selectedSessions(original.files).map((source) => {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(source.bytes)
    if (!text.endsWith('\n')) throw new Error(`preview fixture: ${source.path} has a torn physical tail`)
    const [headerLine = '', ...rows] = text.slice(0, -1).split('\n')
    const header: unknown = JSON.parse(headerLine)
    if (!isSessionFormatJsonObject(header) || header['version'] !== source.version || header['id'] !== source.id) {
      throw new Error(`preview fixture: ${source.path} disagrees with its Session header`)
    }
    const catalog = source.version <= 3 ? historicalSessionFormatCatalog : sessionFormatCatalog
    const restore = catalog.createRestore(header, { recovery: 'strict', validation: 'current' })
    const events: unknown[] = rows.map(row => JSON.parse(row) as unknown)
    for (const event of events) restore.decodeRow(event)
    return { ...source, header, events, artifact: restore.finish() }
  })
  for (const source of sources) {
    const cwd = source.artifact.header.cwd
    if (source.directory.startsWith(OLD_SHOWCASE_ROOT) && (cwd === SHOWCASE_CWD || cwd === '/dsh/workspace')) {
      relocated.add(source.directory)
    }
  }
  for (const [path, bytes] of Object.entries(original.files)) {
    if (!relocated.has(posix.dirname(path))) continue
    const destination = SHOWCASE_ROOT + path.slice(OLD_SHOWCASE_ROOT.length)
    if (files[destination] !== undefined) throw new Error(`preview fixture: duplicate Session file at ${destination}`)
    files[destination] = bytes
    delete files[path]
  }
  let changed = relocated.size > 0
  for (const source of sources) {
    const moved = relocated.has(source.directory)
    if (source.version === sessionFormatCatalog.currentVersion && (!moved || source.artifact.header.cwd === SHOWCASE_CWD)) continue
    const children = sources.filter(child => posix.dirname(child.directory) === posix.dirname(source.directory)
      && child.artifact.header.parentSession === source.id && child.artifact.header.origin === 'subagent')
      .map(child => ({ ...historicalChildCatalogSource(child.artifact), sourcePath: child.path }))
    const restore = createSessionFormatCatalogWithChildren(children).createRestore(source.header, { recovery: 'strict', validation: 'current' })
    for (const event of source.events) restore.decodeRow(event)
    const artifact = restore.finish()
    const header = moved ? { ...artifact.header, cwd: SHOWCASE_CWD } : artifact.header
    const encodedHeader = sessionFormatCatalog.encodeCurrentHeader(header, artifact.inheritedEventCount)
    const encodedEvents = artifact.events.map(event => sessionFormatCatalog.encodeCurrentEvent(event))
    const verification = sessionFormatCatalog.createRestore(encodedHeader, { recovery: 'strict', validation: 'current' })
    for (const event of encodedEvents) verification.decodeRow(event)
    verification.finish()
    const directory = moved ? SHOWCASE_ROOT + source.directory.slice(OLD_SHOWCASE_ROOT.length) : source.directory
    files[posix.join(directory, sessionFormatLogFilename(sessionFormatCatalog.currentVersion))]
      = new TextEncoder().encode([encodedHeader, ...encodedEvents].map(row => JSON.stringify(row) + '\n').join(''))
    changed = true
  }
  return changed ? encodeVfsOverlay(files) : original
}

function selectedSessions(files: ImageFiles): readonly PreviewSession[] {
  const selected = new Map<string, PreviewSession>()
  for (const [path, bytes] of Object.entries(files)) {
    const match = /^home\/sessions\/[^/]+\/([^/]+)\/(session(?:\..*)?\.jsonl(?:\.zstd)?)$/u.exec(path)
    if (match === null) continue
    const version = parseSessionFormatLogFilename(match[2] as string)
    if (version === undefined) throw new Error(`preview fixture: ${path} must name a canonical raw Session generation`)
    const directory = posix.dirname(path)
    const previous = selected.get(directory)
    if (previous === undefined || previous.version < version) {
      selected.set(directory, { path, directory, id: match[1] as string, version, bytes })
    }
  }
  return [...selected.values()]
}
