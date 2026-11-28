/**
 * The page's own statement of why it is not showing the shared Session, and what the reader can do.
 *
 * The viewer renders the normal client UI, so a page that cannot read the share would otherwise leave
 * an empty shell with no way forward. Every state below therefore carries a plain statement, most of
 * them a hint, and the ones with something to do offer the action itself: re-read, sign in again, ask
 * the owner, or go back to the share directory. No state ends at an error code the reader cannot use.
 *
 * @module @alakai-harness/alakai-experimental-liveshare/src/client/viewer-status-banner
 */

import { type LiveshareKey, type ViewerTranslate } from './locales.ts'
import type { ViewerStatus } from './viewer-status.ts'
import css from './viewer-status-banner.module.css'

/** Element id the page's statement owns; one page keeps one. */
const STATUS_ID = 'liveshare-viewer-status'

/** One thing the reader can do about the state the page is in. */
export type ViewerStatusAction = 'reload' | 'sign-in' | 'directory' | 'retry'

/** What one state states, and the ways out it offers. */
interface StatusStep {
  /** Plain statement of what happened, without a single internal code. */
  readonly message: LiveshareKey
  /** What the reader can do about it, when the action alone does not say it. */
  readonly hint?: LiveshareKey
  /** Actions this state offers, in the order the page shows them. */
  readonly actions: readonly { readonly kind: ViewerStatusAction; readonly label: LiveshareKey }[]
}

/** Every state but `ready` states itself; `ready` shows nothing because the Session speaks for itself. */
const STATUS_STEPS: Readonly<Record<Exclude<ViewerStatus, 'ready'>, StatusStep>> = {
  invalid: {
    message: 'viewer.status.invalid',
    hint: 'viewer.status.invalidHint',
    actions: [{ kind: 'directory', label: 'viewer.action.directory' }],
  },
  offline: {
    message: 'viewer.status.offline',
    hint: 'viewer.status.offlineHint',
    actions: [{ kind: 'retry', label: 'viewer.action.retry' }],
  },
  stopped: {
    message: 'viewer.status.stopped',
    hint: 'viewer.status.stoppedHint',
    actions: [{ kind: 'directory', label: 'viewer.action.directory' }],
  },
  expired: {
    message: 'viewer.status.expired',
    hint: 'viewer.status.expiredHint',
    actions: [{ kind: 'directory', label: 'viewer.action.directory' }],
  },
  reauthenticate: {
    message: 'viewer.status.reauthenticate',
    actions: [{ kind: 'sign-in', label: 'viewer.action.signIn' }],
  },
  unavailable: {
    message: 'viewer.status.unavailable',
    hint: 'viewer.status.unavailableHint',
    actions: [{ kind: 'reload', label: 'viewer.action.reload' }],
  },
  connecting: {
    message: 'viewer.status.connecting',
    actions: [],
  },
}

/** One page's statement, rebuilt in place so it never stacks duplicates. */
export interface ViewerStatusBanner {
  /**
   * State the one state the page is in, with the ways out that state offers.
   * @param status - State the page holds.
   */
  update(status: ViewerStatus): void
  /** Remove the element and its listeners. */
  dispose(): void
}

/**
 * Mount the page's statement of its own state.
 * @param doc - Document the page renders in.
 * @param onAction - Performs one action the reader asked for.
 * @param t - Translate seat bound to this package's namespace.
 * @returns The banner, which updates one element in place.
 */
export function mountViewerStatusBanner(
  doc: Document,
  onAction: (action: ViewerStatusAction) => void,
  t: ViewerTranslate,
): ViewerStatusBanner {
  const element = doc.createElement('div')
  element.id = STATUS_ID
  element.className = css.banner ?? ''
  element.setAttribute('role', 'status')
  element.setAttribute('aria-live', 'polite')
  // Placement survives a missing module stylesheet during viewer boot.
  Object.assign(element.style, {
    position: 'fixed',
    left: '50%',
    top: '12px',
    transform: 'translateX(-50%)',
    zIndex: '2147483000',
    maxWidth: 'min(640px, calc(100vw - 32px))',
    display: 'none',
  } satisfies Partial<CSSStyleDeclaration>)
  const listeners: (() => void)[] = []
  doc.body.append(element)
  const clear = (): void => {
    for (const remove of listeners.splice(0)) remove()
    element.replaceChildren()
  }
  return {
    update(status) {
      clear()
      element.dataset.liveshareStatus = status
      if (status === 'ready') {
        element.style.display = 'none'
        return
      }
      const step = STATUS_STEPS[status]
      const message = doc.createElement('div')
      message.id = 'liveshare-viewer-status-message'
      message.className = css.message ?? ''
      message.textContent = t(step.message)
      element.append(message)
      if (step.hint !== undefined) {
        const hint = doc.createElement('div')
        hint.id = 'liveshare-viewer-status-hint'
        hint.className = css.hint ?? ''
        hint.textContent = t(step.hint)
        element.append(hint)
      }
      const actions = doc.createElement('div')
      actions.className = css.actions ?? ''
      for (const action of step.actions) {
        const button = doc.createElement('button')
        button.type = 'button'
        button.dataset.liveshareAction = action.kind
        button.textContent = t(action.label)
        button.className = css.action ?? ''
        const click = (): void => { onAction(action.kind) }
        button.addEventListener('click', click)
        listeners.push(() => { button.removeEventListener('click', click) })
        actions.append(button)
      }
      if (step.actions.length > 0) element.append(actions)
      element.style.display = 'block'
    },
    dispose() {
      clear()
      element.remove()
    },
  }
}
