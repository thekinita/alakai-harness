/** Searchable editable shortcut reference and its General Settings row. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Button, IconCloseOutlineRegular, IconEditOutlineRegular, IconRefreshOutlineRegular, IconSearchOutlineRegular, Input, Modal, ShortcutKeys, Tooltip, Toast, focusWithoutRing, isBehindModal, rankByName } from '@alakai-harness/alakai-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import type { ObservableSnapshot, PropsStore } from '@alakai-harness/alakai-client-store'
import type { ShortcutCatalogEntry, ShortcutPlatform, Shortcuts } from '@alakai-harness/alakai-client-shortcuts/client'
import { ShortcutEditor } from './Editor.tsx'
import { ShortcutIcon } from './Icons.tsx'
import { shortcutFailure, shortcutReadFailure } from './feedback.ts'
import type { createShortcutsStore } from './store.ts'
import css from './Reference.module.css'

/** Catalog and device labels delivered through renderer-bound hooks. */
export interface ReferenceInjected {
  platform: ShortcutPlatform
  runtime: Shortcuts['runtime']
  edit: Shortcuts['edit']
  recording: Shortcuts['recording']
  describeBinding: Shortcuts['describeBinding']
  hooks: { catalog: ObservableSnapshot<readonly ShortcutCatalogEntry[]>; config: Shortcuts['config']; fixedCatalog: Shortcuts['fixedCatalog'] }
}
type Store = PropsStore<ReturnType<typeof createShortcutsStore>>
type Locale = PropsLocale<'shortcuts'>

/** Core reference positions are independent of labels and plugin registration order. */
const coreActionOrder = new Map<string, number>([
  'shortcuts.open',
  'session.new',
  'sidebar.left.toggle',
  'session.search',
  'workspace.add',
  'session.rename',
  'session.fork',
  'session.archive',
  'settings.open',
  'fontSize.increase',
  'fontSize.decrease',
  'workspace.openLocal',
  'sidebar.right.toggle',
  'workspace.files',
  'browser.new',
  'terminal.new',
  'pane.split',
  'pane.fullscreen.toggle',
  'page.refresh',
  'page.close',
].map((id, index) => [id, index]))

/**
 * Render the General Settings action that opens the shortcut reference.
 * @param props - shared dialog action and localized labels.
 * @returns the settings row.
 */
export function ShortcutsRow({ actions, t, useCatalog }: PropsRuntime<'settings.general.item'> & Store & Locale & InjectFace<ReferenceInjected>) {
  const shortcut = useCatalog(rows => rows.find(row => row.id === 'shortcuts.open'))
  return <div className={css.setting}>
    <div className={css.settingText}>
      <div className={css.settingTitle}>{t('settings')}</div>
      <p className={css.settingDescription}>{t('description')}</p>
    </div>
    <Tooltip disabled={!shortcut?.keys.length} label={t('global-hint')} shortcutKeys={shortcut?.keys}>
      <Button variant="outline" className={css.settingsAction} aria-keyshortcuts={shortcut?.aria}
        onClick={() => { actions.open() }}>{t('view')}</Button>
    </Tooltip>
  </div>
}

/**
 * Render core actions in product order, then other commands by ID within each group. Search relevance takes precedence.
 * @param props - root store, effective catalog, and localized copy.
 * @returns the single reference dialog when open.
 */
