/** Responsive header search consumer. */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { IconSearchOutlineRegular, MenuSurface, useModalLayer } from '@alakai-harness/alakai-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale } from '@alakai-harness/alakai-client-ui-slots'
import type { SearchResultId, SearchSourceId } from '../types.ts'
import type { SearchSnapshot } from './registry.ts'
import { NS } from './locales.ts'
import css from './Search.module.css'

/** Registry facts and commands used by the search surface. */
export interface SearchInjected {
  hooks: { search: HostObservable<SearchSnapshot> }
  show: () => void
  close: () => void
  setQuery: (query: string, composing?: boolean) => void
  submit: () => void
  retryFailed?: (() => void) | undefined
  select: (sourceId: SearchSourceId, resultId: SearchResultId) => void
  openSelected: () => void
}
/** Header search slot props. */
export type SearchProps = PropsLocale<typeof NS> & InjectFace<SearchInjected>

const MOBILE_QUERY = '(width < 768px)'

/** Render the shared desktop popover and mobile dialog.
 * @param props - Search snapshot, commands and localized labels.
 * @returns Header trigger and search surface.
 */
export function Search({ useSearch, show, close, setQuery, submit, retryFailed = submit, select, openSelected, t }: SearchProps): ReactNode {
  const state = useSearch(value => value)
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches)
  const scopeId = useId()
  const panelId = `${scopeId}-search`
  const listId = `${scopeId}-results`
  const panel = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const previouslyOpen = useRef(false)
  const composing = useRef(false)
  const resultId = (source: SearchSourceId, result: SearchResultId): string => `${scopeId}:${encodeURIComponent(source)}:${encodeURIComponent(result)}`
  const activeId = state.selected && resultId(state.selected.sourceId, state.selected.resultId)
  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY)
    const changed = (): void => { setMobile(media.matches) }
    media.addEventListener('change', changed)
    changed()
    return () => { media.removeEventListener('change', changed) }
  }, [])
  const dismiss = (): void => { close(); trigger.current?.focus() }
  useModalLayer(panel, state.open && mobile, dismiss)
  useLayoutEffect(() => {
    if (state.open && !panel.current?.contains(document.activeElement)) input.current?.focus({ preventScroll: true })
    if (!state.open) {
      composing.current = false
      if (previouslyOpen.current && document.activeElement === document.body) trigger.current?.focus({ preventScroll: true })
    }
    previouslyOpen.current = state.open
  }, [state.open, mobile])
  useLayoutEffect(() => {
    if (activeId !== undefined) panel.current?.ownerDocument.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId, mobile])
  useEffect(() => {
    if (!state.open || mobile) return
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) close()
    }
    document.addEventListener('pointerdown', outside)
    return () => { document.removeEventListener('pointerdown', outside) }
  }, [state.open, mobile, close])
  const entries = state.groups.flatMap(group => group.results.map(result => ({ sourceId: group.id, resultId: result.id })))
  const selectedIndex = entries.findIndex(entry =>
    entry.sourceId === state.selected?.sourceId && entry.resultId === state.selected.resultId)
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || composing.current) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); return }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!entries.length) return
      event.preventDefault()
      const index = event.key === 'ArrowDown' ? (selectedIndex + 1) % entries.length : (selectedIndex < 0 ? entries.length - 1 : (selectedIndex - 1 + entries.length) % entries.length)
      const entry = entries[index]
      if (entry !== undefined) select(entry.sourceId, entry.resultId)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (state.selected === undefined) submit(); else openSelected()
    }
  }
  const unavailable = state.context.kind !== 'confirmed' ? state.context.kind : undefined
  const pending = state.groups.some(group => group.status === 'pending')
  const failed = state.groups.some(group => group.status === 'error' || group.status === 'partial')
  const queried = state.query.trim() !== '' && unavailable === undefined && !state.composing
  const empty = queried && state.groups.length > 0 && !pending && !failed && entries.length === 0
  return <div className={css.root} data-search-root="">
    <button ref={trigger} type="button" className={css.trigger} aria-label={t('search')} aria-expanded={state.open} aria-haspopup="dialog"
      aria-controls={state.open ? panelId : undefined} onClick={state.open ? dismiss : show}>
      <IconSearchOutlineRegular size={16} /><span>{t('search')}</span>
    </button>
    {state.open && <>
      {mobile && <div className={css.mask} onClick={dismiss} aria-hidden="true" />}
      <MenuSurface ref={panel} id={panelId} className={css.panel} onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && !composing.current) { event.preventDefault(); event.stopPropagation(); dismiss() }
      }} role="dialog" aria-modal={mobile || undefined} aria-label={t('search')} data-search-surface={mobile ? 'mobile' : 'desktop'}>
        <div className={css.inputRow}>
          <IconSearchOutlineRegular size={16} />
          <input ref={input} data-modal-autofocus="" aria-label={t('search')} role="combobox" aria-expanded="true" aria-controls={listId}
            aria-activedescendant={activeId} placeholder={t('placeholder')} value={state.query}
            onChange={(event) => { setQuery(event.currentTarget.value, composing.current) }}
            onCompositionStart={() => { composing.current = true; setQuery(state.query, true) }}
            onCompositionEnd={(event) => { composing.current = false; setQuery(event.currentTarget.value) }} onKeyDown={onKeyDown} />
          {state.query !== '' && <button type="button" onClick={() => { setQuery(''); input.current?.focus() }}>{t('clear')}</button>}
          <button type="button" onClick={dismiss}>{t('close')}</button>
        </div>
        <div className={css.results} id={listId} role="listbox" aria-label={t('search')} aria-busy={pending || state.opening}>
          {!state.query.trim() && <p>{t('instruction')}</p>}
          {state.query.trim() !== '' && unavailable !== undefined && <p>{t(unavailable)}</p>}
          {state.query.trim() !== '' && unavailable === undefined && state.groups.map(group => <section key={group.id} data-search-group={group.id}>
            {(group.results.length > 0 || group.status !== 'success') && <h2>{group.title}</h2>}
            {group.status === 'pending' && <p>{t('pending')}</p>}
            {group.status === 'error' && <p role="alert">{t('sourceError')}</p>}
            {group.status === 'partial' && <p role="alert">{t('partial')}</p>}
            {group.results.map(result => <div role="option" aria-selected={state.selected?.sourceId === group.id && state.selected.resultId === result.id} id={resultId(group.id, result.id)} key={result.id} className={css.result} data-search-result={result.id}
              aria-disabled={result.openDisabled || undefined}
              data-selected={state.selected?.sourceId === group.id && state.selected.resultId === result.id || undefined}
              onClick={() => { select(group.id, result.id); openSelected() }}
              onPointerMove={(event) => {
                if (event.pointerType === 'mouse' && (state.selected?.sourceId !== group.id || state.selected.resultId !== result.id)) {
                  select(group.id, result.id)
                }
              }}>
              <span>{result.title}</span><small>{result.subtitle}</small>{result.snippet && <small>{result.snippet}</small>}
            </div>)}
            {group.hasMore && <p>{t('more')}</p>}
          </section>)}
          {empty && <p>{t('empty')}</p>}
          {queried && state.groups.length === 0 && <p>{t('noSources')}</p>}
          {state.openError && <p role="alert">{t('openError')}</p>}
        </div>
        {failed && <button type="button" disabled={pending} onClick={() => { input.current?.focus(); retryFailed() }}>{t('retry')}</button>}
      </MenuSurface>
    </>}
  </div>
}
