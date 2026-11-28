/**
 * Browser UI renderer. It installs the slot renderer after its Cordis
 * dependencies activate and exposes the mount operation used by the web boot
 * kernel after the complete client roster settles.
 */
import type { ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { Context } from '@deepseek-ai/cordis'
import { createSlotRenderer } from './scoped-slots.tsx'
import { assertApplicationFrame, buildRenderApp } from './app.tsx'
import { SlotRegistry } from './registry.ts'

export { SlotRegistry } from './registry.ts'
export type { RootOwnerProps } from './registry.ts'

export type {
  ChainRenderOpts, HostObservable, RenderOpts, SnapshotSelectorHook, SlotRenderer,
  ScopedStandardSourceBinding, SlotRendererHost, SlotScopeAdapter,
  StandardSourceBinding, StoreInstanceLike,
} from '@alakai-harness/alakai-client-ui-slots'

/** Mount operation exposed to the framework-free boot kernel. */
export interface UiRendererService {
  /**
   * Commit the assembled application before replacing any boot page.
   * @param container - Application mount point.
   * @returns Disposer that unmounts React and restores the boot page when present.
   * @throws If the initial application render fails.
   */
  mount: (container: HTMLElement) => () => void
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * The renderer committed its initial application frame.
     * @mode emit
     */
    'ui-renderer/mounted'(): void
    /**
     * An ordinary Slot declaration or entry registration set changed. Factory
     * definitions publish through `subscribeFactory()` instead.
     * @mode emit
     * @param key - mutated SlotMap key.
     */
    'slots/changed'(key: string): void
  }
  interface Context {
    /** Renderer-owned UI composition registry. */
    slots: SlotRegistry
    /** Mount face provided after the UI renderer activates. */
    uiRenderer: UiRendererService
    /** Cold launch intent provided by the served Web carrier. */
    webLaunch: {
      /** A requested Session identifier, unchecked until Client catalogs and access are ready. */
      readonly requestedSession: string | null
      /** Schedule an action after a committed scene has had a frame to paint. */
      readonly afterPaint: (callback: () => void) => () => void
    }
  }
}

/** Services required before application assembly. */
export const inject: string[] = []

/** Keep the original boot page mounted until React has committed a frame. */
function mountApp(container: HTMLElement, app: () => ReactNode): () => void {
  const boot = container.querySelector<HTMLElement>(':scope > [data-alakai-boot]')
  const surface = boot === null ? container : container.ownerDocument.createElement('div')
  if (boot !== null) {
    surface.dataset.alakaiApplication = ''
    container.append(surface)
  }
  const root = createRoot(surface)
  const unmount = (): void => {
    try {
      root.unmount()
    } finally {
      if (boot !== null) surface.remove()
    }
  }
  try {
    flushSync(() => { root.render(app()) })
    if (boot !== null) assertApplicationFrame(surface)
  } catch (error: unknown) {
    unmount()
    throw error
  }
  boot?.remove()
  return () => {
    try {
      unmount()
    } finally {
      if (boot !== null) container.append(boot)
    }
  }
}

/**
 * Install the slot renderer and provide the application mount face.
 * @param ctx - Plugin context.
 */
export function apply(ctx: Context): void {
  const slots = new SlotRegistry(ctx)
  slots.install(createSlotRenderer())
  ctx.reflect.provide('uiRenderer', {
    mount: (container: HTMLElement): (() => void) => {
      const dispose = mountApp(container, buildRenderApp({ ctx }))
      ctx.emit('ui-renderer/mounted')
      return dispose
    },
  })
}
