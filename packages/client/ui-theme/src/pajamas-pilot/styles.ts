import type { Context } from '@deepseek-ai/cordis'
import light from './tokens.css?inline'
import dark from './tokens.dark.css?inline'

/** Install pilot-scoped tokens for this plugin lifetime.
 * @param ctx - Owning client plugin context.
 */
export function installPajamasPilotStyles(ctx: Context): void {
  ctx.effect(() => {
    const tag = document.createElement('style')
    tag.dataset.pluginCss = '@alakai-harness/alakai-client-ui-theme/pajamas-pilot'
    tag.textContent = `${light}\n${dark}`
    document.head.appendChild(tag)
    return () => { tag.remove() }
  }, 'ui-theme: Pajamas pilot styles')
}
