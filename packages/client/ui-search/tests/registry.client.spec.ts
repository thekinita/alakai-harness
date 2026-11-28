import { describe, expect, it, vi } from 'vitest'
import type { WorkspaceId } from '@alakai-harness/alakai-api-workspace-controller/types'
import type { SearchContext, SearchResultId, SearchSource, SearchSourceId } from '../src/types.ts'
import { SearchRegistry } from '../src/client/registry.ts'

const workspace = (value: string): WorkspaceId => value as WorkspaceId
const sourceId = (value: string): SearchSourceId => value as SearchSourceId
const resultId = (value: string): SearchResultId => value as SearchResultId
const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() }
function context(initial: SearchContext) {
  let value = initial
  const listeners = new Set<() => void>()
  return { getSnapshot: () => value, subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
    set(next: SearchContext) { value = next; for (const fn of listeners) fn() } }
}
function source(id: string, search: SearchSource['search'], priority = 0): SearchSource {
  return { id: sourceId(id), priority, title: () => id, search, open: vi.fn(async () => {}) }
}

describe('search registry', () => {
  it('keeps partial metadata and retries only failed sources', async () => {
    const registry = new SearchRegistry({ debounceMs: 0, limit: 20 })
    registry.registerContext(context({ kind: 'confirmed', workspaceId: workspace('a') }))
    const metadata = { id: resultId('metadata'), title: 'Metadata', subtitle: '' }
    const complete = vi.fn<SearchSource['search']>(async () => ({ results: [], hasMore: false }))
    const chat = vi.fn<SearchSource['search']>()
      .mockResolvedValueOnce({ results: [metadata], hasMore: undefined, partial: true })
      .mockResolvedValueOnce({ results: [metadata], hasMore: true })
    registry.registerSource(source('chat', chat))
    registry.registerSource(source('other', complete))
    registry.show()
    registry.setQuery('query')
    registry.submit()
    await flush()
    expect(registry.getSnapshot().groups[0]).toMatchObject({ status: 'partial', results: [metadata], hasMore: undefined })
    const settled = registry.getSnapshot().groups[1]
    registry.retryFailed()
    expect(registry.getSnapshot().groups[0]?.results).toEqual([metadata])
    expect(registry.getSnapshot().groups[1]).toBe(settled)
    await flush()
    expect(registry.getSnapshot().groups[0]).toMatchObject({ status: 'success', hasMore: true })
    expect(complete).toHaveBeenCalledOnce()
    registry.dispose()
  })

  it('requires confirmed scope, orders sources, deduplicates and isolates source failures', async () => {
    const registry = new SearchRegistry({ debounceMs: 0, limit: 2 })
    const scope = context({ kind: 'unselected' })
    registry.registerContext(scope)
    const search = vi.fn(async () => ({ results: [
      { id: resultId('1'), title: 'One', subtitle: '' }, { id: resultId('1'), title: 'Duplicate', subtitle: '' },
      { id: resultId('2'), title: 'Two', subtitle: '' }, { id: resultId('3'), title: 'Three', subtitle: '' },
    ], hasMore: true }))
    registry.registerSource(source('b', async () => { throw new Error('offline') }, 2))
    registry.registerSource(source('a', search, 1))
    expect(() => registry.registerSource(source('a', search))).toThrow()
    registry.show(); registry.setQuery(' query '); registry.submit(); await flush()
    expect(search).not.toHaveBeenCalled()
    scope.set({ kind: 'confirmed', workspaceId: workspace('a') }); registry.submit(); await flush()
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ query: 'query', workspaceId: workspace('a'), limit: 2 }))
    expect(registry.getSnapshot().groups.map(group => [group.id, group.status, group.results.length])).toEqual([['a', 'success', 2], ['b', 'error', 0]])
    registry.dispose()
  })
  it('cancels old workspace work and rejects its late result', async () => {
    const registry = new SearchRegistry({ debounceMs: 0, limit: 20 })
    const scope = context({ kind: 'confirmed', workspaceId: workspace('a') })
    registry.registerContext(scope)
    let resolve!: (value: Awaited<ReturnType<SearchSource['search']>>) => void
    const search = vi.fn(({ workspaceId: id }: Parameters<SearchSource['search']>[0]) => id === workspace('a')
      ? new Promise<Awaited<ReturnType<SearchSource['search']>>>((done) => { resolve = done })
      : Promise.resolve({ results: [{ id: resultId('b'), title: 'B', subtitle: '' }], hasMore: false }))
    registry.registerSource(source('items', search)); registry.show(); registry.setQuery('x'); registry.submit(); await flush()
    const oldSignal = search.mock.calls[0]?.[0].signal
    scope.set({ kind: 'confirmed', workspaceId: workspace('b') }); registry.submit(); await flush()
    expect(oldSignal?.aborted).toBe(true)
    resolve({ results: [{ id: resultId('a'), title: 'A', subtitle: '' }], hasMore: false }); await flush()
    expect(registry.getSnapshot().groups[0]?.results.map(item => item.title)).toEqual(['B'])
    scope.set({ kind: 'denied' }); expect(registry.getSnapshot().groups).toEqual([])
    registry.dispose()
  })
})
