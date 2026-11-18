/** Host configuration for the browser search plugin. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@alakai-harness/alakai-host-webserver'
import type { Config } from './config.ts'
export { Config } from './config.ts'

/** Publish validated search settings to the browser.
 * @param ctx - Host web server context.
 * @param config - Search settings.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.on('webserver/index-inject', (table) => {
    table.push({ kind: 'global', name: '__ALAKAI_SEARCH_CONFIG__', value: config })
  })
}
