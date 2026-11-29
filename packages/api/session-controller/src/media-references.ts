/**
 * Authenticated GET/HEAD /api/file reads bounded file responses through
 * the composed filesystem provider. The connection service admits only the
 * owner. Session-addressed media uses that Session's reader and is never cached.
 * The legacy owner route retains version redirects and caching.
 * @module @alakai-harness/alakai-api-session-controller/media-references
 */

import { isAbsolute } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@alakai-harness/alakai-client-connection'
import type {} from '@alakai-harness/alakai-attachment'
import { FsError, type SessionFileReader } from '@alakai-harness/alakai-fs'
import { SessionId } from '@alakai-harness/alakai-session/types'
import { SessionPlacementError } from '@alakai-harness/alakai-workspace'
import mime from 'mime-types'

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  // HTML and SVG files may be opened directly on the authenticated API origin.
  'Content-Security-Policy': "sandbox; default-src 'none'",
}
const NO_STORE = { ...BASE_HEADERS, 'Cache-Control': 'private, no-store' }
// A versioned URL names one file version, so its response never changes.
const VERSIONED = { ...BASE_HEADERS, 'Cache-Control': 'private, max-age=31536000, immutable' }

type MediaReader = (sessionId: SessionId, signal: AbortSignal) => Promise<SessionFileReader | undefined>

async function serveFile(request: Request, ctx: Context, maxBytes: number, sessionReader?: MediaReader): Promise<Response> {
  const fail = (status: number, text: string): Response =>
    new Response(request.method === 'HEAD' ? null : text, { status, headers: NO_STORE })
  const params = new URL(request.url).searchParams
  const path = params.get('path')
  const sessionId = params.get('session')
  if (path === null || path.length === 0) return fail(400, 'missing path')
  if (path.includes('\0') || !isAbsolute(path)) return fail(400, 'absolute path required')
  if (sessionId === '') return fail(400, 'missing Session identity')
  if (sessionId === null && ctx.get('agents')?.requiresStrictExecution() === true) return fail(403, 'Session identity required')
  try {
    const fs = sessionId === null ? ctx.fs : await sessionReader?.(SessionId(sessionId), request.signal)
    if (fs === undefined) return fail(404, 'Session filesystem unavailable')
    const target = await fs.resolve(path, { signal: request.signal })
    const info = await fs.stat(target, request.signal)
    if (info === undefined) return fail(404, 'not found')
    if (info.type !== 'file') return fail(403, 'not a regular file')
    if (info.size !== undefined && info.size > maxBytes) return fail(413, 'file exceeds byte limit')
    if (params.get('v') !== info.version) {
      // Relative to the request URL, so deployment prefixes and the Desktop scheme are kept.
      const versioned = new URLSearchParams({ path, v: info.version })
      if (sessionId !== null) versioned.set('session', sessionId)
      return new Response(null, { status: 302, headers: { ...NO_STORE, Location: `?${versioned}` } })
    }
    const headers: Record<string, string> = {
      ...(sessionId === null ? VERSIONED : NO_STORE),
      'Content-Type': mime.lookup(target.displayPath) || 'application/octet-stream',
    }
    if (request.method === 'HEAD') {
      if (info.size !== undefined) headers['Content-Length'] = String(info.size)
      return new Response(null, { headers })
    }
    const bytes = await fs.readBytes(target, request.signal, maxBytes)
    headers['Content-Length'] = String(bytes.byteLength)
    return new Response(bytes.slice(), { headers })
  } catch (error: unknown) {
    if (request.signal.aborted) return fail(499, 'FS_ABORTED')
    if (sessionId !== null && error instanceof SessionPlacementError) return fail(403, 'FS_SANDBOX_DENIED')
    if (!(error instanceof FsError)) throw error
    const statuses: Partial<Record<FsError['code'], number>> = {
      FS_NOT_FOUND: 404,
      FS_NOT_REGULAR_FILE: 403,
      FS_PERMISSION_DENIED: 403,
      FS_SANDBOX_DENIED: 403,
      FS_TOO_LARGE: 413,
      FS_ABORTED: 499,
    }
    return fail(statuses[error.code] ?? 500, error.code)
  }
}

/**
 * File-display contribution. The connection service supplies authentication;
 * The Session controller supplies the reader for addressed Sessions.
 */
export const SessionMediaReferences = {
  inject: ['connection', 'fs', 'attachments'],
  apply(ctx: Context, sessionReader?: MediaReader): void {
    const maxBytes = ctx.attachments.imageLimits.maxImageBytes
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/file',
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      fetch: request => serveFile(request, ctx, maxBytes, sessionReader),
    }), 'session-controller: /api/file')
  },
}
