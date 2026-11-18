/** Typed source and workspace context for human-facing search. */
import type { Branded } from '@alakai-harness/alakai-brand'
import type { WorkspaceId } from '@alakai-harness/alakai-api-workspace-controller/types'
import type { HostObservable } from '@alakai-harness/alakai-client-ui-slots'

/** Stable identity of one search source. */
export type SearchSourceId = Branded<'SearchSourceId'>
/** Stable identity within a search source. */
export type SearchResultId = Branded<'SearchResultId'>
/** Current host-confirmed search scope. Every change invalidates active work. */
export type SearchContext = { readonly kind: 'confirmed'; readonly workspaceId: WorkspaceId }
  | { readonly kind: 'unselected' | 'loading' | 'error' | 'denied' | 'disconnected' }
/** One source-owned search result. */
export interface SearchResult {
  readonly id: SearchResultId
  readonly title: string
  readonly subtitle: string
  readonly snippet?: string
}
/** Source contribution. Access must be checked by the source for search and open. */
export interface SearchSource {
  readonly id: SearchSourceId
  readonly priority: number
  readonly title: () => string
  readonly search: (request: {
    query: string
    workspaceId: WorkspaceId
    limit: number
    signal: AbortSignal
  }) => Promise<{ results: readonly SearchResult[]; hasMore: boolean }>
  readonly open: (request: { workspaceId: WorkspaceId; resultId: SearchResultId; signal: AbortSignal }) => Promise<void>
}
/** Registry provided to search sources and the owner of the confirmed context. */
export interface UISearch {
  /** Register a unique source; the disposer removes it and cancels its work.
   * @param source - Source definition.
   * @returns Registration disposer.
   */
  registerSource(source: SearchSource): () => void
  /** Register the sole scope provider.
   * @param context - Observable confirmed or unavailable scope.
   * @returns Registration disposer.
   */
  registerContext(context: HostObservable<SearchContext>): () => void
}
