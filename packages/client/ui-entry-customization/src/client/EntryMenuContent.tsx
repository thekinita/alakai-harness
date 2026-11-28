/** More menu rows for navigation, pinning, plugin discovery, and Creator drafts. */
import {
  Button, IconCheckOutlineRegular, IconPinOutlineRegular, IconPluginPinwheelOutlineRegular, IconPlusOutlineRegular, MenuItemButton, Tooltip,
} from '@alakai-harness/alakai-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'
import type {} from '@alakai-harness/alakai-client-ui-sidebar/client'
import css from './EntryMenu.module.css'

/** Navigation region whose More menu hosts one registration. */
export type EntryRegion = 'sidebar' | 'conversation' | 'rightbar'

/** Region identity and footer actions injected into each registration. */
export interface EntryMenuInjected {
  /** Region of this registration; selects analytics attributes and the Creator prompt. */
  readonly region: EntryRegion
  readonly hooks: {
    /** Whether the Plugins page navigation service is present; the discovery row shows only while it is. */
    readonly pluginNavigation: HostObservable<boolean>
  }
  /** Open the Plugins main list. */
  readonly browsePlugins: () => void
  /** Start a Creator draft with this region's prompt without sending it. */
  readonly createPlugin: () => void
}

// The three region owners declare the same fields; the sidebar's slot names them.
type EntryMenuContentProps = PropsRuntime<'sidebar.panellist.actions'>
  & PropsRenderFactories & PropsLocale<'entryCustomization'> & InjectFace<EntryMenuInjected>

/**
 * Render entries in their owner's order, with separate pin controls for unpinned sidebar entries and a shared action group.
 * @param props - Owner dismissal callback, injected actions, and localized copy.
 * @returns Menu rows for the region's More menu.
 */
export function EntryMenuContent({
  entries, onOpen, onPinnedChange, region, onDismiss, usePluginNavigation, browsePlugins, createPlugin, t, renderFactorySlot,
}: EntryMenuContentProps) {
  const isSidebar = region === 'sidebar'
  const moreEntries = isSidebar ? entries.filter(entry => !entry.pinned) : region === 'conversation' ? entries : []
  const browsable = usePluginNavigation(present => present)
  return <>
    {moreEntries.map(entry => <div key={entry.id} role="presentation" className={isSidebar ? css.sidebarEntry : undefined}>
      <MenuItemButton current={entry.active === true} icon={isSidebar ? (
        <span aria-hidden="true">
          {renderFactorySlot('sidebar.panel.icon', { id: entry.id, size: 14, active: entry.active === true })}
        </span>
      ) : undefined}
      onSelect={() => { onDismiss(); onOpen(entry.id) }}>
        <span className={css.entryName}>
          <span className={css.entryTitle}>{entry.label}</span>
          {entry.active === true && <IconCheckOutlineRegular size={14} className={css.activeMark} />}
        </span>
      </MenuItemButton>
      {isSidebar && <span className={css.pinAnchor}>
        <Tooltip label={t('pinTooltip')} side="bottom" align="end" delayMs={500} portal>
          <Button size="sm" role="menuitem" className={css.pinButton} aria-label={t('pin', { name: entry.label })}
            onClick={() => { onDismiss(); onPinnedChange(entry.id, true) }}>
            <IconPinOutlineRegular size={14} />
          </Button>
        </Tooltip>
      </span>}
    </div>)}
    {browsable && <MenuItemButton separatorBefore={moreEntries.length > 0} icon={<IconPluginPinwheelOutlineRegular size={16} />}
      onSelect={() => { onDismiss(); browsePlugins() }}>
      {t('install')}
    </MenuItemButton>}
    <MenuItemButton icon={<IconPlusOutlineRegular size={16} />} separatorBefore={!browsable && moreEntries.length > 0}
      onSelect={() => { onDismiss(); createPlugin() }}>
      {t('create')}
    </MenuItemButton>
  </>
}
