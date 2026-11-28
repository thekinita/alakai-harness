/**
 * Framework-free boot page and failure report. It remains available when a
 * client plugin fails because React arrives only with the UI renderer.
 * @module @alakai-harness/alakai-client-web/src/boot-page
 */
import type { LoaderEntryState } from './loader-status.ts'
import css from './boot-page.module.css'

const en = {
  loading: 'Loading plugins…',
  failed: 'Could not start Alakaʻi Harness',
  recovery: 'Reload the page to try again.',
  details: 'Technical details',
}
const ru: typeof en = {
  loading: 'Загрузка плагинов…',
  failed: 'Не удалось запустить Alakaʻi Harness',
  recovery: 'Перезагрузите страницу, чтобы повторить попытку.',
  details: 'Технические подробности',
}

function bootLanguage(tags: readonly string[]): 'en' | 'ru' {
  for (const tag of tags) {
    const base = tag.toLowerCase().split('-')[0]
    if (base === 'en' || base === 'ru') return base
  }
  return 'en'
}

/** Create a div with one module class and optional text. */
function div(className: string | undefined, text?: string): HTMLDivElement {
  const el = document.createElement('div')
  el.className = className ?? ''
  if (text !== undefined) el.textContent = text
  return el
}

/** Kernel-owned page mounted below the application's root element. */
export class BootPage {
  private readonly root: HTMLDivElement
  private readonly card: HTMLDivElement
  private readonly wordmark: HTMLDivElement
  private readonly spinner: HTMLDivElement
  private readonly hint: HTMLDivElement
  private readonly status: HTMLDivElement
  private readonly languageObserver: MutationObserver
  private messages: typeof en
  private readonly states = new Map<string, LoaderEntryState>()
  private readonly active = new Set<string>()
  private total = 0
  private failure: string | undefined

  /**
   * Build and attach the boot page.
   * @param container - Application mount point.
   */
  constructor(container: HTMLElement) {
    this.root = div(css.boot)
    this.root.dataset.alakaiBoot = ''
    this.root.role = 'main'
    const document = container.ownerDocument
    const language = bootLanguage(document.defaultView?.navigator.languages ?? [])
    this.messages = language === 'ru' ? ru : en
    this.root.lang = language
    this.card = div(css.card)
    this.wordmark = div(css.wordmark, 'Alakaʻi Harness')
    this.status = div(css.status)
    this.status.role = 'status'
    this.spinner = div(css.spinner)
    this.spinner.dataset.alakaiBootSpinner = ''
    this.spinner.ariaHidden = 'true'
    this.hint = div(css.hint, this.messages.loading)
    this.status.append(this.spinner, this.hint)
    this.card.append(this.wordmark, this.status)
    this.root.append(this.card)
    container.append(this.root)
    this.languageObserver = new MutationObserver(() => {
      const active = bootLanguage([document.documentElement.lang])
      this.root.lang = active
      this.messages = active === 'ru' ? ru : en
      this.hint.textContent = this.messages.loading
      this.render()
    })
    this.languageObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    this.updateProgress()
  }

  /**
   * Set the number of loader entries represented by the progress arc.
   * @param total - Complete boot roster size.
   */
  setTotal(total: number): void {
    this.total = total
    this.updateProgress()
  }

  /**
   * Project one loader entry's fiber state.
   * @param id - Loader entry name.
   * @param state - Projected fiber state.
   */
  setState(id: string, state: LoaderEntryState): void {
    this.states.set(id, state)
    if (state === 'active') this.active.add(id)
    this.updateProgress()
    this.render()
  }

  /**
   * Display the boot failure report.
   * @param message - Failure report text.
   */
  fail(message: string): void {
    this.failure = message
    this.render()
  }

  /** Detach the page before or after the UI renderer takes the mount point. */
  dispose(): void {
    this.languageObserver.disconnect()
    this.root.remove()
  }

  /** Redraw the state-dependent content below the wordmark. */
  private render(): void {
    const failed = [...this.states].filter(([, state]) => state === 'failed').map(([id]) => id)
    if (this.failure === undefined && failed.length === 0) {
      if (this.status.parentElement !== this.card) {
        this.card.replaceChildren(this.wordmark, this.status)
      }
      return
    }
    const report = div(css.failed)
    const message = div(undefined)
    message.role = 'alert'
    message.append(div(css.failedTitle, this.messages.failed), div(css.hint, this.messages.recovery))
    const details = this.root.ownerDocument.createElement('details')
    const summary = this.root.ownerDocument.createElement('summary')
    summary.textContent = this.messages.details
    details.append(summary)
    for (const id of failed) details.append(div(css.failedItem, id))
    if (this.failure !== undefined) details.append(div(css.failedItem, this.failure))
    report.append(message, details)
    this.card.replaceChildren(this.wordmark, report)
  }

  /** Grow the rotating arc monotonically as loader entries activate. */
  private updateProgress(): void {
    const ratio = this.total === 0 ? 0 : Math.min(this.active.size / this.total, 1)
    this.spinner.style.setProperty('--alakai-boot-arc', `${String(Math.round(72 + ratio * 216))}deg`)
  }
}
