/** Workspace-owned chat search contribution to the shared Web surface. */
import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionHandle } from '@alakai-harness/alakai-client-connection/client'
import type { SearchContext, SearchResultId, SearchSourceId } from '@alakai-harness/alakai-client-ui-search/client'
import { createSnapshotStore } from '@alakai-harness/alakai-client-store'
import type { HostObservable } from '@alakai-harness/alakai-client-ui-slots'
import { SessionId } from '@alakai-harness/alakai-session/types'
import type { UiWorkspace } from './navigation.ts'
import type { ArchivedFilter } from './tree.ts'

/** Register the confirmed Workspace and the authorized chat source.
 * @param ctx - Workspace plugin context with Search and Connection services.
 * @param navigation - confirmed Workspace and Session navigation.
 * @param view - current archive preference.
 * @returns a disposer for the source, scope, and their subscriptions.
 */
export function installWorkspaceSearch(ctx: Context, navigation: UiWorkspace, view: HostObservable<{ archivedFilter?: ArchivedFilter }>): () => void {
  const t = ctx.locale.bind('workspace')
  const workspaces = ctx.workspaces.list
  const sessions = ctx.sessions.list
  const connection = (ctx.get('connection') as ConnectionHandle).state
  const access = ctx.remoteAccess
  const scope = createSnapshotStore<SearchContext>({ kind: 'unselected' })
  const refresh = (): void => {
    const status = connection.getSnapshot()
    const registry = workspaces.getSnapshot()
    const selected = navigation.webStartup.getSnapshot()
    if (status === 'disconnected') scope.set({ kind: 'disconnected' })
    else if (status === 'connecting' || registry.state === 'loading' || sessions.getSnapshot().phase !== 'ready') scope.set({ kind: 'loading' })
    else if (registry.state === 'error' || selected.problem === 'workspaceUnavailable') scope.set({ kind: 'error' })
    else if (selected.workspaceId === undefined) scope.set({ kind: 'unselected' })
    else if (!access.source('workspace', selected.workspaceId, 'session/searchWorkspace').getSnapshot()) scope.set({ kind: 'denied' })
    else scope.set({ kind: 'confirmed', workspaceId: selected.workspaceId })
  }
  // Equal Workspace IDs still represent a new query when grants or membership change.
  const context: HostObservable<SearchContext> = {
    getSnapshot: scope.getSnapshot,
    subscribe: (listener) => {
      const update = (): void => { refresh(); listener() }
      const updateScope = (): void => {
        const previous = scope.getSnapshot()
        refresh()
        const next = scope.getSnapshot()
        if (previous.kind !== next.kind || (previous.kind === 'confirmed' && next.kind === 'confirmed'
          && previous.workspaceId !== next.workspaceId)) listener()
      }
      let archivedFilter = view.getSnapshot().archivedFilter
      const disposers = [connection, workspaces, access.changes]
        .map(source => source.subscribe(update))
      disposers.push(ctx.on('connection/reset', update), sessions.subscribe(updateScope),
        navigation.webStartup.subscribe(updateScope), view.subscribe(() => {
          const filter = view.getSnapshot().archivedFilter
          if (filter === archivedFilter) return
          archivedFilter = filter
          update()
        }))
      return () => { for (const dispose of disposers) dispose() }
    },
  }
  refresh()
  const detachContext = ctx.uiSearch.registerContext(context)
  const detachSource = ctx.uiSearch.registerSource({
    id: 'workspace-chats' as SearchSourceId,
    priority: 10,
    title: () => t('section.sessions'),
    async search({ workspaceId, query, limit, signal }) {
      const filter = view.getSnapshot().archivedFilter
      const hit = await ctx.remote.session.searchWorkspace({ workspaceId, query,
        limit: Math.min(limit, ctx.sessions.searchResultLimit),
        ...(filter === 'show' ? { includeArchived: true } : filter === 'only' ? { archivedOnly: true } : {}),
      }, signal)
      signal.throwIfAborted()
      if (!hit.ok) throw hit.error
      const results = hit.value.items.map(item => ({
        id: String(item.sessionId) as SearchResultId,
        title: item.title || t('session.untitled'),
        subtitle: [
          item.archived ? t('search.archivedHelp') : '',
          item.pinned ? t('row.pinned') : '',
          sessions.getSnapshot().byId[item.sessionId]?.running ? t('search.running') : '',
        ].filter(value => value !== '').join(' · '),
        ...(item.archived ? { openDisabled: true } : {}),
        ...(item.snippet === undefined ? {} : { snippet: item.snippet }),
      }))
      return hit.value.status === 'partial'
        ? { results, hasMore: undefined, partial: true }
        : { results, hasMore: hit.value.hasMore }
    },
    async open({ workspaceId, resultId, signal }) {
      signal.throwIfAborted()
      if (!await navigation.openWorkspaceMember(workspaceId, SessionId(resultId), signal)) {
        throw new Error('Chat is unavailable in the current Workspace')
      }
    },
  })
  return () => { detachSource(); detachContext() }
}