export function ShortcutReference({
  useStore, actions, useCatalog, useConfig, useFixedCatalog, platform, runtime, edit, recording, describeBinding, t,
}:
  PropsRuntime<'shell.overlay'> & Store & Locale & InjectFace<ReferenceInjected>) {
  const { open, query, focusRequest } = useStore(state => state)
  const catalog = useCatalog(value => value)
  const config = useConfig(value => value)
  const fixedCatalog = useFixedCatalog(value => value)
  const [target, setTarget] = useState<ShortcutCatalogEntry | null>(null)
  const [resetRevision, setResetRevision] = useState<typeof config.revision | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<{ text: string; error: boolean; seq: number } | null>(null)
  const mounted = useRef(true)
  const search = useRef<HTMLInputElement>(null)
  const readError = config.status === 'unreadable' ? shortcutReadFailure(config, runtime, t) : null
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const dismissToast = useCallback(() => { setToast(null) }, [])
  const notify = useCallback((text: string, error = false): void => {
    setToast((previous) => {
      if (error && previous?.error && previous.text === text) return previous
      return { text, error, seq: (previous?.seq ?? 0) + 1 }
    })
  }, [])
  useEffect(() => {
    if (open && readError !== null) notify(readError, true)
  }, [open, readError, notify])
  const closeEditor = (): void => {
    setTarget(null)
    const dialog = search.current?.closest<HTMLElement>('[role="dialog"]')
    /* v8 ignore next -- Editor callbacks run while its reference dialog and search input are mounted. */
    if (dialog != null) focusWithoutRing(dialog, { preventScroll: true })
  }
  const closeReference = (): void => {
    if (busy) return
    /* v8 ignore next -- The confirmation modal blocks the reference's close control. */
    if (resetRevision !== null) setResetRevision(null)
    else if (target !== null) closeEditor()
    else actions.close()
  }
  useEffect(() => { if (!open) setResetRevision(null) }, [open])
  const persist: typeof edit = async (...args) => {
    setBusy(true)
    const result = await edit(...args)
    if (mounted.current) setBusy(false)
    return result
  }
  const resetAll = async (): Promise<void> => {
    /* v8 ignore next -- The reset control is accessible only while its confirmation is open. */
    if (resetRevision === null) return
    const result = await persist({ type: 'reset-all' }, resetRevision)
    if (!mounted.current) return
    if (result.status === 'saved' || result.status === 'stale') setResetRevision(null)
    notify(result.status === 'saved' ? t('reset-saved')
      : result.status === 'write-failed' ? t('reset-failed') : shortcutFailure(result, catalog, t, runtime), result.status !== 'saved')
  }
  const editorProps = { useCatalog, useConfig, useFixedCatalog, platform, runtime, edit: persist, recording, describeBinding, t,
    onClose: closeEditor,
    onSaved: () => { notify(t('saved')); closeEditor() },
    onError: (message: string) => { notify(message, true) } }
  useLayoutEffect(() => {
    const input = search.current
    if (open && input !== null && !isBehindModal(input)) focusWithoutRing(input)
  }, [open, focusRequest])
  // Stop stays after the other fixed input actions.
  const entries = [
    ...catalog.map(row => ({
      ...row,
      names: [...row.aliases, row.keys.filter(key => key !== '+').join('+'), row.keys.filter(key => key !== '+').join(''), row.aria ?? '', row.aria?.replace('Meta', 'Cmd') ?? ''],
      group: 'application' as const,
    })),
    ...fixedCatalog.map(row => ({ ...row, names: [row.id, row.keys.join(' ')] })),
  ].sort((left, right) => Number(left.id === 'response.stop') - Number(right.id === 'response.stop')
    || (coreActionOrder.get(left.id) ?? coreActionOrder.size) - (coreActionOrder.get(right.id) ?? coreActionOrder.size)
    || Number(left.id > right.id) - Number(left.id < right.id))
  const ranked = rankByName(entries.flatMap(row => row.names.map(name => ({ name, label: row.label, row }))), query.trim())
  const matches = [...new Set(ranked.map(match => match.row))]
  const modifiedCount = Object.keys(config.document.profiles[`${runtime}:${platform}`] ?? {}).length
  useLayoutEffect(() => {
    const input = search.current
    if (open && resetRevision === null && modifiedCount === 0 && document.activeElement === document.body && input !== null) {
      focusWithoutRing(input)
    }
  }, [open, resetRevision, modifiedCount])
  return <><Modal open={open} onClose={closeReference} title={t('title')} headless
    shortcutModal="shortcuts" className={css.dialog as string}>
    <div className={css.contents} onPointerDownCapture={(event) => {
      if (target === null || busy || !(event.target instanceof Element) || event.target.closest('button, input, a, [contenteditable="true"], [role="group"]') !== null) return
      event.preventDefault()
      closeEditor()
    }}>
      <header className={css.header}>
        <h2 className={css.title}>{t('title')}</h2>
        <Button size="sm" className={css.close} aria-label={t('close')} disabled={busy} onClick={closeReference}>
          <IconCloseOutlineRegular size={14} />
        </Button>
      </header>
      <div className={css.searchRow}>
        <div className={css.searchField} role="search" aria-label={t('search')}>
          <Input ref={search} data-modal-autofocus className={clsx(css.searchInput, query !== '' && css.searchWithClear)}
            icon={<IconSearchOutlineRegular size={16} />} type="search" aria-label={t('search')}
            placeholder={t('search')} value={query} onChange={(event) => { actions.search(event.target.value) }} />
          {query !== '' && <Button size="sm" className={css.clearSearch} aria-label={t('clear-search')}
            onClick={() => { actions.search(''); search.current?.focus() }}><IconCloseOutlineRegular size={14} /></Button>}
        </div>
      </div>
      <div className={css.list} aria-busy={config.status === 'loading'}>
        {readError !== null && <p className={clsx(css.hint, css.inlineError)}>{readError}</p>}
        {(['application', 'input', 'menus', 'approval'] as const).map((group) => {
          const rows = matches.filter(row => row.group === group)
          if (rows.length === 0) return null
          return <section key={group} aria-label={t(group)}>
            {group !== 'application' && <h3 className={css.group}>{t(group)}</h3>}
            <ul className={css.rows}>{rows.map(row => <li key={row.id} className={clsx(css.row, target?.id === row.id && css.editing)}>
              {'modified' in row && target?.id !== row.id && <button type="button" className={css.rowButton}
                aria-label={t('edit-label', { command: row.label })} disabled={busy || config.status !== 'ready'}
                onClick={() => { setTarget(row) }} />}
              <span className={css.commandLabel}>{row.label}</span>
              {'modified' in row && target?.id === row.id
                ? <ShortcutEditor key={row.id} target={row} {...editorProps} />
                : <div className={css.binding}>
                  {'modified' in row
                    ? <>
                      <span className={css.rowActions}><IconEditOutlineRegular size={16} /></span>
                      {row.keys.length === 0 ? <span className={css.unbound}>{t('unbound')}</span> : <ShortcutKeys keys={row.keys} className={css.keyBadge} />}
                    </>
                    : <ShortcutKeys keys={row.keys} className={css.fixedKeyBadge} />}
                </div>}
            </li>)}</ul>
          </section>
        })}
        {matches.length === 0 && <p className={css.hint} role="status">{t(config.status === 'loading' ? 'loading' : 'empty')}</p>}
      </div>
      <footer className={css.footer}>
        <Button size="sm" className={css.resetAll} disabled={busy || config.status !== 'ready' || modifiedCount === 0}
          icon={<IconRefreshOutlineRegular size={14} />}
          onClick={(event) => { event.currentTarget.focus(); setTarget(null); setResetRevision(config.revision) }}>
          {t('reset-all')}
        </Button>
        {modifiedCount > 0 && <span className={css.modifiedCount}>{t('modified-count', { count: modifiedCount })}</span>}
      </footer>
    </div>
  </Modal>
  <Modal open={open && resetRevision !== null} title={t('reset-title')} description={t('reset-description')}
    closeLabel={t('close-confirmation')} onClose={() => { if (!busy) setResetRevision(null) }}
    footer={<>
      <Button data-modal-autofocus disabled={busy} onClick={() => { setResetRevision(null) }}>{t('cancel')}</Button>
      <Button variant="primary" disabled={busy || config.status !== 'ready'} onClick={() => { void resetAll() }}>{t('reset')}</Button>
    </>} />
  {toast !== null && <Toast key={toast.seq} text={toast.text} onDone={dismissToast}
    icon={<ShortcutIcon kind={toast.error ? 'error' : 'success'} className={toast.error ? css.toastError : css.toastSuccess} />} />}
  </>
}
