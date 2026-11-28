/** Account menu entry for the profile's management page. */
import type { ReactNode } from 'react'
import { IconPluginPinwheelOutlineRegular, MenuItemButton } from '@alakai-harness/alakai-client-ui-primitives'
import type {} from '@alakai-harness/alakai-client-ui-layout/client'
import type { PropsLocale, PropsRuntime } from '@alakai-harness/alakai-client-ui-slots'

/**
 * Close the account menu and select Plugins with its existing page state.
 * @param props - menu dismissal, navigation, and locale.
 * @returns the Plugins menu item.
 */
export function PluginsMenuItem({ dismiss, open, t }: PropsRuntime<'shell.header.accountActions'> & PropsLocale<'pluginManager'> & { open: () => void }): ReactNode {
  return <MenuItemButton icon={<IconPluginPinwheelOutlineRegular size={16} />} onSelect={() => { dismiss(); open() }}>{t('panel')}</MenuItemButton>
}
