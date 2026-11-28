/** Search registry and request lifetime, independent of presentation. */
import type { HostObservable } from '@alakai-harness/alakai-client-ui-slots'
import type { Config } from '../config.ts'
import type { SearchContext, SearchResult, SearchResultId, SearchSource, SearchSourceId, UISearch } from '../types.ts'

/** Result group from one source. */
export interface SearchGroup {
  readonly id: SearchSourceId
  readonly title: string
  readonly status: 'pending' | 'success' | 'partial' | 'error'
  readonly results: readonly SearchResult[]
  readonly hasMore: boolean | undefined
}
/** Observable view of current search work. */
export interface SearchSnapshot {
  readonly open: boolean
  readonly query: string
  readonly context: SearchContext
  readonly groups: readonly SearchGroup[]
  readonly selected: { sourceId: SearchSourceId; resultId: SearchResultId } | undefined
  readonly openError: boolean
  readonly opening: boolean
  readonly composing: boolean
}

/** Registry owns cancellation across source, scope, query and navigation changes. */
export class SearchRegistry implements UISearch, HostObservable<SearchSnapshot> {
  private sources = new Map<SearchSourceId, SearchSource>()
  private context: HostObservable<SearchContext> | undefined
  private offContext: (() => void) | undefined
  private listeners = new Set<() => void>()
  private snapshot: SearchSnapshot = { open: false, query: '', context: { kind: 'unselected' }, groups: [], selected: undefined, openError: false, opening: false, composing: false }
  private generation = 0
  private abort = new AbortController()
  private timer: ReturnType<typeof setTimeout> | undefined

  /** @param config - Validated search limits and debounce. */
  constructor(private readonly config: Config) {}
  /** @returns The stable current view. */
  getSnapshot = (): SearchSnapshot => this.snapshot
  /** @param listener - Called after the view changes.
   * @returns Subscription disposer.
   */
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private publish(patch: Partial<SearchSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch }
    for (const listener of this.listeners) listener()
  }
  private invalidate(): number {
    this.generation += 1
    this.abort.abort()
    this.abort = new AbortController()
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    return this.generation
  }
  registerSource(source: SearchSource): () => void {
    if (this.sources.has(source.id)) throw new Error(`Duplicate search source: ${source.id}`)
    this.sources.set(source.id, source)
    this.restart()
    return () => { if (this.sources.get(source.id) === source) { this.sources.delete(source.id); this.restart() } }
  }
  registerContext(context: HostObservable<SearchContext>): () => void {
    if (this.context !== undefined) throw new Error('Search context already registered')
    this.context = context
    const changed = (): void => { this.restart(false, { context: context.getSnapshot() }) }
    this.offContext = context.subscribe(changed)
    changed()
    return () => {
      if (this.context !== context) return
      this.offContext?.(); this.offContext = undefined; this.context = undefined
      this.restart(false, { context: { kind: 'unselected' } })
    }
  }
  /** Open the surface. */
  show = (): void => { if (!this.snapshot.open) this.restart(false, { open: true }) }
  /** Close the surface and cancel all work. */
  close = (): void => {
    this.restart(false, { open: false, composing: false })
  }
  /** Update input; composition suppresses dispatch until committed.
   * @param query - Input value.
   * @param composing - Whether the IME composition is in progress.
   */
  setQuery = (query: string, composing = false): void => {
    this.restart(false, { query, composing })
  }
  /** Dispatch the current query immediately. */
  submit = (): void => { if (!this.snapshot.composing) this.restart(true) }
  /** Retry partial or failed sources while leaving successful groups visible. */
  retryFailed = (): void => {
    if (this.snapshot.composing || this.snapshot.groups.some(group => group.status === 'pending')) return
    const failed = new Set(this.snapshot.groups.filter(group => group.status === 'partial' || group.status === 'error').map(group => group.id))
    if (failed.size > 0) this.restart(true, {}, failed)
  }

  private restart(immediate = false, patch: Partial<SearchSnapshot> = {}, retry?: ReadonlySet<SearchSourceId>): void {
    const generation = this.invalidate()
    const { open, query, context, composing } = { ...this.snapshot, ...patch }
    const runnable = open && query.trim() !== '' && context.kind === 'confirmed' && !composing
    const sources = runnable
      ? [...this.sources.values()].filter(source => retry === undefined || retry.has(source.id))
        .sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : Number(a.id > b.id)))
      : []
    const groups: SearchGroup[] = retry === undefined
      ? sources.map(source => ({ id: source.id, title: source.title(), status: 'pending', results: [], hasMore: false }))
      : this.snapshot.groups.map(group => retry.has(group.id) ? { ...group, status: 'pending' } : group)
    const signal = this.abort.signal
    this.publish({ ...patch, groups, selected: undefined, openError: false, opening: false })
    if (!runnable || sources.length === 0 || signal.aborted) return
    const run = (): void => {
      this.timer = undefined
      for (const source of sources) {
        Promise.resolve().then(() => {
          if (signal.aborted) return undefined
          return source.search({ query: query.trim(), workspaceId: context.workspaceId, limit: this.config.limit, signal })
        })
          .then((page) => {
            if (generation !== this.generation || signal.aborted || page === undefined) return
            const ids = new Set<SearchResultId>()
            const results: SearchResult[] = []
            for (const result of page.results) {
              if (ids.has(result.id)) continue
              ids.add(result.id)
              results.push(result)
              if (results.length === this.config.limit) break
            }
            this.updateGroup(source.id, { status: page.hasMore === undefined ? 'partial' : 'success', results, hasMore: page.hasMore })
          }, () => {
            if (generation === this.generation && !signal.aborted) this.updateGroup(source.id, { status: 'error' })
          })
      }
    }
    if (immediate) run(); else this.timer = setTimeout(run, this.config.debounceMs)
  }
  private updateGroup(id: SearchSourceId, patch: Partial<SearchGroup>): void {
    this.publish({ groups: this.snapshot.groups.map(group => group.id === id ? { ...group, ...patch } : group) })
  }
  /** Select a result by its source-local identity.
   * @param sourceId - Registered source.
   * @param resultId - Result within that source.
   */
  select = (sourceId: SearchSourceId, resultId: SearchResultId): void => {
    this.publish({ selected: { sourceId, resultId }, openError: false })
  }
  /** Invoke the selected result through its owning source. */
  openSelected = (): void => {
    const { selected, context, groups, opening } = this.snapshot
    if (opening || selected === undefined || context.kind !== 'confirmed') return
    const source = this.sources.get(selected.sourceId)
    if (source === undefined || !groups.some(g => g.id === selected.sourceId
      && g.results.some(r => r.id === selected.resultId && !r.openDisabled))) return
    const generation = this.generation
    const signal = this.abort.signal
    this.publish({ opening: true, openError: false })
    Promise.resolve().then(() => {
      if (signal.aborted) return
      return source.open({ workspaceId: context.workspaceId, resultId: selected.resultId, signal })
    })
      .then(() => { if (generation === this.generation && !signal.aborted) this.close() }, () => {
        if (generation === this.generation && !signal.aborted) this.publish({ opening: false, openError: true })
      })
  }
  /** Refresh translated source labels without issuing searches. */
  refreshTitles = (): void => {
    this.publish({ groups: this.snapshot.groups.map(group => ({ ...group, title: this.sources.get(group.id)?.title() ?? group.title })) })
  }
  /** Cancel all work and release subscriptions. */
  dispose(): void { this.invalidate(); this.offContext?.(); this.offContext = undefined; this.context = undefined; this.listeners.clear() }
}
