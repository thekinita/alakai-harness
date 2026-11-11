import type { Context } from '@deepseek-ai/cordis'
import { FONT_FACE_CSS } from '../boot-theme.ts'
import base from '../styles/base.css?inline'
import cornerShape from '../styles/corner-shape.css?inline'
import designPlatform from '../styles/design-platform.css?inline'
import focus from '../styles/focus.css?inline'
import onboarding from '../styles/onboarding.css?inline'
import scrollbar from '../styles/scrollbar.css?inline'
import gradientShadowText from '../styles/gradient-shadow-text.css?inline'
import shiki from '../styles/shiki.css?inline'
import pajamasLight from '../pajamas-pilot/tokens.css?inline'
import pajamasDark from '../pajamas-pilot/tokens.dark.css?inline'

const PLUGIN_ID = '@alakai-harness/alakai-client-ui-theme'
const HAIRLINE_WIDTH = '--alakai-hairline-width'

interface FontStyles {
  users: number
  fallback?: HTMLStyleElement
  observer: MutationObserver
}

const fontStyles = new WeakMap<Document, FontStyles>()

function hasBootFonts(doc: Document): boolean {
  return [...doc.head.querySelectorAll('style')].some((tag) => {
    const rules = tag.sheet?.cssRules
    return rules !== undefined && [...rules].some((rule) => {
      if (rule.type !== 1) return false
      const style = rule as CSSStyleRule
      return style.selectorText === ':root'
        && style.style.getPropertyValue('--alakai-boot-font-faces').trim() === '1'
    })
  })
}

function acquireFontStyles(doc: Document): () => void {
  let state = fontStyles.get(doc)
  if (state === undefined) {
    const current: FontStyles = {
      users: 0,
      observer: new MutationObserver(() => { reconcile() }),
    }
    const reconcile = (): void => {
      if (hasBootFonts(doc)) {
        current.fallback?.remove()
        delete current.fallback
      } else if (current.fallback?.isConnected !== true) {
        const tag = doc.createElement('style')
        tag.dataset.plugin = PLUGIN_ID
        tag.dataset.pluginCss = `${PLUGIN_ID}/pajamas-fonts.css`
        tag.textContent = FONT_FACE_CSS
        doc.head.appendChild(tag)
        current.fallback = tag
      }
    }
    current.observer.observe(doc.head, { childList: true, subtree: true, characterData: true })
    fontStyles.set(doc, current)
    state = current
    reconcile()
  }
  state.users++
  const acquired = state
  return () => {
    if (--acquired.users !== 0) return
    acquired.observer.disconnect()
    acquired.fallback?.remove()
    fontStyles.delete(doc)
  }
}

const STYLES = [
  ['corner-shape.css', cornerShape],
  ['design-platform.css', designPlatform],
  ['pajamas-tokens.css', pajamasLight],
  ['pajamas-tokens.dark.css', pajamasDark],
  ['base.css', base],
  ['focus.css', focus],
  ['onboarding.css', onboarding],
  ['scrollbar.css', scrollbar],
  ['gradient-shadow-text.css', gradientShadowText],
  ['shiki.css', shiki],
] as const

/**
 * Mount global theme sheets; window-backed documents also publish the DPR-aware stroke width.
 * @param ctx - Owning plugin context.
 */
export function installThemeStyles(ctx: Context): void {
  if (typeof document === 'undefined') return
  ctx.effect(() => acquireFontStyles(document), 'ui-theme: Pajamas fonts')
  const view = document.defaultView
  if (view !== null) ctx.effect(() => {
    const root = document.documentElement
    const previousWidth = root.style.getPropertyValue(HAIRLINE_WIDTH)
    const previousPriority = root.style.getPropertyPriority(HAIRLINE_WIDTH)
    const matchMedia = typeof view.matchMedia === 'function' ? view.matchMedia.bind(view) : undefined
    let resolution: MediaQueryList | undefined
    const updateStroke = (): void => {
      // Positive borders round down to whole device pixels, with a one-pixel minimum.
      const dpr = view.devicePixelRatio
      const width = Math.max(1, Math.floor(0.5 * dpr)) / dpr
      root.style.setProperty(HAIRLINE_WIDTH, `${width}px`)
      resolution?.removeEventListener('change', updateStroke)
      resolution = matchMedia?.(`(resolution: ${dpr}dppx)`)
      resolution?.addEventListener('change', updateStroke)
    }
    updateStroke()
    return () => {
      resolution?.removeEventListener('change', updateStroke)
      if (previousWidth === '') root.style.removeProperty(HAIRLINE_WIDTH)
      else root.style.setProperty(HAIRLINE_WIDTH, previousWidth, previousPriority)
    }
  }, 'ui-theme: DPR-aware hairline width')
  for (const [name, css] of STYLES) {
    ctx.effect(() => {
      const tag = document.createElement('style')
      tag.dataset.plugin = PLUGIN_ID
      tag.dataset.pluginCss = `${PLUGIN_ID}/${name}`
      tag.textContent = css
      document.head.appendChild(tag)
      return () => { tag.remove() }
    }, `ui-theme: ${name} stylesheet`)
  }
}
