/** Plugins settings section: localized tabs around feature-owned pages. */

import { Component, createRef, useId, useState } from 'react'
import { ModalVisibilityProvider, SegmentedTabs } from '@alakai-harness/alakai-client-ui-primitives'
import type {
  HostObservable, InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime,
} from '@alakai-harness/alakai-client-ui-slots'
import type { PluginsSettingsLocaleKey } from './locales.ts'
import css from './PluginsSettingsSection.module.css'

/** One tab projected from a `settings.plugins.tab` contribution. */
export interface PluginsSettingsTabEntry {
  id: string
  order: number
  label: string
}

/** Registration-side business face for the section. */
export interface PluginsSettingsSectionInjected {
  hooks: {
    /** Ordered, locale-aware projection of the Plugins tab ledger. */
    tabs: HostObservable<readonly PluginsSettingsTabEntry[]>
  }
}

/** Props the renderer binds for the section. */
export type PluginsSettingsSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.plugins'>
  & PropsRenderSlots<'settings.plugins.tab'>
  & InjectFace<PluginsSettingsSectionInjected>

interface TabSelection {
  rows: readonly PluginsSettingsTabEntry[]
  activeId: string | undefined
  visited: ReadonlySet<string>
}

function reconcileTabs(rows: readonly PluginsSettingsTabEntry[], previous?: TabSelection): TabSelection {
  const activeId = rows.find(row => row.id === previous?.activeId)?.id ?? rows[0]?.id
  const visited = new Set(rows.filter(row => row.id === activeId || previous?.visited.has(row.id)).map(row => row.id))
  return { rows, activeId, visited }
}

interface PluginsSettingsViewProps extends Pick<PluginsSettingsSectionProps, 't' | 'renderSlot'> {
  selection: TabSelection
  tabsId: string
  select: (id: string) => void
}

class PluginsSettingsView extends Component<PluginsSettingsViewProps> {
  private readonly section = createRef<HTMLDivElement>()
  private readonly heading = createRef<HTMLHeadingElement>()

  private revealTab(tab: HTMLElement | null | undefined): void {
    const strip = tab?.parentElement
    if (tab && strip) {
      const bounds = tab.getBoundingClientRect()
      const viewport = strip.getBoundingClientRect()
      if (bounds.left < viewport.left) strip.scrollLeft += bounds.left - viewport.left
      else if (bounds.right > viewport.right) strip.scrollLeft += bounds.right - viewport.right
    }
  }

  // A registry update can detach the focused tab or panel during the commit.
  override getSnapshotBeforeUpdate(): HTMLElement | null {
    const focused = this.section.current?.ownerDocument.activeElement
    return focused instanceof HTMLElement && this.section.current?.contains(focused) ? focused : null
  }

  override componentDidUpdate(previous: PluginsSettingsViewProps, _state: unknown, focused: HTMLElement | null): void {
    const section = this.section.current
    if (!section || section.closest('[hidden], [inert]')) return
    const nextTab = section.querySelector<HTMLButtonElement>(':scope > [role="tablist"] > [aria-selected="true"]')
    if (this.props.selection.activeId !== previous.selection.activeId) this.revealTab(nextTab)
    if (!focused) return

    const { activeElement, body } = section.ownerDocument
    if (activeElement !== focused && activeElement !== body) return
    if (section.contains(focused) && !focused.closest('[hidden]')) {
      if (activeElement !== focused) focused.focus()
      return
    }
    const fallback = nextTab ?? this.heading.current
    fallback?.focus()
  }

  override render() {
    const { t, renderSlot, tabsId, select, selection: { rows, activeId, visited } } = this.props
    const items = rows.map(row => ({
      value: row.id, label: row.label, id: `${tabsId}-tab-${row.id}`, panelId: `${tabsId}-panel-${row.id}`,
    }))
    const [first, second, ...rest] = items
    const multiple = first !== undefined && second !== undefined && activeId !== undefined

    return <div className={css.section} ref={this.section}>
      <header className={css.header}>
        <h2 className={css.heading} ref={this.heading} tabIndex={-1}>{t('title')}</h2>
        <p className={css.intro}>{t('intro')}</p>
      </header>
      {items.length === 0 && <p className={css.empty}>{t('empty')}</p>}
      {multiple && <SegmentedTabs
        className={css.tabs}
        items={[first, second, ...rest]}
        value={activeId}
        onChange={select}
        label={t('tabs')}
      />}
      {items.map(item => {
        const selected = item.value === activeId
        return <div
          key={item.value}
          id={multiple ? item.panelId : undefined}
          role={multiple ? 'tabpanel' : undefined}
          aria-labelledby={multiple ? item.id : undefined}
          tabIndex={multiple ? 0 : undefined}
          className={css.panel}
          hidden={!selected}
        >
          {visited.has(item.value) && <ModalVisibilityProvider visible={selected}>
            {renderSlot('settings.plugins.tab', {}, { only: item.value })}
          </ModalVisibilityProvider>}
        </div>
      })}
    </div>
  }
}

/**
 * Render registered plugin views, retaining visited panels while they remain registered.
 * @param props - ordered tab projection and the corresponding slot renderer.
 * @returns the built-in Plugins settings section.
 */
export function PluginsSettingsSection({ t, renderSlot, useTabs }: PluginsSettingsSectionProps) {
  const tabsId = useId()
  const rows = useTabs(value => value)
  const [selection, setSelection] = useState(() => reconcileTabs(rows))
  if (selection.rows !== rows) setSelection(reconcileTabs(rows, selection))

  const select = (id: string) => {
    setSelection(previous => ({ ...previous, activeId: id, visited: new Set([...previous.visited, id]) }))
  }
  return <PluginsSettingsView t={t} renderSlot={renderSlot} tabsId={tabsId} selection={selection} select={select} />
}

declare module '@alakai-harness/alakai-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Built-in plugins settings section copy. */
    'settings.plugins': PluginsSettingsLocaleKey
  }
}
