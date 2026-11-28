/** Live Browser tab title from the Browser store. */
import type { ReactNode } from 'react'
import { IconGlobeOutlineRegular } from '@alakai-harness/alakai-client-ui-primitives'
import type { PropsRuntime, PropsStore } from '@alakai-harness/alakai-client-ui-slots'
import { currentBrowserTarget } from '../browser/BrowserPersistence.ts'
import type { BrowserStore } from '../browser/store.ts'
import css from './Browser.module.css'

/** Browser title props assembled by the Sidebar title seat. */
export type BrowserTitleProps = PropsRuntime<'sidebar.right.pane.tab.title'> & PropsStore<BrowserStore>

/**
 * Render the page title with the Browser icon in the Sidebar tab chip.
 * @param props - Sidebar tab and Browser checkpoint selectors.
 * @returns the full page title, or the Browser tab's default title.
 */
export function BrowserTitle({ useTabInfo, useStore }: BrowserTitleProps): ReactNode {
  const { tab } = useTabInfo()
  const entry = useStore(state => currentBrowserTarget(state.byTab[tab.id]))
  const title = entry?.title ?? tab.title
  return <>
    <IconGlobeOutlineRegular className={css.titleIcon} />
    <span className={css.titleText} title={title}>{title}</span>
  </>
}
