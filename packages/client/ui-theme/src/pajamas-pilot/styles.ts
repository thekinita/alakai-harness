import type { Context } from '@deepseek-ai/cordis'
import light from './tokens.css?inline'
import dark from './tokens.dark.css?inline'

/** Install pilot-scoped tokens and local font faces for this plugin lifetime.
 * @param ctx - Owning client plugin context.
 */
export function installPajamasPilotStyles(ctx: Context): void {
  const asset = (name: string): string => JSON.stringify(new URL(`pajamas-pilot/${name}`, document.baseURI).href)
  const fonts = `@font-face{font-family:'GitLab Sans';src:url(${asset('GitLabSans.woff2')}) format('woff2');font-weight:100 900;font-style:normal;font-display:swap}`
    + `@font-face{font-family:'GitLab Mono';src:url(${asset('GitLabMono.woff2')}) format('woff2');font-weight:100 800;font-style:normal;font-display:swap}`
  ctx.effect(() => {
    const tag = document.createElement('style')
    tag.dataset.pluginCss = '@alakai-harness/alakai-client-ui-theme/pajamas-pilot'
    tag.textContent = `${fonts}\n${light}\n${dark}`
    document.head.appendChild(tag)
    return () => { tag.remove() }
  }, 'ui-theme: Pajamas pilot styles')
}
