/**
 * Real-UI assembly closure. The whole layout tree hangs from the built-in
 * `root` slot, which is the only ctx-level slot render in the application.
 */
import type { ReactNode } from 'react'
import type { Context } from '@deepseek-ai/cordis'

/** Inputs available after the UI renderer's inject set activates. */
export interface AssemblyDeps {
  /** Client context carrying the renderer-owned Slot registry. */
  ctx: Context
}

/**
 * Build the assembled application factory.
 * @param deps - Active UI-renderer dependencies.
 * @returns Factory producing the application React tree.
 */
export function buildRenderApp(deps: AssemblyDeps): () => ReactNode {
  const { ctx } = deps
  return () => ctx.slots.renderSlot('root', {})
}

/**
 * Reject an empty or failed root Slot before the boot page is withdrawn.
 * @param surface - Element containing the committed React tree.
 */
export function assertApplicationFrame(surface: HTMLElement): void {
  const frame = surface.querySelector(':scope > [data-slot="root"]')
  if (frame === null || frame.firstElementChild === null
    || frame.querySelector(':scope > [data-slot-error="root"]') !== null) {
    throw new Error('ui-renderer: application frame did not render')
  }
}
