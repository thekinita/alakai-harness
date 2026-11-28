/** Browser download operations and FIFO modal state shared by menu actions and `/export`. */

import { createSnapshotStore, type SnapshotStore } from '@alakai-harness/alakai-client-store'
import type { SessionId } from '@alakai-harness/alakai-session/types'
import { SESSION_LOG_EXPORT_ROUTE } from '../routes.ts'

/** Download phases presented by the shared modal. */
export type SessionLogDownloadStatus = 'downloading' | 'success' | 'error'

/** One Session's current download-dialog state. */
export interface SessionLogDownloadEntry {
  /** Initiation order of this operation; repeated in-flight requests keep it. */
  readonly order: number
  readonly open: boolean
  readonly status: SessionLogDownloadStatus
  readonly error: string | null
}

/** Authoritative download states; open entries display in initiation order across Sessions. */
export interface SessionLogDownloadState {
  bySession: Record<string, SessionLogDownloadEntry | undefined>
}

/** HTTP carrier for the export route. */
type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>
type Save = (url: string, filename: string) => void

const INITIAL: SessionLogDownloadState = { bySession: {} }

/**
 * Collapse an untrusted Session id into the filename convention owned by the host endpoint.
 * @param sessionId - Session whose archive is downloaded.
 * @returns one safe browser download filename.
 */
export function sessionLogZipFilename(sessionId: SessionId): string {
  return `alakai-session-${String(sessionId).replace(/[^A-Za-z0-9_-]/g, '_')}.zip`
}

/**
 * Hand a Host download route to the browser download manager, which resolves it
 * against the document's own base.
 * @param url - document-relative Host download route.
 * @param filename - browser download filename.
 */
export function downloadUrl(url: string, filename: string): void {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
}

/** Owns one in-flight browser download per Session and publishes modal state. */
export class SessionLogDownloadController {
  /** Stable snapshot source for the root modal and menu availability. */
  readonly store: SnapshotStore<SessionLogDownloadState> = createSnapshotStore(INITIAL)

  private readonly active = new Map<SessionId, { readonly abort: AbortController; readonly done: Promise<void> }>()
  private readonly settling = new Set<Promise<void>>()
  private disposed = false
  private nextOrder = 0

  /**
   * @param fetcher - HTTP carrier used to read the host-streamed ZIP.
   * @param save - browser save operation.
   */
  constructor(
    private readonly fetcher: Fetch = (input, init) => fetch(input, init),
    private readonly save: Save = downloadUrl,
  ) {}

  /**
   * Download one Session tree; concurrent gestures for the same Session share one operation.
   * Different Sessions run concurrently; each new operation joins the modal FIFO.
   * @param sessionId - root Session whose ZIP includes descendants and attachments.
   * @returns after the browser save starts, an error state is published, or a late post-disposal request is ignored.
   */
  download(sessionId: SessionId): Promise<void> {
    const existing = this.active.get(sessionId)
    if (existing !== undefined) return existing.done
    if (this.disposed) return Promise.resolve()
    const abort = new AbortController()
    const done = this.run(sessionId, abort.signal, this.nextOrder++).finally(() => {
      if (this.active.get(sessionId)?.abort === abort) this.active.delete(sessionId)
      this.settling.delete(done)
    })
    this.active.set(sessionId, { abort, done })
    this.settling.add(done)
    return done
  }

  /**
   * Cancel preparation before the browser download starts and close its dialog.
   * A later request may start immediately; cancelled work cannot save or replace its state.
   * Browser downloads that already started remain owned by the browser.
   * @param sessionId - Session whose pending preparation is cancelled.
   */
  cancel(sessionId: SessionId): void {
    const operation = this.active.get(sessionId)
    if (operation === undefined || this.store.getSnapshot().bySession[sessionId]?.status !== 'downloading') return
    operation.abort.abort()
    this.active.delete(sessionId)
    this.store.update((state) => {
      const bySession = { ...state.bySession }
      delete bySession[sessionId]
      state.bySession = bySession
    })
  }

  /**
   * Close one Session's dialog without cancelling an in-flight browser download.
   * @param sessionId - Session whose modal closes.
   */
  dismiss(sessionId: SessionId): void {
    const current = this.store.getSnapshot().bySession[String(sessionId)]
    if (current === undefined || !current.open) return
    this.publish(sessionId, { ...current, open: false })
  }

  /**
   * Abort active fetches and reach quiescence.
   * @returns after every active operation settles.
   */
  async dispose(): Promise<void> {
    this.disposed = true
    const active = [...this.active.values()]
    for (const operation of active) operation.abort.abort()
    await Promise.allSettled(this.settling)
  }

  private async run(sessionId: SessionId, signal: AbortSignal, order: number): Promise<void> {
    this.publish(sessionId, { order, open: true, status: 'downloading', error: null })
    try {
      const query = new URLSearchParams({ sessionId, includeDescendants: 'true' })
      const route = `${SESSION_LOG_EXPORT_ROUTE}?${query.toString()}`
      const response = await this.fetcher(route, { method: 'HEAD', signal })
      if (!response.ok) {
        throw new Error('Session ZIP preparation failed')
      }
      if (signal.aborted) return
      this.save(route, sessionLogZipFilename(sessionId))
      const open = this.store.getSnapshot().bySession[String(sessionId)]?.open ?? true
      this.publish(sessionId, { order, open, status: 'success', error: null })
    } catch {
      // Transport and browser details are not user-facing; the dialog owns localized recovery copy.
      if (signal.aborted) return
      const open = this.store.getSnapshot().bySession[String(sessionId)]?.open ?? true
      this.publish(sessionId, { order, open, status: 'error', error: null })
    }
  }

  private publish(sessionId: SessionId, entry: SessionLogDownloadEntry): void {
    this.store.update((state) => {
      state.bySession = { ...state.bySession, [String(sessionId)]: entry }
    })
  }
}
