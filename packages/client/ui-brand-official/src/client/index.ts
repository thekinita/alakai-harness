/** Alakaʻi Harness marks and the home whale frame layer. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@alakai-harness/alakai-client-ui-renderer/client'
import type {} from '@alakai-harness/alakai-client-ui-sidebar/client'
import type {} from '@alakai-harness/alakai-client-ui-conversation/client'
import { PixelWhale } from './home-whale/PixelWhale.tsx'
import { HeroBrandMark, OfficialBrandMark } from './Brand.tsx'

/** Required service: the UI slot registry. */
export const inject = ['slots']

/**
 * Supply the sidebar and Hero marks and the independent whale decoration.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
    name: 'conversation.hero.frame',
    id: 'pixel-whale',
  }, PixelWhale))
  ctx.slots.inject('conversation.hero.brand.mark', () =>
    ctx.slots.register({ name: 'conversation.hero.brand.mark' }, HeroBrandMark))
  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.register({ name: 'sidebar.brand.mark' }, OfficialBrandMark))
}
