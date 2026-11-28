/** Browser search registry and header contribution. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@alakai-harness/alakai-client-locale/client'
import type {} from '@alakai-harness/alakai-client-ui-layout/client'
import type {} from '@alakai-harness/alakai-client-ui-renderer/client'
import { Config } from '../config.ts'
import type { UISearch } from '../types.ts'
import { SearchRegistry } from './registry.ts'
import { Search } from './Search.tsx'
import { en, ru, NS } from './locales.ts'

export type { SearchContext, SearchResult, SearchResultId, SearchSource, SearchSourceId, UISearch } from '../types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context { /** Window-local human search source registry. */ uiSearch: UISearch }
}
/** Services required by the search surface. */
export const inject = ['slots', 'locale']
/** Register the search service and its header surface.
 * @param ctx - Browser plugin context.
 */
export function apply(ctx: Context): void {
  const config = Config((globalThis as { __ALAKAI_SEARCH_CONFIG__?: unknown }).__ALAKAI_SEARCH_CONFIG__ ?? {})
  const registry = new SearchRegistry(config)
  ctx.provide('uiSearch', registry)
  ctx.effect(() => () => { registry.dispose() }, 'search: dispose')
  ctx.effect(() => ctx.locale.register(NS, { en, ru }), 'search: locale')
  ctx.effect(() => ctx.locale.subscribe(registry.refreshTitles), 'search: source labels')
  ctx.slots.inject('shell.header.search', () => ctx.slots.register({
    name: 'shell.header.search', locale: NS,
    inject: () => ({ hooks: { search: registry }, show: registry.show, close: registry.close,
      setQuery: registry.setQuery, submit: registry.submit, retryFailed: registry.retryFailed,
      select: registry.select, openSelected: registry.openSelected }),
  }, Search))
}
